import { retryPayment } from "@/server/orders";
import { clientIp, rateLimit } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

/** Повторная оплата со страницы заказа: отдаёт адрес страницы оплаты. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { token?: unknown } | null;
  const token = String(body?.token ?? "");
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return Response.json({ error: "bad request" }, { status: 400 });
  if (!rateLimit(`pay:${clientIp(req.headers)}`, 10, 10 * 60_000)) return Response.json({ error: "too many requests" }, { status: 429 });
  const url = await retryPayment(token);
  return url ? Response.json({ url }) : Response.json({ error: "payment unavailable" }, { status: 503 });
}
