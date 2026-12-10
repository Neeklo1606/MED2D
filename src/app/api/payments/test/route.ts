import { getOrderByToken } from "@/server/orders";
import { dbPaymentRepo } from "@/server/payments/store";
import { applyPayment } from "@/server/payments/webhook";
import { paymentProvider } from "@/server/providers/payment";

export const dynamic = "force-dynamic";

/** Тестовая оплата (PAYMENTS_PROVIDER=test): имитирует уведомление об успехе или отмене. Не включать на боевом. */
export async function POST(req: Request) {
  if (paymentProvider().name !== "test") return new Response("Not found", { status: 404 });
  const form = await req.formData().catch(() => null);
  const token = String(form?.get("token") ?? "");
  const action = String(form?.get("action") ?? "pay");
  const o = await getOrderByToken(token);
  if (!o || !o.paymentId) return new Response("Not found", { status: 404 });
  await applyPayment(o, {
    id: o.paymentId, status: action === "cancel" ? "canceled" : "succeeded", paid: action !== "cancel",
    amountKop: o.totalKop, refundedKop: 0, metadata: { order_token: o.token },
  }, dbPaymentRepo, "test");
  return new Response(null, { status: 303, headers: { location: `/order/${o.token}?payment=return` } });
}
