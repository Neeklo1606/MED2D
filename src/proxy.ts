import { NextResponse, type NextRequest } from "next/server";
import { guard } from "@/server/admin/permissions";
import { SESSION_COOKIE, sessionSecret, verifySession } from "@/server/admin/session";

const isAdminArea = (path: string) => path === "/admin" || path.startsWith("/admin/") || path.startsWith("/api/admin/");

/**
 * Охрана /admin и /api/admin: подпись сессии и роль. Полная проверка админа в БД — в requireAdmin.
 * Остальные страницы: X-Robots-Tag по INDEXING_ENABLED во время работы. В next.config.headers() его ставить нельзя:
 * заголовки фиксируются при сборке, а Docker-образ собирается без .env, и включённая индексация осталась бы закрытой.
 */
export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (!isAdminArea(path)) {
    const r = NextResponse.next();
    if (process.env.INDEXING_ENABLED !== "true") r.headers.set("X-Robots-Tag", "noindex, nofollow");
    return r;
  }
  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value, sessionSecret());
  const res = guard(path, session);
  if (res === "pass") {
    const r = NextResponse.next();
    r.headers.set("Cache-Control", "no-store");
    r.headers.set("X-Robots-Tag", "noindex, nofollow");
    return r;
  }
  if (res === "unauthorized") return NextResponse.json({ error: "Нужен вход" }, { status: 401 });
  if (res === "forbidden") {
    if (path.startsWith("/api/")) return NextResponse.json({ error: "Нет доступа" }, { status: 403 });
    return NextResponse.redirect(new URL("/admin/orders?denied=1", req.url));
  }
  const url = new URL("/admin/login", req.url);
  if (path !== "/admin") url.searchParams.set("next", path + req.nextUrl.search);
  return NextResponse.redirect(url);
}

// всё, кроме статики Next и файлов из public (у них в адресе есть точка: .webp, .woff2, .glb ...)
export const config = { matcher: ["/((?!_next/static|_next/image|.*\\.[a-z0-9]+$).*)", "/llms.txt", "/llms-full.txt", "/robots.txt", "/sitemap.xml"] };
