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

/** Статус в мужском роде: в письмах и сообщениях речь о заказе, а не о заявке. */
const ORDER_STATE: Record<string, string> = {
  confirmed: "подтверждён", shipped: "отправлен", completed: "выполнен", cancelled: "отменён", paid: "оплачен",
  payment_problem: "нужна проверка оплаты",
};
export const orderState = (s: string) => ORDER_STATE[s] ?? statusLabel(s).toLowerCase();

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

/** О чём менеджеры узнают отдельным сообщением: это сообщает платёжная система. payment_problem — деньги пришли по отменённому
 * или уже оплаченному заказу, статус заказа при этом не меняется. */
export const MANAGER_NOTIFY_STATUSES = new Set(["paid", "refunded", "payment_problem"]);
