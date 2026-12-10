import { headers } from "next/headers";
import { retryPayment } from "@/server/orders";
import { clientIp, rateLimit } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

/** Повторная оплата со страницы заказа (форма POST, ответ 303 на страницу оплаты). */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const token = String(form?.get("token") ?? "");
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return new Response("Bad request", { status: 400 });
  const back = (q: string) => new Response(null, { status: 303, headers: { location: `/order/${token}?payment=${q}` } });
  if (!rateLimit(`pay:${clientIp(await headers())}`, 10, 10 * 60_000)) return back("error");
  const url = await retryPayment(token);
  return url ? new Response(null, { status: 303, headers: { location: url } }) : back("error");
}
