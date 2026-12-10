import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/server/admin/session";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  (await cookies()).delete(SESSION_COOKIE);
  return Response.redirect(new URL("/admin/login", req.url), 303);
}
