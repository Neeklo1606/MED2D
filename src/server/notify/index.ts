import "server-only";
import { eq, sql } from "drizzle-orm";
import { APP_URL } from "@/lib/env";
import { db, schema } from "../db";
import { managerEmail, sendEmail, sendTelegram } from "./channels";
import { OUTBOX_LEASE_MS, processOutbox, type OutboxRow, type OutboxStore, type SendResult } from "./outbox-core";
import {
  emailLeadManager, emailOrderManager, emailOrderReceived, emailOrderStatus, telegramLeadText, telegramOrderText, telegramStatusKeyboard,
  type LeadSummary, type OrderSummary,
} from "./templates";

/**
 * Уведомления через outbox: notify() только пишет строки в notification_outbox (в той же транзакции, что и заказ или заявка),
 * воркер (startOutboxWorker, запускается из src/instrumentation.ts) отправляет их с повторами.
 */

export interface NotifyEvents {
  /** Новый заказ. order: полная сводка с контактами; showContacts: показывать ли телефон и email в Telegram-чате. */
  "order.created": { order: OrderSummary & { orderId: number }; showContacts?: boolean };
  /** Смена статуса заказа: письмо покупателю (если статус из CUSTOMER_NOTIFY_STATUSES). */
  "order.status": { orderId: number; number: string; token?: string; status: string; name?: string; email: string };
  /** Новая заявка (вопрос, подбор размера, заказ на отделение). */
  "lead.created": { lead: LeadSummary };
}
export type NotifyEvent = keyof NotifyEvents;

type Db = typeof db;
/** db или транзакция drizzle. */
export type Executor = Pick<Db, "insert">;

type Row = { channel: "telegram" | "email"; payload: Record<string, unknown> };

export function outboxRows<E extends NotifyEvent>(event: E, p: NotifyEvents[E]): Row[] {
  switch (event) {
    case "order.created": {
      const { order, showContacts } = p as NotifyEvents["order.created"];
      const forChat: OrderSummary = showContacts ? order : { ...order, phone: undefined, email: undefined };
      const rows: Row[] = [
        { channel: "telegram", payload: { kind: event, order: forChat } },
        { channel: "email", payload: { kind: event, to: "manager", order } },
      ];
      if (order.email) rows.push({ channel: "email", payload: { kind: event, to: "customer", email: order.email, order } });
      return rows;
    }
    case "order.status": {
      const s = p as NotifyEvents["order.status"];
      return emailOrderStatus(s, APP_URL) ? [{ channel: "email", payload: { kind: event, to: "customer", email: s.email, order: s } }] : [];
    }
    case "lead.created":
      return [
        { channel: "telegram", payload: { kind: event, lead: (p as NotifyEvents["lead.created"]).lead } },
        { channel: "email", payload: { kind: event, to: "manager", lead: (p as NotifyEvents["lead.created"]).lead } },
      ];
    default:
      return [];
  }
}

/** Ставит уведомления о событии в очередь. Передайте tx, чтобы запись шла в одной транзакции с заказом или заявкой. */
export async function notify<E extends NotifyEvent>(event: E, payload: NotifyEvents[E], tx: Executor = db) {
  const rows = outboxRows(event, payload);
  if (rows.length) await tx.insert(schema.notificationOutbox).values(rows);
  kickOutbox();
  return rows.length;
}

// ---------- отправка одной строки ----------

type Payload = {
  kind?: string; to?: string; email?: string; template?: string; number?: string;
  order?: OrderSummary & { status?: string }; lead?: LeadSummary;
} & Partial<OrderSummary>;

export async function sendRow(row: OutboxRow): Promise<SendResult> {
  const p = (row.payload ?? {}) as Payload;
  // строки, записанные до появления notify() (без kind), тоже отправляем
  const order = p.order ?? (p.kind ? undefined : (p as OrderSummary));
  if (row.channel === "telegram") {
    if (p.kind === "lead.created" && p.lead) return sendTelegram(telegramLeadText(p.lead));
    if ((p as { type?: string }).type === "lead") {
      const legacy = p as unknown as { id?: number; kind: string; name?: string; message?: string };
      return sendTelegram(telegramLeadText({ leadId: legacy.id, kind: legacy.kind, data: { name: legacy.name ?? "", message: legacy.message ?? "" } }));
    }
    if (order?.number) return sendTelegram(telegramOrderText(order, { appUrl: APP_URL }), telegramStatusKeyboard(order.orderId));
    return { ok: false, error: "unknown telegram payload", retry: false };
  }
  if (row.channel === "email") {
    const to = p.to === "manager" ? managerEmail() : p.to === "customer" ? (p.email ?? "") : (p.to ?? "");
    if (p.kind === "lead.created" && p.lead) return sendEmail(to, emailLeadManager(p.lead, APP_URL));
    if (p.kind === "order.status" && p.order?.status) {
      const mail = emailOrderStatus({ ...p.order, status: p.order.status }, APP_URL);
      return mail ? sendEmail(to, mail) : { ok: false, skipped: `no email for status ${p.order.status}` };
    }
    if (p.to === "manager" && order?.number) return sendEmail(to, emailOrderManager(order, APP_URL));
    if (order?.number) return sendEmail(to, emailOrderReceived(order, APP_URL));
    if (p.template === "order-received" && p.number) return sendEmail(to, emailOrderReceived({ number: p.number, totalKop: 0, name: "" }, APP_URL));
    return { ok: false, error: "unknown email payload", retry: false };
  }
  return { ok: false, error: `unknown channel ${row.channel}`, retry: false };
}

