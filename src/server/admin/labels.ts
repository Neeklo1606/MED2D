import { DELIVERY_LABELS as CHECKOUT_DELIVERY_LABELS } from "@/lib/checkout";

/** Подписи для админки (общие для сервера и клиента). */
export type OrderStatus =
  | "new" | "in_progress" | "contacted" | "confirmed" | "shipped" | "completed" | "cancelled"
  | "awaiting_payment" | "paid" | "refunded";

export const STATUS_LABELS: Record<OrderStatus, string> = {
  new: "Новый",
  in_progress: "В работе",
  contacted: "Связались",
  confirmed: "Подтверждён",
  awaiting_payment: "Ждёт оплаты",
  paid: "Оплачен",
  shipped: "Отправлен",
  completed: "Выполнен",
  cancelled: "Отменён",
  refunded: "Возврат",
};

/** Статусы, которые менеджер ставит руками (completed = «выполнен»). */
export const MANAGER_STATUSES: OrderStatus[] = ["new", "in_progress", "contacted", "confirmed", "paid", "shipped", "completed", "cancelled", "refunded"];
export const ALL_STATUSES = Object.keys(STATUS_LABELS) as OrderStatus[];

export const STATUS_TONE: Record<OrderStatus, string> = {
  new: "bg-accent text-white",
  in_progress: "bg-[#e8eefb] text-accent",
  contacted: "bg-[#e8eefb] text-accent",
  confirmed: "bg-[#e8eefb] text-accent",
  awaiting_payment: "bg-[#fff4d6] text-[#7a5a00]",
  paid: "bg-[#e3f4ea] text-[#1d6b3d]",
  shipped: "bg-[#e3f4ea] text-[#1d6b3d]",
  completed: "bg-ink text-white",
  cancelled: "bg-[#f6e3e3] text-[#9b2c2c]",
  refunded: "bg-[#f6e3e3] text-[#9b2c2c]",
};

export const LEAD_STATUSES: Record<string, string> = { new: "Новая", in_progress: "В работе", done: "Закрыта" };
export const LEAD_KINDS: Record<string, string> = { question: "Вопрос", size: "Размер", team: "Заказ на отделение" };

/** Подписи способов получения: те же, что в оформлении заказа (СДЭК, самовывоз, курьер по городу, доставка с менеджером). */
export const DELIVERY_LABELS: Record<string, string> = CHECKOUT_DELIVERY_LABELS;

export const ACTION_LABELS: Record<string, string> = {
  "auth.login": "Вход",
  "order.status": "Статус заказа",
  "order.note": "Комментарий к заказу",
  "lead.status": "Статус заявки",
  "product.create": "Товар создан",
  "product.update": "Товар изменён",
  "product.delete": "Товар удалён",
  "variant.create": "Вариант добавлен",
  "variant.update": "Вариант изменён",
  "variant.delete": "Вариант удалён",
  "media.upload": "Фото загружено",
  "media.delete": "Фото удалено",
  "media.update": "Фото изменено",
  "color.save": "Цвет сохранён",
  "color.delete": "Цвет удалён",
  "content.update": "Текст изменён",
  "content.reset": "Текст сброшен",
  "settings.update": "Настройки",
  "settings.notifyTest": "Проверка уведомлений",
  "admin.add": "Админ добавлен",
  "admin.remove": "Админ удалён",
  "export.csv": "Экспорт CSV",
  "catalog.import": "Импорт цен и остатков",
};

export const rub = (kop: number | null | undefined) =>
  kop === null || kop === undefined ? "нет" : `${new Intl.NumberFormat("ru-RU").format(kop / 100)} ₽`;

export const dt = (d: Date | string) =>
  new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow" }).format(new Date(d));

/** Цена в рублях из поля формы: «3 200», «3200,50» -> копейки. Пусто = null (цена уточняется). */
export function parseRub(v: FormDataEntryValue | null): number | null | "bad" {
  const s = String(v ?? "").replace(/[\s\u00a0₽]/g, "").replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || n > 10_000_000) return "bad";
  return Math.round(n * 100);
}

export const kopToRubInput = (kop: number | null | undefined) => (kop === null || kop === undefined ? "" : String(kop / 100));
