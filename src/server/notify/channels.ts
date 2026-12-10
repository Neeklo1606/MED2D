import "server-only";
import type { Transporter } from "nodemailer";
import type { SendResult } from "./outbox-core";
import type { Email } from "./templates";

// ---------- Telegram ----------

export const telegramConfigured = () => Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);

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
  if (!telegramConfigured()) return { ok: false, skipped: "TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is not set" };
  const r = await telegramApi("sendMessage", {
    chat_id: process.env.TELEGRAM_CHAT_ID,
    text,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
  return r.ok ? { ok: true } : r;
}

// ---------- Email (SMTP через nodemailer) ----------

export const mailConfigured = () => Boolean(process.env.SMTP_HOST && (process.env.SMTP_FROM || process.env.SMTP_USER));
export const managerEmail = () => process.env.MANAGER_EMAIL || process.env.ADMIN_BOOTSTRAP_EMAIL || "";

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
