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

/** Кнопки в Telegram: статус и подпись (по ТЗ: взять в работу, связались, отменить; плюс подтвердить и отправлен). row: ряд клавиатуры. */
export const TELEGRAM_STATUS_BUTTONS = [
  { status: "in_progress", label: "В работу", row: 0 },
  { status: "contacted", label: "Связались", row: 0 },
  { status: "confirmed", label: "Подтвердить", row: 0 },
  { status: "shipped", label: "Отправлен", row: 1 },
  { status: "cancelled", label: "Отменить", row: 1 },
] as const;

/** Статусы, о которых менеджеры узнают отдельным сообщением: их ставит платёжная система, а не менеджер. */
export const MANAGER_NOTIFY_STATUSES = new Set(["paid", "refunded"]);
