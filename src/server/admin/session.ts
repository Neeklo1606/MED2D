/**
 * Подписанная сессия админки: `<base64url(json)>.<base64url(hmac-sha256)>` в httpOnly-cookie.
 * Только Web Crypto, без node:crypto: модуль работает и в proxy, и в тестах.
 */
export type Role = "owner" | "manager";
export interface SessionPayload {
  uid: number;
  email: string;
  role: Role;
  /** unix ms */
  exp: number;
}

export const SESSION_COOKIE = "mf_admin";
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const enc = new TextEncoder();

function b64url(bytes: Uint8Array) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

let warned = false;
/** Секрет подписи: ADMIN_SESSION_SECRET, иначе производный от DATABASE_URL (только для разработки). */
export function sessionSecret(env: Record<string, string | undefined> = process.env) {
  const s = env.ADMIN_SESSION_SECRET;
  if (s && s.length >= 16) return s;
  if (env.NODE_ENV === "production" && !warned) {
    warned = true;
    console.warn("[admin] ADMIN_SESSION_SECRET не задан или короче 16 символов: используется производный ключ");
  }
  return `medform-dev-admin:${env.DATABASE_URL ?? "local"}`;
}

async function hmac(secret: string, data: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data))));
}

/** Сравнение без раннего выхода. */
export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function signSession(p: SessionPayload, secret: string) {
  const body = b64url(enc.encode(JSON.stringify(p)));
  return `${body}.${await hmac(secret, body)}`;
}

export async function verifySession(token: string | undefined | null, secret: string, now = Date.now()): Promise<SessionPayload | null> {
  if (!token || token.length > 2048) return null;
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined) return null;
  if (!safeEqual(sig, await hmac(secret, body))) return null;
  try {
    const p = JSON.parse(new TextDecoder().decode(fromB64url(body))) as SessionPayload;
    if (typeof p.uid !== "number" || typeof p.email !== "string" || (p.role !== "owner" && p.role !== "manager")) return null;
    if (typeof p.exp !== "number" || p.exp <= now) return null;
    return p;
  } catch {
    return null;
  }
}
