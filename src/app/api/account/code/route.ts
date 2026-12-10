import { headers } from "next/headers";
import { emailSchema } from "@/lib/account";
import { fieldErrors } from "@/lib/checkout";
import { requestLoginCode } from "@/server/account/auth";
import { clientIp } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const parsed = emailSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ errors: fieldErrors(parsed.error) }, { status: 422 });
  try {
    const r = await requestLoginCode(parsed.data.email, clientIp(await headers()));
    if (!r.ok) return Response.json({ errors: r.errors }, { status: r.status });
    return Response.json({ ok: true, ...(r.devCode ? { devCode: r.devCode } : {}) });
  } catch (e) {
    console.error("[account] code request failed", e);
    return Response.json({ errors: { form: "Не удалось отправить код. Попробуйте ещё раз через минуту." } }, { status: 500 });
  }
}
