import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { CartLine } from "@/lib/checkout";
import { db, schema } from "../db";

/** Заказы покупателя: все заказы, оформленные на его email (без учёта регистра). */
const byEmail = (email: string) => sql`lower(${schema.order.customer}->>'email') = ${email.toLowerCase()}`;

export async function listOrders(email: string) {
  const orders = await db.select().from(schema.order).where(byEmail(email)).orderBy(desc(schema.order.createdAt)).limit(100);
  if (!orders.length) return [];
  const ids = orders.map((o) => o.id);
  const [items, events] = await Promise.all([
    db.select().from(schema.orderItem).where(inArray(schema.orderItem.orderId, ids)),
    db.select().from(schema.orderEvent).where(inArray(schema.orderEvent.orderId, ids)).orderBy(asc(schema.orderEvent.at), asc(schema.orderEvent.id)),
  ]);
  return orders.map((o) => ({ ...o, items: items.filter((i) => i.orderId === o.id), events: events.filter((e) => e.orderId === o.id) }));
}
export type AccountOrder = Awaited<ReturnType<typeof listOrders>>[number];

export async function getOrder(email: string, number: string) {
  if (!/^MF-\d{1,9}$/.test(number)) return null;
  const [o] = await db.select().from(schema.order).where(and(byEmail(email), eq(schema.order.number, number)));
  if (!o) return null;
  const [items, events] = await Promise.all([
    db.select().from(schema.orderItem).where(eq(schema.orderItem.orderId, o.id)),
    db.select().from(schema.orderEvent).where(eq(schema.orderEvent.orderId, o.id)).orderBy(asc(schema.orderEvent.at), asc(schema.orderEvent.id)),
  ]);
  return { ...o, items, events };
}

/** Строки корзины для повтора заказа: по варианту из заказа берём товар, цвет и размер. Снятые с продажи пропускаем. */
export async function repeatLines(email: string, number: string): Promise<{ lines: CartLine[]; skipped: number } | null> {
  const o = await getOrder(email, number);
  if (!o) return null;
  const variantIds = o.items.map((i) => i.variantId).filter((v): v is number => v !== null);
  const rows = variantIds.length
    ? await db.select({ id: schema.variant.id, slug: schema.product.slug, color: schema.variant.colorSlug, size: schema.variant.size, published: schema.product.published })
      .from(schema.variant).innerJoin(schema.product, eq(schema.product.id, schema.variant.productId)).where(inArray(schema.variant.id, variantIds))
    : [];
  const lines: CartLine[] = [];
  let skipped = 0;
  for (const i of o.items) {
    const v = rows.find((r) => r.id === i.variantId);
    if (!v || !v.published) { skipped++; continue; }
    lines.push({ slug: v.slug, color: v.color, size: v.size || null, qty: Math.min(20, i.qty) });
  }
  return { lines, skipped };
}

export async function updateProfile(customerId: number, p: { name: string; phone: string }) {
  await db.update(schema.customer).set({ name: p.name || null, phone: p.phone || null }).where(eq(schema.customer.id, customerId));
}

export const listAddresses = (customerId: number) =>
  db.select().from(schema.customerAddress).where(eq(schema.customerAddress.customerId, customerId)).orderBy(asc(schema.customerAddress.id));

export async function addAddress(customerId: number, a: { label: string; city: string; address: string }) {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.customerAddress).where(eq(schema.customerAddress.customerId, customerId));
  if (n >= 10) return false;
  await db.insert(schema.customerAddress).values({ customerId, label: a.label || null, city: a.city, address: a.address });
  return true;
}

export async function deleteAddress(customerId: number, id: number) {
  await db.delete(schema.customerAddress).where(and(eq(schema.customerAddress.id, id), eq(schema.customerAddress.customerId, customerId)));
}

/** Последние контакты из заказов: подсказка для пустого профиля. */
export async function lastOrderContacts(email: string) {
  const [o] = await db.select({ customer: schema.order.customer, city: schema.order.city, address: schema.order.address })
    .from(schema.order).where(byEmail(email)).orderBy(desc(schema.order.createdAt)).limit(1);
  return o ?? null;
}
