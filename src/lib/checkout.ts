import { z } from "zod";

/** Общие схемы клиента и сервера. */
export const cartLineSchema = z.object({
  slug: z.string().min(1).max(64),
  color: z.string().min(1).max(32),
  size: z.string().max(8).nullable(),
  qty: z.number({ message: "Количество: число" }).int("Количество: целое число").min(1, "Количество: от 1").max(20, "Не больше 20 шт. одной позиции"),
});
export type CartLine = z.infer<typeof cartLineSchema>;

/**
 * Способы получения:
 * pickup / courier: СДЭК до пункта выдачи / до двери (только с ключами СДЭК);
 * self: самовывоз; city: курьер по городу продавца (цены из настроек);
 * manual: доставка по России, стоимость сообщает менеджер (когда СДЭК не подключён или не ответил).
 */
export const DELIVERY_METHODS = ["pickup", "courier", "self", "city", "manual"] as const;
export type DeliveryMethod = (typeof DELIVERY_METHODS)[number];

export const DELIVERY_LABELS: Record<DeliveryMethod, string> = {
  pickup: "Пункт выдачи СДЭК",
  courier: "Курьер СДЭК до двери",
  self: "Самовывоз",
  city: "Доставка курьером по городу",
  manual: "Доставка по России и СНГ",
};

/** Способы, где адрес не нужен (покупатель забирает сам). */
export const NO_ADDRESS: readonly DeliveryMethod[] = ["self"];

export const PAYMENT_METHODS = ["card", "sbp"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_LABELS: Record<PaymentMethod, string> = { card: "Банковская карта", sbp: "СБП" };

const phone = z
  .string()
  .trim()
  .transform((v) => v.replace(/[^\d+]/g, ""))
  .refine((v) => /^\+?\d{10,15}$/.test(v), "Введите телефон, например +7 900 000-00-00");

export const checkoutSchema = z.object({
  name: z.string().trim().min(2, "Введите имя").max(80, "Слишком длинное имя"),
  phone,
  email: z.string().trim().max(120).email("Проверьте email, например name@mail.ru"),
  city: z.string().trim().min(2, "Укажите город").max(80),
  deliveryMethod: z.enum(DELIVERY_METHODS, { message: "Выберите способ получения" }),
  address: z.string().trim().max(240).optional().default(""),
  /** код ПВЗ СДЭК для способа pickup */
  pvzCode: z.string().trim().max(32).optional().default(""),
  paymentMethod: z.enum(PAYMENT_METHODS, { message: "Выберите способ оплаты" }).optional(),
  comment: z.string().trim().max(1000).optional().default(""),
  consentPd: z.literal(true, { message: "Нужно согласие на обработку персональных данных" }),
  consentMarketing: z.boolean().optional().default(false),
  /** honeypot: люди это поле не видят */
  website: z.string().max(200).optional().default(""),
  /** случайный номер попытки: повтор с тем же номером не создаёт вторую заявку */
  requestId: z.string().regex(/^[A-Za-z0-9-]{20,64}$/).optional(),
  items: z.array(cartLineSchema).min(1, "Корзина пуста").max(50, "Слишком много позиций в корзине"),
  look: z.string().max(500).optional(),
  utm: z.record(z.string(), z.string().max(200)).optional(),
})
  /* when: проверка адреса идёт и тогда, когда другие поля ещё с ошибками,
     иначе ошибка адреса появлялась бы только со второй попытки */
  .refine((v) => {
    const method = v.deliveryMethod as DeliveryMethod | undefined;
    if (!method || NO_ADDRESS.includes(method) || method === "pickup") return true;
    return String(v.address ?? "").trim().length >= 5;
  }, { path: ["address"], message: "Укажите адрес или пункт выдачи", when: () => true })
  .refine((v) => v.deliveryMethod !== "pickup" || !!String(v.pvzCode ?? "").trim(),
    { path: ["pvzCode"], message: "Выберите пункт выдачи", when: () => true });
export type CheckoutInput = z.input<typeof checkoutSchema>;

export const fieldErrors = (e: z.ZodError) => {
  const out: Record<string, string> = {};
  for (const i of e.issues) {
    const k = String(i.path[0] ?? "form");
    out[k] ??= i.message;
  }
  return out;
};

export { rub } from "./money";
