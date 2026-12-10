/**
 * Вход по одноразовому коду: чистые функции (без БД), их гоняют юнит-тесты.
 * Код из 6 цифр, в БД только HMAC-хэш, срок 10 минут, не больше 5 попыток ввода.
 */
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

export const CODE_TTL_MS = 10 * 60_000;
export const CODE_MAX_ATTEMPTS = 5;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60_000;
/** Лимиты: запросов кода на email и с IP, попыток входа с IP. Окно 10 минут. */
export const LIMITS = { codePerEmail: 3, codePerIp: 10, verifyPerIp: 20, windowMs: 10 * 60_000 };

export const normalizeEmail = (e: string) => e.trim().toLowerCase();

export function authSecret() {
  const s = process.env.AUTH_SECRET;
  if (s && s.length >= 16) return s;
  return "medform-dev-secret-change-me";
}

export const generateCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

export function hashCode(email: string, code: string, secret = authSecret()) {
  return createHmac("sha256", secret).update(`${normalizeEmail(email)}:${code.trim()}`).digest("hex");
}

export interface CodeRecord { email: string; codeHash: string; attempts: number; expiresAt: Date; usedAt: Date | null }

export type CodeCheck = "ok" | "none" | "used" | "expired" | "attempts" | "wrong";

/** Проверка введённого кода по последней записи для email. Счётчик попыток увеличивает вызывающий код. */
export function checkCode(rec: CodeRecord | null | undefined, email: string, code: string, now = new Date(), secret = authSecret()): CodeCheck {
  if (!rec || rec.email !== normalizeEmail(email)) return "none";
  if (rec.usedAt) return "used";
  if (rec.expiresAt.getTime() <= now.getTime()) return "expired";
  if (rec.attempts >= CODE_MAX_ATTEMPTS) return "attempts";
  if (!/^\d{6}$/.test(code.trim())) return "wrong";
  const a = Buffer.from(hashCode(email, code, secret), "hex");
  const b = Buffer.from(rec.codeHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b) ? "ok" : "wrong";
}

export const CHECK_MESSAGE: Record<Exclude<CodeCheck, "ok">, string> = {
  none: "Сначала запросите код",
  used: "Код уже использован, запросите новый",
  expired: "Срок действия кода истёк, запросите новый",
  attempts: "Слишком много попыток, запросите новый код",
  wrong: "Неверный код",
};

export const newSessionToken = () => randomBytes(32).toString("base64url");
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

/** Показывать ли код на странице (нет SMTP и это разработка или явно разрешено AUTH_DEV_CODE=true). */
export function devCodeAllowed(env: Record<string, string | undefined> = process.env) {
  const smtp = Boolean(env.SMTP_HOST);
  if (smtp) return false;
  return env.NODE_ENV !== "production" || env.AUTH_DEV_CODE === "true";
}
