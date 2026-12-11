import type { Metadata } from "next";
import Link from "next/link";
import { desc, sql } from "drizzle-orm";
import { requireAdmin } from "@/server/admin/auth";
import { dt, rub } from "@/server/admin/labels";
import { db, schema } from "@/server/db";
import { PRODUCT_PHOTOS } from "@/shop/ProductImage";
import { Card, PageHead, StatusBadge } from "../../_ui/ui";

export const metadata: Metadata = { title: "Сводка" };
export const dynamic = "force-dynamic";

/** Сводка по ТЗ: новые заказы и заявки, сумма за неделю, товары без цены, фото или модели примерочной. */
export default async function Dashboard() {
  await requireAdmin("orders");
  const o = schema.order;
  const [[stats], [leads], latest, products, [outbox]] = await Promise.all([
    db.select({
      fresh: sql<number>`count(*) filter (where ${o.status} in ('new', 'awaiting_payment'))::int`,
      week: sql<number>`count(*) filter (where ${o.createdAt} > now() - interval '7 days' and ${o.status} not in ('cancelled', 'refunded'))::int`,
      weekSum: sql<number>`coalesce(sum(${o.totalKop}) filter (where ${o.createdAt} > now() - interval '7 days' and ${o.status} not in ('cancelled', 'refunded')), 0)::int`,
      weekPaid: sql<number>`coalesce(sum(${o.totalKop}) filter (where ${o.createdAt} > now() - interval '7 days' and ${o.status} = 'paid'), 0)::int`,
    }).from(o),
    db.select({ fresh: sql<number>`count(*) filter (where ${schema.lead.status} = 'new')::int` }).from(schema.lead),
    db.select().from(o).orderBy(desc(o.createdAt)).limit(5),
    db.select({
      id: schema.product.id, slug: schema.product.slug, title: schema.product.title, published: schema.product.published, model: schema.product.model,
      pricePending: schema.product.pricePending,
      priced: sql<number>`(select count(*)::int from variant where product_id = product.id and price_kop is not null)`,
      photos: sql<number>`(select count(*)::int from media where product_id = product.id and kind = 'photo')`,
    }).from(schema.product),
    db.select({ failed: sql<number>`count(*) filter (where ${schema.notificationOutbox.status} = 'failed' and ${schema.notificationOutbox.lastError} not like 'skipped%')::int` }).from(schema.notificationOutbox),
  ]);
  const noPrice = products.filter((p) => p.pricePending || !p.priced);
  const noPhoto = products.filter((p) => !p.photos && !PRODUCT_PHOTOS[p.slug]);
  const noModel = products.filter((p) => !p.model);
  const tiles: [string, string, string][] = [
    ["Новые заказы", String(stats?.fresh ?? 0), "/admin/orders?status=new"],
    ["Новые заявки", String(leads?.fresh ?? 0), "/admin/leads"],
    ["Заказов за 7 дней", String(stats?.week ?? 0), "/admin/orders"],
    ["Сумма за 7 дней", rub(stats?.weekSum ?? 0), "/admin/orders"],
  ];
  const list = (title: string, rows: typeof products, empty: string, testId: string) => (
    <Card title={`${title} (${rows.length})`}>
      {rows.length === 0 ? <p className="text-sm text-muted">{empty}</p> : (
        <ul className="flex flex-wrap gap-2 text-sm" data-testid={testId}>
          {rows.map((p) => <li key={p.id}><Link href={`/admin/catalog/${p.id}`} className="inline-flex min-h-10 items-center rounded-full border border-line px-3 hover:border-ink">{p.title}{p.published ? "" : " (скрыт)"}</Link></li>)}
        </ul>
      )}
    </Card>
  );
  return (
    <>
      <PageHead title="Сводка" lead="Новые заказы и заявки, продажи за неделю и что заполнить в каталоге." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="dashboard">
        {tiles.map(([label, value, href]) => (
          <Link key={label} href={href} className="rounded-[var(--radius-card)] border border-line bg-card p-4 hover:border-ink">
            <span className="block text-[13px] text-muted">{label}</span>
            <span className="mt-1 block text-2xl font-semibold tabular-nums">{value}</span>
          </Link>
        ))}
      </div>
      {(stats?.weekPaid ?? 0) > 0 && <p className="mt-2 text-[13px] text-muted">Из них оплачено онлайн: {rub(stats.weekPaid)}</p>}
      {(outbox?.failed ?? 0) > 0 && <p className="mt-2 text-sm font-medium text-[#9b2c2c]" role="alert">Не отправлено уведомлений: {outbox.failed}. Проверьте Telegram и почту в настройках.</p>}
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="Последние заказы">
          {latest.length === 0 ? <p className="text-sm text-muted">Заказов пока нет</p> : (
            <ul className="divide-y divide-line text-sm">
              {latest.map((x) => (
                <li key={x.id}><Link href={`/admin/orders/${x.id}`} className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2 hover:underline">
                  <span><span className="font-medium">{x.number}</span> <span className="text-muted">· {dt(x.createdAt)} · {x.customer.name}</span></span>
                  <span className="flex items-center gap-2"><span className="tabular-nums">{rub(x.totalKop)}</span><StatusBadge status={x.status} /></span>
                </Link></li>
              ))}
            </ul>
          )}
        </Card>
        {list("Без цены", noPrice, "У всех товаров есть цена", "no-price")}
        {list("Без фото", noPhoto, "У всех товаров есть фото", "no-photo")}
        {list("Без модели примерочной", noModel, "У всех товаров есть модель", "no-model")}
      </div>
    </>
  );
}
