import "server-only";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db, schema } from "../db";
import { rateLimit } from "../rate-limit";
import { audit } from "./audit";
import { CHECK_MESSAGES, CODE_TTL_MS, checkCode, generateCode, hashCode, isEmail, LIMITS, normalizeEmail } from "./codes";
import { can, type Section } from "./permissions";
import { SESSION_COOKIE, SESSION_TTL_MS, sessionSecret, signSession, verifySession, type Role } from "./session";

export interface Admin {
  id: number;
  email: string;
  role: Role;
  name: string | null;
}

/** Показывать код в интерфейсе: только в разработке или явно на стейдже без почты. */
export const showDevCode = () => process.env.NODE_ENV !== "production" || process.env.ADMIN_SHOW_CODE === "true";
const smtpConfigured = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM);

export type RequestCodeResult = { ok: true; devCode?: string } | { ok: false; status: 422 | 429; error: string };

export async function requestCode(raw: string, ip: string): Promise<RequestCodeResult> {
  const email = normalizeEmail(raw);
  if (!isEmail(email)) return { ok: false, status: 422, error: "Введите email" };
  const { requestPerIp, requestPerEmail } = LIMITS;
  if (!rateLimit(`admin-code-ip:${ip}`, requestPerIp.limit, requestPerIp.windowMs) || !rateLimit(`admin-code:${email}`, requestPerEmail.limit, requestPerEmail.windowMs)) {
    return { ok: false, status: 429, error: "Слишком много запросов кода. Попробуйте через 10 минут." };
  }
  const [user] = await db.select().from(schema.adminUser).where(eq(schema.adminUser.email, email));
  // ответ одинаковый для любого адреса: список админов не раскрываем
  if (!user) {
    console.info(`[admin] код не выдан: ${email} нет в списке админов`);
    return { ok: true };
  }
  const code = generateCode();
  await db.insert(schema.adminCode).values({ email, codeHash: hashCode(email, code, sessionSecret()), ip, expiresAt: new Date(Date.now() + CODE_TTL_MS) });
  if (smtpConfigured()) {
    // TODO(notify): отправка письма живёт в src/server/notify (другой агент). Пока кладём задачу в outbox,
    // воркер уведомлений должен знать шаблон admin-code и удалять payload после отправки.
    await db.insert(schema.notificationOutbox).values({ channel: "email", payload: { template: "admin-code", to: email, code } });
  } else {
    console.info(`[admin] код входа для ${email}: ${code} (SMTP не настроен, действует 10 минут)`);
  }
  return showDevCode() && !smtpConfigured() ? { ok: true, devCode: code } : { ok: true };
}

export type VerifyResult = { ok: true; token: string; admin: Admin } | { ok: false; status: 401 | 422 | 429; error: string };

export async function verifyCode(raw: string, code: string, ip: string): Promise<VerifyResult> {
  const email = normalizeEmail(raw);
  if (!rateLimit(`admin-verify-ip:${ip}`, LIMITS.verifyPerIp.limit, LIMITS.verifyPerIp.windowMs)) {
    return { ok: false, status: 429, error: "Слишком много попыток. Попробуйте через 10 минут." };
  }
  if (!isEmail(email)) return { ok: false, status: 422, error: "Введите email" };
  const [rec] = await db.select().from(schema.adminCode)
    .where(and(eq(schema.adminCode.email, email), isNull(schema.adminCode.usedAt), gt(schema.adminCode.expiresAt, new Date())))
    .orderBy(desc(schema.adminCode.createdAt)).limit(1);
  if (!rec) return { ok: false, status: 401, error: CHECK_MESSAGES.expired };
  const secret = sessionSecret();
  const res = checkCode(rec, email, code, secret);
  if (res !== "ok") {
    await db.update(schema.adminCode).set({ attempts: rec.attempts + 1 }).where(eq(schema.adminCode.id, rec.id));
    return { ok: false, status: 401, error: CHECK_MESSAGES[res] };
  }
  const [user] = await db.select().from(schema.adminUser).where(eq(schema.adminUser.email, email));
  if (!user) return { ok: false, status: 401, error: CHECK_MESSAGES.mismatch };
  await db.update(schema.adminCode).set({ usedAt: new Date() }).where(eq(schema.adminCode.id, rec.id));
  const token = await signSession({ uid: user.id, email: user.email, role: user.role, exp: Date.now() + SESSION_TTL_MS }, secret);
  await audit(user.email, "auth.login", null, { ip });
  return { ok: true, token, admin: { id: user.id, email: user.email, role: user.role, name: user.name } };
}

export const sessionCookie = (token: string) => ({
  name: SESSION_COOKIE,
  value: token,
  httpOnly: true,
  secure: process.env.NODE_ENV === "production" && process.env.ADMIN_INSECURE_COOKIE !== "true",
  sameSite: "lax" as const,
  path: "/",
  maxAge: Math.floor(SESSION_TTL_MS / 1000),
});

/** Текущий админ: подпись cookie + запись в admin_user (удалённый админ теряет доступ сразу). */
export async function getAdmin(): Promise<Admin | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const s = await verifySession(token, sessionSecret());
  if (!s) return null;
  const [u] = await db.select().from(schema.adminUser).where(eq(schema.adminUser.id, s.uid));
  if (!u || u.email !== s.email) return null;
  return { id: u.id, email: u.email, role: u.role, name: u.name };
}

/** Для страниц и server actions: без входа на форму входа, без прав в заказы. */
export async function requireAdmin(section?: Section): Promise<Admin> {
  const a = await getAdmin();
  if (!a) redirect("/admin/login");
  if (section && !can(a.role, section)) redirect("/admin/orders?denied=1");
  return a;
}

/** Для route handlers: null, если нет входа или прав. */
export async function adminForApi(section?: Section) {
  const a = await getAdmin();
  if (!a || (section && !can(a.role, section))) return null;
  return a;
}
