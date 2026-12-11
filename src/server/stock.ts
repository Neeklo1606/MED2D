import "server-only";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { db, schema } from "./db";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Нехватка остатка при оформлении: заказ откатывается, покупатель видит, сколько осталось. */
export class OutOfStockError extends Error {
  constructor(public variantId: number) { super(`out of stock: variant ${variantId}`); }
}

/**
 * Списывает остаток у вариантов с учётом остатка (track_stock). Условный UPDATE: при одновременных заказах
 * последний экземпляр уйдёт только одному покупателю. Варианты без учёта остатка не трогаем.
 */
export async function reserveStock(tx: Tx, lines: { variantId: number | null; qty: number; trackStock?: boolean }[]) {
  for (const l of lines) {
    if (!l.variantId || !l.trackStock) continue;
    const rows = await tx.update(schema.variant)
      .set({ stock: sql`${schema.variant.stock} - ${l.qty}` })
      .where(and(eq(schema.variant.id, l.variantId), eq(schema.variant.trackStock, true), gte(schema.variant.stock, l.qty)))
      .returning({ id: schema.variant.id });
    if (!rows.length) throw new OutOfStockError(l.variantId);
  }
}

/**
 * Остаток при отмене заказа возвращается, при возврате заказа из отмены в работу снова списывается
 * (без проверки нехватки: менеджер решает сам). Вызывать в той же транзакции, что и смену статуса.
 */
export async function restockOnStatusChange(tx: Tx, orderId: number, from: string, to: string) {
  const dir = to === "cancelled" && from !== "cancelled" ? 1 : from === "cancelled" && to !== "cancelled" ? -1 : 0;
  if (!dir) return;
  const items = await tx.select({ variantId: schema.orderItem.variantId, qty: schema.orderItem.qty }).from(schema.orderItem).where(eq(schema.orderItem.orderId, orderId));
  const ids = items.map((i) => i.variantId).filter((v): v is number => v !== null);
  if (!ids.length) return;
  const tracked = new Set((await tx.select({ id: schema.variant.id }).from(schema.variant).where(and(inArray(schema.variant.id, ids), eq(schema.variant.trackStock, true)))).map((r) => r.id));
  for (const i of items) {
    if (i.variantId === null || !tracked.has(i.variantId)) continue;
    await tx.update(schema.variant).set({ stock: sql`greatest(0, ${schema.variant.stock} + ${dir * i.qty})` }).where(eq(schema.variant.id, i.variantId));
  }
}
