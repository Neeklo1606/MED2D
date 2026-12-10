import { cookies, headers } from "next/headers";
import { loginSchema } from "@/lib/account";
import { fieldErrors } from "@/lib/checkout";
import { sessionCookie, verifyLoginCode } from "@/server/account/auth";
import { clientIp } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const parsed = loginSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ errors: fieldErrors(parsed.error) }, { status: 422 });
  try {
    const r = await verifyLoginCode(parsed.data.email, parsed.data.code, clientIp(await headers()));
    if (!r.ok) return Response.json({ errors: r.errors }, { status: r.status });
    (await cookies()).set(sessionCookie(r.token, r.expires));
    return Response.json({ ok: true });
  } catch (e) {
    console.error("[account] login failed", e);
    return Response.json({ errors: { form: "Не удалось войти. Попробуйте ещё раз через минуту." } }, { status: 500 });
  }
}
