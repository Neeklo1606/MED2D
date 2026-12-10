import { headers } from "next/headers";
import { requestCode } from "@/server/admin/auth";
import { clientIp } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { email?: unknown } | null;
  const r = await requestCode(typeof body?.email === "string" ? body.email : "", clientIp(await headers()));
  if (!r.ok) return Response.json({ error: r.error }, { status: r.status });
  return Response.json({ ok: true, ...(r.devCode ? { devCode: r.devCode } : {}) });
}
