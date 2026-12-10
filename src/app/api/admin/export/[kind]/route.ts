import { asc, desc, eq, inArray } from "drizzle-orm";
import { adminForApi } from "@/server/admin/auth";
import { audit } from "@/server/admin/audit";
import { toCsv } from "@/server/admin/csv";
import { DELIVERY_LABELS, STATUS_LABELS, type OrderStatus } from "@/server/admin/labels";
import { orderWhere } from "@/server/admin/queries";
import { db, schema } from "@/server/db";

export const dynamic = "force-dynamic";

const rubCell = (kop: number | null) => (kop === null ? "" : (kop / 100).toFixed(2).replace(".", ","));
const msk = (d: Date) => new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Moscow" }).format(d);

/** Экспорт CSV (аудит C7): заказы с фильтрами списка или каталог по вариантам. */
export async function GET(req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const kind = (await params).kind;
  const admin = await adminForApi(kind === "catalog" ? "catalog" : "orders");
  if (!admin) return Response.json({ error: "Нет доступа" }, { status: 403 });
  const sp = new URL(req.url).searchParams;
  let csv: string;
  if (kind === "orders") {
    const f = { status: sp.get("status") ?? undefined, from: sp.get("from") ?? undefined, to: sp.get("to") ?? undefined, q: sp.get("q") ?? undefined };
    const orders = await db.select().from(schema.order).where(orderWhere(f)).orderBy(desc(schema.order.createdAt)).limit(10_000);
    const items = orders.length ? await db.select().from(schema.orderItem).where(inArray(schema.orderItem.orderId, orders.map((o) => o.id))) : [];
    csv = toCsv([
      ["Номер", "Дата", "Статус", "Имя", "Телефон", "Email", "Город", "Адрес", "Доставка", "Товары", "Сумма товаров", "Доставка, ₽", "Итого", "Комментарий", "Заметка менеджера"],
      ...orders.map((o) => [
        o.number, msk(o.createdAt), STATUS_LABELS[o.status as OrderStatus] ?? o.status, o.customer.name, o.customer.phone, o.customer.email, o.city, o.address,
        DELIVERY_LABELS[o.deliveryMethod] ?? o.deliveryMethod,
        items.filter((i) => i.orderId === o.id).map((i) => `${i.titleSnapshot} (${i.colorSnapshot}${i.sizeSnapshot ? `, ${i.sizeSnapshot}` : ""}) x${i.qty}`).join("; "),
        rubCell(o.itemsTotalKop), rubCell(o.deliveryKop), rubCell(o.totalKop), o.comment, o.managerNote,
      ]),
    ]);
  } else if (kind === "catalog") {
    const rows = await db.select({ p: schema.product, v: schema.variant, c: schema.color }).from(schema.variant)
      .innerJoin(schema.product, eq(schema.product.id, schema.variant.productId))
      .leftJoin(schema.color, eq(schema.color.slug, schema.variant.colorSlug))
      .orderBy(asc(schema.product.sort), asc(schema.product.id), asc(schema.variant.id));
    csv = toCsv([
      ["Артикул", "Товар", "Адрес", "Раздел", "Цвет", "Размер", "Цена, ₽", "Остаток", "В наличии", "Учёт остатка", "На сайте", "Состав", "Страна"],
      ...rows.map(({ p, v, c }) => [
        v.sku, p.title, p.slug, p.type, c?.name ?? v.colorSlug, v.size, rubCell(v.priceKop), v.stock, v.available ? "да" : "нет", v.trackStock ? "да" : "нет",
        p.published ? "да" : "нет", p.composition, p.country,
      ]),
    ]);
  } else {
    return Response.json({ error: "Неизвестный экспорт" }, { status: 404 });
  }
  await audit(admin.email, "export.csv", kind, Object.fromEntries(sp));
  const date = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="medform-${kind}-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
