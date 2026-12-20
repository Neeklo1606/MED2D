/**
 * События уведомлений и строки очереди notification_outbox для них. Чистые функции без БД и сети (покрыты тестами).
 */
import { APP_URL } from "@/lib/env";
import { MANAGER_NOTIFY_STATUSES } from "@/lib/order-status";
import { emailOrderStatus, type LeadSummary, type OrderSummary } from "./templates";

export interface NotifyEvents {
  /** Новый заказ. order: полная сводка с контактами; showContacts: показывать ли телефон и email в Telegram-чате. */
  "order.created": { order: OrderSummary & { orderId: number }; showContacts?: boolean };
  /** Смена статуса заказа: письмо покупателю (если статус из CUSTOMER_NOTIFY_STATUSES). */
  "order.status": { orderId: number; number: string; token?: string; status: string; name?: string; email: string; totalKop?: number; manager?: boolean; tracking?: string | null };
  /** Новая заявка (вопрос, подбор размера, заказ на отделение). */
  "lead.created": { lead: LeadSummary };
  /** Проверка каналов из настроек админки: сообщение в Telegram и письмо менеджерам. */
  "notify.test": { by: string };
}
export type NotifyEvent = keyof NotifyEvents;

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
      const rows: Row[] = emailOrderStatus(s, APP_URL) && s.email ? [{ channel: "email", payload: { kind: event, to: "customer", email: s.email, order: s } }] : [];
      // оплату и возврат ставит платёжная система: менеджеры узнают о них в Telegram и письмом
      if (s.manager && MANAGER_NOTIFY_STATUSES.has(s.status)) {
        const order = { orderId: s.orderId, number: s.number, status: s.status, totalKop: s.totalKop };
        rows.push({ channel: "telegram", payload: { kind: event, to: "manager", order } }, { channel: "email", payload: { kind: event, to: "manager", order } });
      }
      return rows;
    }
    case "lead.created":
      return [
        { channel: "telegram", payload: { kind: event, lead: (p as NotifyEvents["lead.created"]).lead } },
        { channel: "email", payload: { kind: event, to: "manager", lead: (p as NotifyEvents["lead.created"]).lead } },
      ];
    case "notify.test":
      return [
        { channel: "telegram", payload: { kind: event, by: (p as NotifyEvents["notify.test"]).by } },
        { channel: "email", payload: { kind: event, to: "manager", by: (p as NotifyEvents["notify.test"]).by } },
      ];
    default:
      return [];
  }
}

