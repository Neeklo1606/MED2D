import { logout } from "@/server/account/auth";

export const dynamic = "force-dynamic";

export async function POST() {
  await logout();
  return Response.json({ ok: true });
}
