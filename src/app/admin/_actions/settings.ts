"use server";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { audit } from "@/server/admin/audit";
import { requireAdmin } from "@/server/admin/auth";
import { isEmail, normalizeEmail } from "@/server/admin/codes";
import { parseRub, requisitesError } from "@/server/admin/labels";
import { notify } from "@/server/notify";
import { mailConfigured, notifyTargets, telegramConfigured } from "@/server/notify/channels";
import { rateLimit } from "@/server/rate-limit";
import { db, schema } from "@/server/db";
import { saveSetting, settingSchemas } from "@/server/settings";
import type { ActionState } from "../_ui/ActionForm";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "");
const lines = (v: string) => v.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);

type Group = "contacts" | "socials" | "requisites" | "notify" | "delivery";

/** Цена в рублях из формы -> копейки; пусто = 0 (бесплатно). */
function kop(v: string, label: string) {
  const p = parseRub(v);
  if (p === "bad") throw new Error(`${label}: число в рублях`);
  return p ?? 0;
}

/** Сохранить группу настроек. Юр. страницы и подвал читают их через getSettings(). */
export async function saveSettings(group: Group, _prev: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin("settings");
  const write: [string, unknown][] = [];
  const parse = <K extends keyof typeof settingSchemas>(key: K, raw: unknown) => {
    const r = settingSchemas[key].safeParse(raw);
    if (!r.success) throw new Error(r.error.issues[0].message);
    write.push([key, r.data]);
  };
  try {
    if (group === "contacts") parse("contacts", { phones: lines(s(fd, "phones")), email: s(fd, "email"), address: s(fd, "address"), hours: s(fd, "hours") });
    if (group === "socials") parse("socials", Object.fromEntries(["telegram", "whatsapp", "vk", "max", "instagram"].map((k) => [k, s(fd, k)])));
    if (group === "requisites") {
      const digits = ["inn", "ogrn", "kpp", "bik", "account", "corrAccount"];
      const r = Object.fromEntries(["name", "legalAddress", "bank", ...digits].map((k) => [k, digits.includes(k) ? s(fd, k).replace(/\s/g, "") : s(fd, k)]));
      const bad = requisitesError(r);
      if (bad) throw new Error(bad);
      parse("seller.requisites", { pending: fd.get("pending") === "on", ...r });
    }
    if (group === "notify") {
      parse("notify.emails", lines(s(fd, "emails")));
      parse("telegram.chatId", s(fd, "chatId"));
      parse("telegram.sendContacts", fd.get("sendContacts") === "on");
    }
    if (group === "delivery") {
      parse("delivery.self", { enabled: fd.get("selfEnabled") === "on", priceKop: kop(s(fd, "selfPrice"), "Самовывоз"), address: s(fd, "selfAddress"), note: s(fd, "selfNote") });
      parse("delivery.city", { enabled: fd.get("cityEnabled") === "on", priceKop: kop(s(fd, "cityPrice"), "Курьер по городу"), city: s(fd, "cityCity"), note: s(fd, "cityNote") });
    }
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Проверьте поля" };
  }
  for (const [k, v] of write) await saveSetting(k as keyof typeof settingSchemas, v as never);
  await audit(admin.email, "settings.update", group, Object.fromEntries(write));
  revalidatePath("/admin/settings");
  revalidatePath("/", "layout");
  return { ok: "Сохранено" };
}

export async function addAdmin(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin("admins");
  const email = normalizeEmail(s(fd, "email"));
  const role = s(fd, "role") === "owner" ? "owner" : "manager";
  if (!isEmail(email)) return { error: "Введите email" };
  const added = await db.insert(schema.adminUser).values({ email, role, name: s(fd, "name").trim().slice(0, 80) || null }).onConflictDoNothing().returning();
  if (!added.length) return { error: "Такой админ уже есть" };
  await audit(admin.email, "admin.add", email, { role });
  revalidatePath("/admin/settings");
  return { ok: `Добавлен ${email}` };
}

export async function removeAdmin(id: number, _prev: ActionState): Promise<ActionState> {
  void _prev;
  const admin = await requireAdmin("admins");
  if (id === admin.id) return { error: "Нельзя удалить себя" };
  const [u] = await db.delete(schema.adminUser).where(eq(schema.adminUser.id, id)).returning();
  if (!u) return { error: "Не найден" };
  await audit(admin.email, "admin.remove", u.email);
  revalidatePath("/admin/settings");
  return { ok: "Удалён" };
}

/** «Отправить проверку»: сообщение в Telegram и письмо менеджерам через ту же очередь, что и заказы. */
export async function sendTestNotification(_prev: ActionState): Promise<ActionState> {
  void _prev;
  const admin = await requireAdmin("settings");
  if (!rateLimit(`notify-test:${admin.id}`, 3, 10 * 60_000)) return { error: "Не чаще 3 раз за 10 минут" };
  const { chatId, managerEmails } = await notifyTargets();
  await notify("notify.test", { by: admin.email });
  await audit(admin.email, "settings.notifyTest", "notify");
  const tg = telegramConfigured(chatId) ? "Telegram: отправлено" : "Telegram не подключён (нет токена бота или chat id)";
  const mail = !mailConfigured() ? "почта не подключена (нет SMTP)" : managerEmails.length ? `письмо: ${managerEmails.join(", ")}` : "нет email менеджеров";
  return { ok: `Поставлено в очередь. ${tg}; ${mail}.` };
}