// ---------- хранилище в Postgres ----------

export const dbOutboxStore: OutboxStore = {
  async claimDue(now, limit) {
    const lease = new Date(now.getTime() + OUTBOX_LEASE_MS);
    const rows = await db.execute<{ id: number; channel: string; payload: unknown; attempts: number }>(sql`
      update notification_outbox set next_attempt_at = ${lease.toISOString()}::timestamptz
      where id in (
        select id from notification_outbox
        where status = 'pending' and next_attempt_at <= ${now.toISOString()}::timestamptz
        order by id limit ${limit} for update skip locked
      )
      returning id, channel, payload, attempts`);
    return [...rows].sort((a, b) => a.id - b.id);
  },
  async markSent(id, attempts) {
    await db.update(schema.notificationOutbox).set({ status: "sent", attempts, lastError: null }).where(eq(schema.notificationOutbox.id, id));
  },
  async markRetry(id, attempts, nextAttemptAt, error) {
    await db.update(schema.notificationOutbox).set({ attempts, nextAttemptAt, lastError: error }).where(eq(schema.notificationOutbox.id, id));
  },
  async markFailed(id, attempts, error) {
    await db.update(schema.notificationOutbox).set({ status: "failed", attempts, lastError: error }).where(eq(schema.notificationOutbox.id, id));
  },
};

// ---------- воркер ----------

const g = globalThis as unknown as { __outboxTimer?: ReturnType<typeof setInterval>; __outboxRunning?: boolean; __outboxKick?: ReturnType<typeof setTimeout> };

export async function runOutboxOnce() {
  if (g.__outboxRunning) return null;
  g.__outboxRunning = true;
  try {
    return await processOutbox(dbOutboxStore, sendRow);
  } catch (e) {
    console.error("[notify] outbox tick failed", e);
    return null;
  } finally {
    g.__outboxRunning = false;
  }
}

/** Запускает отправщик по интервалу (NOTIFY_INTERVAL_MS, по умолчанию 5 с). Повторный вызов ничего не делает. */
export function startOutboxWorker() {
  if (g.__outboxTimer || process.env.NOTIFY_WORKER === "off") return;
  const every = Math.max(1000, Number(process.env.NOTIFY_INTERVAL_MS) || 5000);
  g.__outboxTimer = setInterval(() => void runOutboxOnce(), every);
  g.__outboxTimer.unref?.();
  console.log(`[notify] outbox worker started, every ${every} ms; telegram ${process.env.TELEGRAM_BOT_TOKEN ? "on" : "off"}, email ${process.env.SMTP_HOST ? "on" : "off"}`);
}

/** Сразу после записи в очередь пробуем отправить (транзакция к этому моменту обычно уже закрыта). */
export function kickOutbox(delayMs = 400) {
  if (!g.__outboxTimer) return;
  clearTimeout(g.__outboxKick);
  g.__outboxKick = setTimeout(() => void runOutboxOnce(), delayMs);
}

// ---------- заказ из БД (для Telegram после смены статуса) ----------

export const DELIVERY_LABEL: Record<string, string> = { pickup: "Пункт выдачи", courier: "Курьер" };

export async function orderSummaryFromDb(orderId: number, opts: { showContacts?: boolean } = {}): Promise<(OrderSummary & { orderId: number; status: string }) | null> {
  const [o] = await db.select().from(schema.order).where(eq(schema.order.id, orderId));
  if (!o) return null;
  const items = await db.select().from(schema.orderItem).where(eq(schema.orderItem.orderId, o.id));
  return {
    orderId: o.id, number: o.number, token: o.token, status: o.status, totalKop: o.totalKop, itemsTotalKop: o.itemsTotalKop,
    deliveryKop: o.deliveryKop, delivery: DELIVERY_LABEL[o.deliveryMethod] ?? o.deliveryMethod, name: o.customer.name, city: o.city,
    address: o.address, comment: o.comment,
    items: items.map((i) => ({ title: i.titleSnapshot, color: i.colorSnapshot, size: i.sizeSnapshot, qty: i.qty, priceKop: i.priceSnapshotKop })),
    ...(opts.showContacts ? { phone: o.customer.phone, email: o.customer.email } : {}),
  };
}

type OrderStatus = (typeof schema.orderStatus.enumValues)[number];

/** Меняет статус заказа, пишет order_event и ставит письмо покупателю в очередь. Одна транзакция. */
export async function setOrderStatus(orderId: number, status: OrderStatus, actor: string) {
  return db.transaction(async (tx) => {
    const [o] = await tx.select().from(schema.order).where(eq(schema.order.id, orderId)).for("update");
    if (!o) return null;
    if (o.status === status) return { changed: false as const, order: o };
    await tx.update(schema.order).set({ status, updatedAt: new Date() }).where(eq(schema.order.id, orderId));
    await tx.insert(schema.orderEvent).values({ orderId, status, actor });
    await notify("order.status", { orderId, number: o.number, token: o.token, status, name: o.customer.name, email: o.customer.email }, tx);
    return { changed: true as const, order: { ...o, status } };
  });
}

export const ORDER_STATUSES = schema.orderStatus.enumValues;
