import "server-only";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { cache } from "react";
import { APP_URL } from "@/lib/env";
import { db, schema } from "../db";
import { mailConfigured, sendEmail } from "../notify/channels";
import { emailLoginCode } from "../notify/templates";
import { rateLimit } from "../rate-limit";
import {
  CHECK_MESSAGE, checkCode, CODE_TTL_MS, devCodeAllowed, generateCode, hashCode, hashToken, LIMITS, newSessionToken, normalizeEmail, SESSION_TTL_MS,
} from "./otp";

/** Кука кабинета покупателя. Отдельная от админки. */
export const ACCOUNT_COOKIE = "medform_account";

type Fail = { ok: false; status: number; errors: Record<string, string> };

export async function requestLoginCode(rawEmail: string, ip: string): Promise<{ ok: true; devCode?: string } | Fail> {
  const email = normalizeEmail(rawEmail);
  if (!rateLimit(`acc-code-ip:${ip}`, LIMITS.codePerIp, LIMITS.windowMs) || !rateLimit(`acc-code:${email}`, LIMITS.codePerEmail, LIMITS.windowMs)) {
    return { ok: false, status: 429, errors: { form: "Слишком много запросов кода. Попробуйте через 10 минут." } };
  }
  const showCode = devCodeAllowed();
  if (!mailConfigured() && !showCode) {
    console.error("[account] login code requested, but SMTP is not configured");
    return { ok: false, status: 503, errors: { form: "Вход временно недоступен: не настроена отправка писем. Напишите нам через форму на странице контактов." } };
  }
  const code = generateCode();
  const now = new Date();
  // старые неиспользованные коды гасим: действует только последний
  await db.update(schema.customerLoginCode).set({ usedAt: now })
    .where(and(eq(schema.customerLoginCode.email, email), isNull(schema.customerLoginCode.usedAt)));
  await db.insert(schema.customerLoginCode).values({ email, codeHash: hashCode(email, code), expiresAt: new Date(now.getTime() + CODE_TTL_MS) });

  if (mailConfigured()) {
    const sent = await sendEmail(email, emailLoginCode(code, APP_URL));
    if (!sent.ok) {
      console.error("[account] login code email failed", "error" in sent ? sent.error : sent.skipped);
      return { ok: false, status: 502, errors: { form: "Не удалось отправить письмо с кодом. Попробуйте ещё раз через минуту." } };
    }
    return { ok: true };
  }
  console.warn(`[account] SMTP is not configured: login code for ${email} is shown on the page (dev mode)`);
  return { ok: true, devCode: code };
}

export async function verifyLoginCode(rawEmail: string, code: string, ip: string): Promise<{ ok: true; token: string; expires: Date } | Fail> {
  const email = normalizeEmail(rawEmail);
  if (!rateLimit(`acc-verify-ip:${ip}`, LIMITS.verifyPerIp, LIMITS.windowMs)) {
    return { ok: false, status: 429, errors: { form: "Слишком много попыток. Попробуйте через 10 минут." } };
  }
  return db.transaction(async (tx) => {
    const [rec] = await tx.select().from(schema.customerLoginCode).where(eq(schema.customerLoginCode.email, email))
      .orderBy(desc(schema.customerLoginCode.id)).limit(1).for("update");
    const result = checkCode(rec, email, code);
    if (result !== "ok") {
      if (rec && result === "wrong") await tx.update(schema.customerLoginCode).set({ attempts: rec.attempts + 1 }).where(eq(schema.customerLoginCode.id, rec.id));
      return { ok: false as const, status: 422, errors: { code: CHECK_MESSAGE[result] } };
    }
    const now = new Date();
    await tx.update(schema.customerLoginCode).set({ usedAt: now }).where(eq(schema.customerLoginCode.id, rec!.id));
    const [c] = await tx.insert(schema.customer).values({ email, lastLoginAt: now })
      .onConflictDoUpdate({ target: schema.customer.email, set: { lastLoginAt: now } })
      .returning({ id: schema.customer.id });
    const token = newSessionToken();
    const expires = new Date(now.getTime() + SESSION_TTL_MS);
    await tx.insert(schema.customerSession).values({ tokenHash: hashToken(token), customerId: c.id, expiresAt: expires });
    return { ok: true as const, token, expires };
  });
}

export function sessionCookie(token: string, expires: Date) {
  return {
    name: ACCOUNT_COOKIE, value: token, expires, httpOnly: true, sameSite: "lax" as const, path: "/",
    secure: process.env.NODE_ENV === "production" && APP_URL.startsWith("https://"),
  };
}

export type Customer = typeof schema.customer.$inferSelect;

/** Текущий покупатель по куке (на один запрос кешируется). */
export const getCustomer = cache(async (): Promise<Customer | null> => {
  const token = (await cookies()).get(ACCOUNT_COOKIE)?.value;
  if (!token || token.length > 100) return null;
  const [row] = await db.select({ c: schema.customer }).from(schema.customerSession)
    .innerJoin(schema.customer, eq(schema.customer.id, schema.customerSession.customerId))
    .where(and(eq(schema.customerSession.tokenHash, hashToken(token)), gt(schema.customerSession.expiresAt, sql`now()`)));
  return row?.c ?? null;
});

export async function logout() {
  const jar = await cookies();
  const token = jar.get(ACCOUNT_COOKIE)?.value;
  if (token) await db.delete(schema.customerSession).where(eq(schema.customerSession.tokenHash, hashToken(token)));
  jar.delete(ACCOUNT_COOKIE);
}
