import "server-only";
import type { Transporter } from "nodemailer";
import { getSettings } from "../settings";
import type { SendResult } from "./outbox-core";
import type { Email } from "./templates";

// ---------- получатели: настройки админки поверх переменных окружения ----------

const splitList = (v: string | undefined) => (v ?? "").split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);

/**
 * Куда слать уведомления менеджерам. Chat id и email из админки («Настройки», блок «Уведомления о заказах»)
 * важнее переменных TELEGRAM_CHAT_ID и MANAGER_EMAIL; без них работают переменные (как раньше).
 */
export async function notifyTargets(): Promise<{ chatId: string; managerEmails: string[] }> {
  let fromAdmin: { chatId: string; emails: string[] } = { chatId: "", emails: [] };
  try {
    const st = await getSettings();
    fromAdmin = { chatId: st["telegram.chatId"].trim(), emails: st["notify.emails"] };
  } catch (e) {
    console.error("[notify] settings read failed, using env", e);
  }
  const envEmails = splitList(process.env.MANAGER_EMAIL);
  const emails = [...new Set([...fromAdmin.emails, ...envEmails].map((x) => x.toLowerCase()))];
  return {
    chatId: fromAdmin.chatId || process.env.TELEGRAM_CHAT_ID?.trim() || "",
    managerEmails: emails.length ? emails : splitList(process.env.ADMIN_BOOTSTRAP_EMAIL),
  };
}

// ---------- Telegram ----------

export const telegramConfigured = (chatId = process.env.TELEGRAM_CHAT_ID) => Boolean(process.env.TELEGRAM_BOT_TOKEN && chatId);

type TgResponse<T = unknown> = { ok: boolean; result?: T; description?: string; error_code?: number };

/** Вызов Telegram Bot API через fetch. Ошибки 429 и 5xx можно повторить, 4xx нет. */
export async function telegramApi<T = unknown>(method: string, body: Record<string, unknown>): Promise<{ ok: true; result: T } | { ok: false; error: string; retry: boolean }> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return { ok: false, error: "TELEGRAM_BOT_TOKEN is not set", retry: false };
  const base = process.env.TELEGRAM_API_URL ?? "https://api.telegram.org";
  try {
    const r = await fetch(`${base}/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await r.json().catch(() => ({}))) as TgResponse<T>;
    if (r.ok && data.ok) return { ok: true, result: data.result as T };
    const code = data.error_code ?? r.status;
    return { ok: false, error: `${code} ${data.description ?? r.statusText}`, retry: code === 429 || code >= 500 };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e), retry: true };
  }
}

export async function sendTelegram(text: string, replyMarkup?: unknown): Promise<SendResult> {
  const { chatId } = await notifyTargets();
  if (!telegramConfigured(chatId)) return { ok: false, skipped: "TELEGRAM_BOT_TOKEN or chat id (TELEGRAM_CHAT_ID / settings) is not set" };
  const r = await telegramApi("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
  return r.ok ? { ok: true } : r;
}

// ---------- Email (SMTP через nodemailer) ----------

export const mailConfigured = () => Boolean(process.env.SMTP_HOST && (process.env.SMTP_FROM || process.env.SMTP_USER));
/** Адреса менеджеров одной строкой для поля To. */
export const managerEmail = async () => (await notifyTargets()).managerEmails.join(", ");

const g = globalThis as unknown as { __mailer?: Transporter };

async function transporter() {
  if (g.__mailer) return g.__mailer;
  const nodemailer = await import("nodemailer");
  const port = Number(process.env.SMTP_PORT || 465);
  g.__mailer = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return g.__mailer;
}

export async function sendEmail(to: string, mail: Email): Promise<SendResult> {
  if (!mailConfigured()) return { ok: false, skipped: "SMTP_HOST or SMTP_FROM is not set" };
  if (!to) return { ok: false, skipped: "no recipient (MANAGER_EMAIL is not set)" };
  try {
    const t = await transporter();
    await t.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to, subject: mail.subject, html: mail.html, text: mail.text });
    return { ok: true };
  } catch (e) {
    const err = e as { message?: string; responseCode?: number; code?: string };
    // 5xx от SMTP про адрес получателя повторять бесполезно
    const permanent = err.code === "EENVELOPE" || (err.responseCode !== undefined && err.responseCode >= 550 && err.responseCode < 560);
    return { ok: false, error: `${err.responseCode ?? err.code ?? ""} ${err.message ?? String(e)}`.trim(), retry: !permanent };
  }
}
