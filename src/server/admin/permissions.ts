import type { Role, SessionPayload } from "./session";

/** Разделы админки. Владелец может всё, менеджер всё, кроме настроек, списка админов и журнала. */
export type Section = "orders" | "leads" | "catalog" | "content" | "settings" | "admins" | "audit" | "export";

const OWNER_ONLY: Section[] = ["settings", "admins", "audit"];

export function can(role: Role | null | undefined, section: Section) {
  if (role === "owner") return true;
  if (role === "manager") return !OWNER_ONLY.includes(section);
  return false;
}

/** Адреса без входа: форма входа и выдача кода. */
const PUBLIC = ["/admin/login", "/api/admin/auth/request", "/api/admin/auth/verify"];

const isUnder = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

export const isAdminPath = (path: string) => isUnder(path, "/admin") || isUnder(path, "/api/admin");

/** Раздел по адресу: для проверки роли ещё в proxy. */
export function sectionOf(path: string): Section | null {
  const m = /^\/(?:api\/)?admin\/([a-z-]+)/.exec(path);
  const s = m?.[1];
  if (s === "settings" || s === "audit" || s === "admins") return s;
  if (s === "export") return "export";
  return null;
}

export type GuardResult = "pass" | "login" | "unauthorized" | "forbidden";

/** Решение proxy для запроса: пропустить, отправить на вход, 401 для API или 403. */
export function guard(path: string, session: SessionPayload | null): GuardResult {
  if (!isAdminPath(path)) return "pass";
  if (PUBLIC.some((p) => isUnder(path, p))) return "pass";
  if (!session) return path.startsWith("/api/") ? "unauthorized" : "login";
  const section = sectionOf(path);
  if (section && !can(session.role, section)) return "forbidden";
  return "pass";
}

/** Куда вернуть после входа: только внутренние адреса админки. */
export function safeNext(next: string | null | undefined) {
  if (!next || !next.startsWith("/admin") || next.startsWith("//") || next.includes("\\") || next.startsWith("/admin/login")) return "/admin";
  return next;
}
