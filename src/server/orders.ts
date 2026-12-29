import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { itemTitle } from "@/catalog/naming";
import { sortSizes } from "@/catalog/variants";
import type { CartLine, CheckoutInput } from "@/lib/checkout";
import { checkoutSchema, DELIVERY_LABELS, fieldErrors } from "@/lib/checkout";
import { isTbd, LEGAL_VERSION, MANUAL_DELIVERY_DEFAULTS, type ManualDeliverySettings } from "@/content/seller";
import { db, schema } from "./db";
import { notify } from "./notify";
import { syncPayment } from "./payments/store";
import { deliveryOptions, deliveryProvider } from "./providers/delivery";
import { paymentProvider } from "./providers/payment";
import { getSeller } from "./seller";
import { getSettings } from "./settings";
import { OutOfStockError, reserveStock } from "./stock";

/** Вес единицы товара для расчёта доставки, если у варианта он не заполнен. */
const DEFAULT_WEIGHT_G = 400;

export interface QuotedLine extends CartLine {
  title: string;
  colorName: string;
  hex: string;
  priceKop: number | null;
  variantId: number | null;
  weightG: number;
  sizes: string[];
  trackStock: boolean;
  error: string | null;
}

/** Цены и наличие считаем только по БД; клиенту не доверяем. */
export async function quoteLines(lines: CartLine[]): Promise<QuotedLine[]> {
  if (!lines.length) return [];
  const slugs = [...new Set(lines.map((l) => l.slug))];
  const rows = await db
    .select({ p: schema.product, v: schema.variant, c: schema.color })
    .from(schema.variant)
    .innerJoin(schema.product, eq(schema.product.id, schema.variant.productId))
    .innerJoin(schema.color, eq(schema.color.slug, schema.variant.colorSlug))
    .where(inArray(schema.product.slug, slugs));
  return lines.map((l) => {
    const forProduct = rows.filter((r) => r.p.slug === l.slug);
    const inColor = forProduct.filter((r) => r.v.colorSlug === l.color);
    // размеры, на которые можно поменять в корзине: только те, что есть в этом цвете
    const sizes = sortSizes([...new Set(inColor.filter((r) => r.v.available && (!r.v.trackStock || r.v.stock > 0)).map((r) => r.v.size).filter(Boolean))]);
    const sized = inColor.some((r) => r.v.size);
    const hit = forProduct.find((r) => r.v.colorSlug === l.color && r.v.size === (l.size ?? ""));
    const base = { ...l, sizes, trackStock: hit?.v.trackStock ?? false, weightG: hit?.v.weightG ?? DEFAULT_WEIGHT_G, title: forProduct[0] ? itemTitle(forProduct[0].p, l.color) : "Товар", colorName: (hit ?? inColor[0])?.c.name ?? l.color, hex: (hit ?? inColor[0])?.c.hex ?? "#ccc" };
    if (!forProduct.length || !forProduct[0].p.published) return { ...base, priceKop: null, variantId: null, error: "Товар больше не продаётся" };
    if (!hit) return { ...base, priceKop: null, variantId: null, error: sized && !l.size ? "Выберите размер" : !inColor.length ? "Этого цвета больше нет, выберите другой" : sized ? `Размера ${l.size} в этом цвете нет` : "Нет такого варианта" };
    if (!hit.v.available || (hit.v.trackStock && hit.v.stock <= 0)) return { ...base, priceKop: null, variantId: hit.v.id, error: "Нет в наличии" };
    if (hit.v.priceKop === null || hit.p.pricePending) return { ...base, priceKop: null, variantId: hit.v.id, error: "Цена уточняется" };
    if (hit.v.trackStock && hit.v.stock < l.qty) return { ...base, priceKop: hit.v.priceKop, variantId: hit.v.id, error: `В наличии ${hit.v.stock} шт.` };
    return { ...base, priceKop: hit.v.priceKop, variantId: hit.v.id, error: null };
  });
}

export async function quoteCart(lines: CartLine[], city = "") {
  const quoted = await quoteLines(lines);
  const itemsTotalKop = quoted.reduce((s, l) => s + (l.error ? 0 : (l.priceKop ?? 0) * l.qty), 0);
  const weightG = quoted.reduce((s, l) => s + l.weightG * l.qty, 0);
  const delivery = await deliveryOptions({ city, itemsTotalKop, weightG }, await manualDeliverySettings());
  // корзине нужно знать, есть ли онлайн-оплата: от этого зависит пояснение под итогом
  return { lines: quoted, itemsTotalKop, delivery, online: paymentProvider().methods.length > 0 };
}

async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const [row] = await db.select().from(schema.setting).where(eq(schema.setting.key, key));
  return (row?.value as T) ?? fallback;
}

