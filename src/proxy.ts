import { NextResponse, type NextRequest } from "next/server";
import { guard } from "@/server/admin/permissions";
import { SESSION_COOKIE, sessionSecret, verifySession } from "@/server/admin/session";

/** Охрана /admin и /api/admin: подпись сессии и роль. Полная проверка админа в БД — в requireAdmin. */
export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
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

export const config = { matcher: ["/admin", "/admin/:path*", "/api/admin/:path*"] };
