import { headers } from "next/headers";
import { dbPaymentRepo } from "@/server/payments/store";
import { handleYookassaNotification } from "@/server/payments/webhook";
import { ipInRanges } from "@/server/payments/yookassa";
import { paymentProvider } from "@/server/providers/payment";
import { clientIp } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

/**
 * Уведомления ЮKassa (payment.succeeded, payment.canceled, refund.succeeded).
 * Проверка: IP из списка ЮKassa (за nginx берём X-Real-IP) + статус платежа перечитывается из API.
 * Ответ 200 на повтор и неизвестный заказ (иначе ЮKassa будет повторять сутки), 5xx при сбое API.
 */
export async function POST(req: Request) {
  const provider = paymentProvider();
  if (provider.name !== "yookassa" || !provider.getPayment) return Response.json({ error: "disabled" }, { status: 404 });
  const ip = clientIp(await headers());
  if (process.env.YOOKASSA_WEBHOOK_IP_CHECK !== "false" && !ipInRanges(ip)) {
    console.warn("[payments] webhook from unexpected ip", ip);
    return Response.json({ error: "forbidden" }, { status: 403 });
  }
  const body = await req.json().catch(() => null);
  try {
    const r = await handleYookassaNotification(body, { repo: dbPaymentRepo, fetchPayment: (id) => provider.getPayment!(id) });
    if (r.result !== "already") console.log("[payments] yookassa notification", r.result);
    return Response.json({ ok: r.status === 200, result: r.result }, { status: r.status });
  } catch (e) {
    console.error("[payments] webhook failed", e);
    return Response.json({ error: "retry" }, { status: 503 });
  }
}