/**
 * Самовывоз и курьер по городу: значения по умолчанию из src/content/seller.ts, поверх них настройки из админки
 * («Настройки», блок «Самовывоз и курьер по городу»). Адрес самовывоза без настройки берётся из контактов продавца.
 */
export async function manualDeliverySettings(): Promise<ManualDeliverySettings> {
  const [st, seller] = await Promise.all([getSettings(), getSeller()]);
  const self = st["delivery.self"], city = st["delivery.city"];
  return {
    self: { ...MANUAL_DELIVERY_DEFAULTS.self, ...self, address: self.address || seller.pickupAddress },
    city: { ...MANUAL_DELIVERY_DEFAULTS.city, ...city, city: city.city || seller.city },
  };
}

/** Токен заявки из случайного номера попытки: одинаковая попытка даёт одинаковый токен (order.token уникален). */
export const orderToken = (requestId: string) => createHash("sha256").update(`medform-order:${requestId}`).digest("base64url");

export type CreateResult =
  | { ok: true; number: string; token: string; redirectUrl: string }
  | { ok: false; status: 422; errors: Record<string, string> };

export async function createOrder(raw: unknown): Promise<CreateResult> {
  const parsed = checkoutSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, status: 422, errors: fieldErrors(parsed.error) };
  const input = parsed.data;
  // honeypot: поле видят только боты; ответ без подробностей
  if (input.website) return { ok: false, status: 422, errors: { form: "Не удалось отправить заявку. Попробуйте позже." } };

  // повтор того же запроса (обрыв связи, двойное нажатие): отдаём уже созданную заявку, вторую не заводим
  const token = input.requestId ? orderToken(input.requestId) : randomBytes(24).toString("base64url");
  const repeat = async (): Promise<CreateResult | null> => {
    const o = input.requestId ? await getOrderByToken(token) : null;
    return o ? { ok: true, number: o.number, token, redirectUrl: `/order/${token}` } : null;
  };
  const already = await repeat();
  if (already) return already;

  const { lines, itemsTotalKop, delivery } = await quoteCart(input.items, input.city);
  const bad = lines.find((l) => l.error);
  if (bad) return { ok: false, status: 422, errors: { items: `${bad.title}: ${bad.error}` } };
  const method = delivery.find((d) => d.id === input.deliveryMethod);
  if (!method) return { ok: false, status: 422, errors: { deliveryMethod: "Выберите способ получения" } };

  let address = input.address;
  if (input.deliveryMethod === "self") {
    const self = (await manualDeliverySettings()).self;
    address = isTbd(self.address) ? "Самовывоз, адрес сообщит менеджер" : `Самовывоз: ${self.address}`;
  } else if (input.deliveryMethod === "pickup") {
    const points = await deliveryProvider().pickupPoints?.(input.city).catch(() => null);
    const point = points?.find((p) => p.code === input.pvzCode);
    if (points && !point) return { ok: false, status: 422, errors: { pvzCode: "Выберите пункт выдачи из списка" } };
    address = point ? `ПВЗ СДЭК ${point.code}: ${point.address}` : `ПВЗ СДЭК ${input.pvzCode}`;
  }

  const payment = paymentProvider();
  const payMethod = payment.methods.length ? (input.paymentMethod && payment.methods.includes(input.paymentMethod) ? input.paymentMethod : payment.methods[0]) : undefined;

  const offerVersion = await getSetting("offer.version", LEGAL_VERSION);
  const sendContacts = await getSetting("telegram.sendContacts", false);
  const now = new Date();
  const deliveryKop = method.priceKop;
  const totalKop = itemsTotalKop + (deliveryKop ?? 0);

  const created = await db.transaction(async (tx) => {
    await reserveStock(tx, lines);
    const [o] = await tx.insert(schema.order).values({
      number: `tmp-${token}`, token, customer: { name: input.name, phone: input.phone, email: input.email },
      city: input.city, address, deliveryMethod: input.deliveryMethod, comment: input.comment || null,
      itemsTotalKop, deliveryKop, totalKop, consentPdAt: now, consentMarketingAt: input.consentMarketing ? now : null,
      offerVersion, utm: input.utm ?? {}, look: input.look ?? null,
    }).returning({ id: schema.order.id });
    const number = `MF-${String(o.id).padStart(5, "0")}`;
    await tx.update(schema.order).set({ number }).where(eq(schema.order.id, o.id));
    await tx.insert(schema.orderItem).values(lines.map((l) => ({
      orderId: o.id, variantId: l.variantId, qty: l.qty, priceSnapshotKop: l.priceKop!, titleSnapshot: l.title,
      colorSnapshot: l.colorName, sizeSnapshot: l.size ?? "",
    })));
    await tx.insert(schema.orderEvent).values({ orderId: o.id, status: "new", actor: "customer" });
    // Заявка уже в БД; уведомления (Telegram, письма менеджеру и покупателю) уходят из очереди с повторами.
    await notify("order.created", {
      showContacts: sendContacts,
      order: {
        orderId: o.id, number, token, totalKop, itemsTotalKop, deliveryKop, delivery: method.label, name: input.name, city: input.city,
        address, comment: input.comment, phone: input.phone, email: input.email,
        items: lines.map((l) => ({ title: l.title, color: l.colorName, size: l.size, qty: l.qty, priceKop: l.priceKop })),
      },
    }, tx);
    return { id: o.id, number };
  }).catch(async (e) => {
    if (!(e instanceof OutOfStockError)) {
      // два одинаковых запроса одновременно: второй упёрся в уникальный token
      const twin = await repeat();
      if (twin) return { twin };
      throw e;
    }
    const [v] = await db.select({ stock: schema.variant.stock }).from(schema.variant).where(eq(schema.variant.id, e.variantId));
    const line = lines.find((l) => l.variantId === e.variantId);
    return { error: `${line?.title ?? "Товар"}: ${v && v.stock > 0 ? `в наличии ${v.stock} шт.` : "нет в наличии"}` };
  });
  if ("twin" in created && created.twin) return created.twin;
  if ("error" in created) return { ok: false, status: 422, errors: { items: created.error } };

  if (!payMethod) return { ok: true, number: created.number, token, redirectUrl: `/order/${token}` };
  const pay = await startPayment({
    id: created.id, number: created.number, token, totalKop, deliveryKop, deliveryLabel: method.label,
    customer: { name: input.name, email: input.email, phone: input.phone },
    items: lines.map((l) => ({ title: [l.title, l.colorName, l.size].filter(Boolean).join(", "), qty: l.qty, priceKop: l.priceKop! })),
    method: payMethod,
  });
  return { ok: true, number: created.number, token, redirectUrl: pay ?? `/order/${token}?payment=error` };
}

