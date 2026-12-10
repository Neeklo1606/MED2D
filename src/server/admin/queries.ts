import "server-only";
import { and, desc, eq, gte, lt, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "../db";
import { ALL_STATUSES, type OrderStatus } from "./labels";

export interface OrderFilters {
  status?: string;
  from?: string;
  to?: string;
  q?: string;
}

/** Дата фильтра (YYYY-MM-DD) как начало суток по Москве. */
const mskDay = (d: string, plusDays = 0) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const t = new Date(`${d}T00:00:00+03:00`);
  if (Number.isNaN(t.getTime())) return null;
  return new Date(t.getTime() + plusDays * 86_400_000);
};

export function orderWhere(f: OrderFilters): SQL | undefined {
  const o = schema.order;
  const conds: SQL[] = [];
  if (f.status && ALL_STATUSES.includes(f.status as OrderStatus)) conds.push(eq(o.status, f.status as OrderStatus));
  const from = f.from ? mskDay(f.from) : null;
  const to = f.to ? mskDay(f.to, 1) : null;
  if (from) conds.push(gte(o.createdAt, from));
  if (to) conds.push(lt(o.createdAt, to));
  const q = f.q?.trim().slice(0, 80);
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    const digits = q.replace(/\D/g, "");
    const parts: SQL[] = [
      sql`${o.number} ilike ${like}`,
      sql`${o.customer}->>'name' ilike ${like}`,
      sql`${o.customer}->>'email' ilike ${like}`,
    ];
    if (digits.length >= 3) parts.push(sql`regexp_replace(${o.customer}->>'phone', '\\D', '', 'g') like ${`%${digits}%`}`);
    conds.push(or(...parts)!);
  }
  return conds.length ? and(...conds) : undefined;
}

export async function listOrders(f: OrderFilters, page = 1, perPage = 30) {
  const o = schema.order;
  const rows = await db.select({
    id: o.id, number: o.number, status: o.status, customer: o.customer, city: o.city, totalKop: o.totalKop, createdAt: o.createdAt,
    items: sql<number>`(select coalesce(sum(qty), 0)::int from order_item where order_item.order_id = "order".id)`,
  }).from(o).where(orderWhere(f)).orderBy(desc(o.createdAt), desc(o.id)).limit(perPage + 1).offset((page - 1) * perPage);
  return { rows: rows.slice(0, perPage), hasNext: rows.length > perPage };
}

export async function statusCounts() {
  const rows = await db.select({ status: schema.order.status, n: sql<number>`count(*)::int` }).from(schema.order).groupBy(schema.order.status);
  return Object.fromEntries(rows.map((r) => [r.status, r.n])) as Partial<Record<OrderStatus, number>>;
}
