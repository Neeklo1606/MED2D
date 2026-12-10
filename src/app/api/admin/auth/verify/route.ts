import { cookies, headers } from "next/headers";
import { sessionCookie, verifyCode } from "@/server/admin/auth";
import { clientIp } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { email?: unknown; code?: unknown } | null;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const r = await verifyCode(str(body?.email), str(body?.code), clientIp(await headers()));
  if (!r.ok) return Response.json({ error: r.error }, { status: r.status });
  (await cookies()).set(sessionCookie(r.token));
  return Response.json({ ok: true });
}
