import "server-only";
import { and, eq, inArray, or } from "drizzle-orm";
import { db, schema } from "@/server/db";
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
    // модуль уведомлений (src/server/notify) разбирает outbox; здесь только постановка в очередь
    const payload = { type: "payment", kind, number: order.number, totalKop: order.totalKop };
    await db.insert(schema.notificationOutbox).values([
      { channel: "telegram", payload },
      { channel: "email", payload: { ...payload, to: "manager" } },
    ]);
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
