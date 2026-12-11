import "server-only";
import { and, eq, inArray, or } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { notify } from "@/server/notify";
import { paymentProvider } from "@/server/providers/payment";
import { applyPayment, type PayableOrder, type PaymentRepo } from "./webhook";

const cols = {
  id: schema.order.id, number: schema.order.number, token: schema.order.token, status: schema.order.status,
  totalKop: schema.order.totalKop, paymentId: schema.order.paymentId,
};

/** Хранилище платежей на Postgres: условный UPDATE + событие в одной транзакции. */
export const dbPaymentRepo: PaymentRepo = {
  async findByPayment(paymentId, token) {
    const cond = token && /^[A-Za-z0-9_-]{20,64}$/.test(token) ? or(eq(schema.order.paymentId, paymentId), eq(schema.order.token, token)) : eq(schema.order.paymentId, paymentId);
    const [o] = await db.select(cols).from(schema.order).where(cond).limit(1);
    return o ?? null;
  },
  async transition(orderId, from, to, patch, actor) {
    return db.transaction(async (tx) => {
      const rows = await tx.update(schema.order)
        .set({ status: to, paymentStatus: patch.paymentStatus, paymentId: patch.paymentId, updatedAt: new Date() })
        .where(and(eq(schema.order.id, orderId), inArray(schema.order.status, from)))
        .returning({ id: schema.order.id });
      if (!rows.length) return false;
      await tx.insert(schema.orderEvent).values({ orderId, status: to, actor });
      return true;
    });
  },
  async setPaymentStatus(orderId, paymentStatus) {
    await db.update(schema.order).set({ paymentStatus, updatedAt: new Date() }).where(eq(schema.order.id, orderId));
  },
  async notify(order, kind) {
    // письмо покупателю о смене статуса и копия менеджеру идут через общую очередь уведомлений
    const [o] = await db.select({ customer: schema.order.customer }).from(schema.order).where(eq(schema.order.id, order.id)).limit(1);
    await notify("order.status", { orderId: order.id, number: order.number, token: order.token, status: kind, name: o?.customer.name ?? "", email: o?.customer.email ?? "", totalKop: order.totalKop, manager: true });
  },
};

/** Сверка при возврате покупателя со страницы оплаты: уведомление могло ещё не прийти. */
export async function syncPayment(order: PayableOrder) {
  const provider = paymentProvider();
  if (!provider.getPayment || !order.paymentId || order.status !== "awaiting_payment") return null;
  try {
    return await applyPayment(order, await provider.getPayment(order.paymentId), dbPaymentRepo, provider.name);
  } catch (e) {
    console.error("[payments] sync failed", e);
    return null;
  }
}