type StartInput = Parameters<ReturnType<typeof paymentProvider>["createPayment"]>[0] & { id: number };

/** Создаёт платёж и переводит заказ в awaiting_payment. Ошибка провайдера не теряет заказ: он остаётся заявкой. */
async function startPayment(o: StartInput): Promise<string | null> {
  try {
    const pay = await paymentProvider().createPayment(o);
    if (!pay) return null;
    await db.transaction(async (tx) => {
      const [cur] = await tx.select({ status: schema.order.status }).from(schema.order).where(eq(schema.order.id, o.id)).for("update");
      if (!cur || !["new", "awaiting_payment"].includes(cur.status)) return;
      await tx.update(schema.order)
        .set({ paymentId: pay.paymentId, paymentStatus: "pending", status: "awaiting_payment", channel: "paid", updatedAt: new Date() })
        .where(eq(schema.order.id, o.id));
      // повторная попытка оплаты не дублирует событие «ожидает оплаты» в истории
      if (cur.status !== "awaiting_payment") await tx.insert(schema.orderEvent).values({ orderId: o.id, status: "awaiting_payment", actor: "system" });
    });
    return pay.redirectUrl;
  } catch (e) {
    console.error("[payments] create failed", e);
    return null;
  }
}

/** Повторная попытка оплаты со страницы заказа. */
export async function retryPayment(token: string): Promise<string | null> {
  const o = await getOrderByToken(token);
  if (!o || !["new", "awaiting_payment"].includes(o.status) || o.channel !== "paid") return null;
  // прошлый платёж ещё жив: ведём на ту же страницу, а не заводим второй (иначе можно оплатить дважды)
  const last = o.paymentId ? await paymentProvider().getPayment?.(o.paymentId).catch(() => null) : null;
  if (last?.status === "succeeded") { await syncPayment(o); return `/order/${token}`; }
  if (last?.status === "pending" && last.confirmationUrl) return last.confirmationUrl;
  return startPayment({
    id: o.id, number: o.number, token: o.token, totalKop: o.totalKop, deliveryKop: o.deliveryKop,
    deliveryLabel: DELIVERY_LABELS[o.deliveryMethod as keyof typeof DELIVERY_LABELS] ?? o.deliveryMethod,
    customer: o.customer,
    items: o.items.map((i) => ({ title: [i.titleSnapshot, i.colorSnapshot, i.sizeSnapshot].filter(Boolean).join(", "), qty: i.qty, priceKop: i.priceSnapshotKop })),
  });
}

export async function getOrderByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [o] = await db.select().from(schema.order).where(eq(schema.order.token, token));
  if (!o) return null;
  const items = await db.select().from(schema.orderItem).where(eq(schema.orderItem.orderId, o.id));
  return { ...o, items };
}

export type { CheckoutInput };
