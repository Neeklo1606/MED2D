import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

/** Логика одноразовых кодов входа (без БД, чтобы тестировать). */
export const CODE_TTL_MS = 10 * 60 * 1000;
export const CODE_MAX_ATTEMPTS = 5;
/** Лимиты: выдача кода на один email и с одного IP, проверка кода с одного IP. */
export const LIMITS = {
  requestPerEmail: { limit: 3, windowMs: 10 * 60 * 1000 },
  requestPerIp: { limit: 10, windowMs: 10 * 60 * 1000 },
  verifyPerIp: { limit: 20, windowMs: 10 * 60 * 1000 },
};

export const normalizeEmail = (s: string) => s.trim().toLowerCase();
export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= 200;

export function generateCode() {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/** Код храним только как HMAC (email + код), ключ: секрет сессий. */
export function hashCode(email: string, code: string, secret: string) {
  return createHmac("sha256", secret).update(`${normalizeEmail(email)}:${code}`).digest("hex");
}

export interface CodeRecord {
  email: string;
  codeHash: string;
  attempts: number;
  expiresAt: Date;
  usedAt: Date | null;
}

export type CheckResult = "ok" | "expired" | "used" | "too_many" | "mismatch";

export function checkCode(rec: CodeRecord, email: string, code: string, secret: string, now = new Date()): CheckResult {
  if (rec.usedAt) return "used";
  if (rec.expiresAt.getTime() <= now.getTime()) return "expired";
  if (rec.attempts >= CODE_MAX_ATTEMPTS) return "too_many";
  const clean = code.replace(/\D/g, "");
  if (clean.length !== 6) return "mismatch";
  const a = Buffer.from(hashCode(email, clean, secret), "hex");
  const b = Buffer.from(rec.codeHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b) ? "ok" : "mismatch";
}

export const CHECK_MESSAGES: Record<Exclude<CheckResult, "ok">, string> = {
  expired: "Код устарел. Запросите новый.",
  used: "Код уже использован. Запросите новый.",
  too_many: "Слишком много попыток. Запросите новый код.",
  mismatch: "Неверный код.",
};
