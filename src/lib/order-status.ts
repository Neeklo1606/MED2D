/** Подписи статусов заказа для покупателя (кабинет, письма, Telegram). */
export const ORDER_STATUS_LABEL: Record<string, string> = {
  new: "Новая",
  in_progress: "В работе",
  contacted: "Менеджер связался",
  confirmed: "Подтверждена",
  shipped: "Отправлена",
  completed: "Выполнена",
  cancelled: "Отменена",
  awaiting_payment: "Ожидает оплаты",
  paid: "Оплачена",
  refunded: "Возврат",
};

export const statusLabel = (s: string) => ORDER_STATUS_LABEL[s] ?? s;

/** Статусы, о которых покупатель получает письмо. */
export const CUSTOMER_NOTIFY_STATUSES = new Set(["confirmed", "shipped", "completed", "cancelled", "paid", "refunded"]);

/** Кнопки в Telegram: статус и подпись. */
export const TELEGRAM_STATUS_BUTTONS = [
  { status: "confirmed", label: "Подтвердить" },
  { status: "cancelled", label: "Отменить" },
  { status: "shipped", label: "Отправлен" },
] as const;
