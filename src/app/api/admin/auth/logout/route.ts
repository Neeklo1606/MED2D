import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/server/admin/session";

export const dynamic = "force-dynamic";

export async function POST() {
  (await cookies()).delete(SESSION_COOKIE);
  // относительный адрес: за прокси req.url указывает на внутренний хост
  return new Response(null, { status: 303, headers: { location: "/admin/login" } });
}
