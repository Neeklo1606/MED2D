/**
 * Обработка уведомлений об оплате. Без БД: хранилище передаётся снаружи (store.ts), в тестах подменяется.
 * Телу уведомления не доверяем: статус платежа всегда перечитываем из API провайдера.
 * Идемпотентность: смена статуса заказа идёт условным UPDATE (только из разрешённых статусов),
 * событие order_event пишется, только если строка реально изменилась. Повтор уведомления ничего не меняет.
 */
import type { RemotePayment } from "./yookassa";

export type OrderStatus = "new" | "in_progress" | "contacted" | "confirmed" | "shipped" | "completed" | "cancelled" | "awaiting_payment" | "paid" | "refunded";

export interface PayableOrder { id: number; number: string; token: string; status: OrderStatus; totalKop: number; paymentId: string | null }

export interface PaymentRepo {
  findByPayment(paymentId: string, token?: string): Promise<PayableOrder | null>;
  /** Атомарно: status -> to, только если текущий статус в from. true = изменено (и записано событие). */
  transition(orderId: number, from: OrderStatus[], to: OrderStatus, patch: { paymentStatus: string; paymentId: string }, actor: string): Promise<boolean>;
  setPaymentStatus(orderId: number, paymentStatus: string): Promise<void>;
  /** Уведомление менеджеру об оплате, возврате или деньгах, которые некуда зачесть (outbox). */
  notify(order: PayableOrder, kind: "paid" | "refunded" | "payment_problem"): Promise<void>;
}

/** Из каких статусов заказ может стать оплаченным. Отменённые и отправленные не трогаем. */
export const PAYABLE_FROM: OrderStatus[] = ["new", "awaiting_payment", "in_progress", "contacted", "confirmed"];

/** После оплаты заказ едет дальше: полный возврат возможен на любом из этих шагов. */
export const REFUNDABLE_FROM: OrderStatus[] = ["paid", "confirmed", "shipped", "completed"];

export type ApplyResult = "extra_payment" | "paid" | "refunded" | "already" | "pending" | "canceled" | "amount_mismatch" | "ignored";

export async function applyPayment(order: PayableOrder, p: RemotePayment, repo: PaymentRepo, actor: string): Promise<ApplyResult> {
  if (order.paymentId && order.paymentId !== p.id && p.status !== "succeeded") return "ignored"; // старая попытка оплаты
  if (p.status === "succeeded" && p.paid) {
    if (p.refundedKop > 0 && p.refundedKop >= p.amountKop) {
      // вернули лишний платёж: сам заказ оплачен другим и остаётся в силе
      if (order.paymentId && order.paymentId !== p.id) return "ignored";
      const changed = await repo.transition(order.id, REFUNDABLE_FROM, "refunded", { paymentStatus: "refunded", paymentId: p.id }, actor);
      if (changed) await repo.notify(order, "refunded");
      return changed ? "refunded" : "already";
    }
    if (p.amountKop !== order.totalKop) {
      await repo.setPaymentStatus(order.id, "amount_mismatch");
      return "amount_mismatch";
    }
    const changed = await repo.transition(order.id, PAYABLE_FROM, "paid", { paymentStatus: "succeeded", paymentId: p.id }, actor);
    if (changed) { await repo.notify(order, "paid"); return "paid"; }
    // деньги пришли, а зачесть их некуда: заказ отменён или уже оплачен другим платежом. Решает менеджер
    if (order.status === "cancelled" || (order.paymentId && order.paymentId !== p.id)) {
      await repo.notify(order, "payment_problem");
      return "extra_payment";
    }
    return "already";
  }
  if (order.status === "paid" || order.status === "refunded") return "already";
  if (p.status === "canceled") { await repo.setPaymentStatus(order.id, "canceled"); return "canceled"; }
  await repo.setPaymentStatus(order.id, p.status);
  return "pending";
}

export interface NotificationDeps {
  repo: PaymentRepo;
  fetchPayment(id: string): Promise<RemotePayment>;
}

/** Тело уведомления ЮKassa: { type: "notification", event, object }. Возвращает HTTP-статус для ответа. */
export async function handleYookassaNotification(body: unknown, deps: NotificationDeps): Promise<{ status: number; result: ApplyResult | "bad_request" | "unknown_order" }> {
  const b = body as { type?: string; event?: string; object?: { id?: string; payment_id?: string; metadata?: Record<string, string> } } | null;
  if (!b || b.type !== "notification" || typeof b.event !== "string" || !b.object) return { status: 400, result: "bad_request" };
  const paymentId = b.event.startsWith("refund.") ? b.object.payment_id : b.object.id;
  if (!paymentId || !/^[\w-]{10,64}$/.test(paymentId)) return { status: 400, result: "bad_request" };
  // перечитываем платёж из API: это и есть проверка подлинности уведомления
  const p = await deps.fetchPayment(paymentId);
  const order = await deps.repo.findByPayment(p.id, p.metadata.order_token);
  if (!order) return { status: 200, result: "unknown_order" };
  return { status: 200, result: await applyPayment(order, p, deps.repo, "yookassa") };
}
