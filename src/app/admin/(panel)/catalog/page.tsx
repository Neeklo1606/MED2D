import type { Metadata } from "next";
import Link from "next/link";
import { asc, sql } from "drizzle-orm";
import { CATEGORIES } from "@/catalog/data";
import { requireAdmin } from "@/server/admin/auth";
import { rub } from "@/server/admin/labels";
import { db, schema } from "@/server/db";
import { createProduct, importCatalogCsv } from "../../_actions/catalog";
import ActionForm from "../../_ui/ActionForm";
import { btn, Card, Empty, Field, input, Notice, PageHead } from "../../_ui/ui";

export const metadata: Metadata = { title: "Каталог" };

export default async function CatalogAdmin({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  await requireAdmin("catalog");
  const sp = await searchParams;
  const p = schema.product;
  const rows = await db.select({
    id: p.id, slug: p.slug, title: p.title, type: p.type, published: p.published, pricePending: p.pricePending,
    minPrice: sql<number | null>`(select min(price_kop) from variant where product_id = product.id)`,
    maxPrice: sql<number | null>`(select max(price_kop) from variant where product_id = product.id)`,
    variants: sql<number>`(select count(*)::int from variant where product_id = product.id)`,
    available: sql<number>`(select count(*)::int from variant where product_id = product.id and available and (not track_stock or stock > 0))`,
    photos: sql<number>`(select count(*)::int from media where product_id = product.id and kind = 'photo')`,
  }).from(p).orderBy(asc(p.sort), asc(p.id));
  const cat = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label]));

  return (
    <>
      <PageHead title="Каталог" lead="Товары, варианты (цвет и размер), цены, наличие и фото. Изменения видны на сайте в течение минуты."
        action={<div className="flex flex-wrap gap-2"><Link className={btn.ghost} href="/admin/catalog/colors">Цвета</Link><a className={btn.ghost} href={"/api/admin/export/catalog"} download>Скачать CSV</a></div>} />
      {sp.deleted && <div className="mb-4"><Notice tone="ok">Товар удалён.</Notice></div>}
      {rows.length === 0 ? <Empty>Товаров в базе нет: сайт показывает каталог по умолчанию.</Empty> : (
        <ul className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-card" data-testid="products">
          {rows.map((r) => (
            <li key={r.id} className="border-b border-line last:border-b-0">
              <Link href={`/admin/catalog/${r.id}`} data-product={r.slug}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 px-4 py-3 hover:bg-bg md:grid-cols-[minmax(0,1fr)_110px_150px_190px_100px]">
                <span className="min-w-0 truncate font-medium">{r.title} <span className="font-normal text-muted">/{r.slug}</span></span>
                <span className="justify-self-end md:order-last">
                  <span className={`rounded-full px-2.5 py-1 text-[12px] font-semibold ${r.published ? "bg-[#e3f4ea] text-[#1d6b3d]" : "bg-bg text-muted"}`}>{r.published ? "на сайте" : "скрыт"}</span>
                </span>
                <span className="text-[13px] text-muted">{cat[r.type] ?? r.type}</span>
                <span className="text-sm font-semibold tabular-nums">{r.pricePending || r.minPrice === null ? <span className="font-normal text-muted">цена уточняется</span> : r.minPrice === r.maxPrice ? rub(r.minPrice) : `${rub(r.minPrice)} … ${rub(r.maxPrice)}`}</span>
                <span className="text-[13px] text-muted">{r.variants === 0 ? "нет вариантов" : r.available === 0 ? <span className="font-semibold text-[#9b2c2c]">нет в наличии</span> : `в наличии ${r.available} из ${r.variants}`}{r.photos ? ` · своих фото ${r.photos}` : ""}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Card title="Импорт цен и остатков" className="mt-6 max-w-[720px]">
        <p className="mb-3 text-[13px] text-muted">Скачайте CSV, поправьте в Excel колонки «Цена, ₽», «Остаток», «В наличии», «Учёт остатка» и загрузите обратно. Строки ищутся по артикулу; пустая цена значит «цена уточняется». При ошибке в файле ничего не меняется.</p>
        <ActionForm action={importCatalogCsv} submit="Загрузить" testId="import-csv">
          <Field label="Файл CSV"><input type="file" name="file" accept=".csv,text/csv" required className="block w-full text-sm file:mr-3 file:min-h-10 file:rounded-full file:border-0 file:bg-ink file:px-4 file:text-white" /></Field>
        </ActionForm>
      </Card>

      <Card title="Новый товар" className="mt-6 max-w-[720px]">
        <ActionForm action={createProduct} submit="Создать" testId="create-product">
          <div className="grid gap-3 md:grid-cols-3">
            <Field label="Название"><input name="title" required maxLength={120} className={input} /></Field>
            <Field label="Адрес (латиница)" hint="Можно не заполнять: составим из названия"><input name="slug" pattern="[a-z0-9\-]+" maxLength={60} className={input} /></Field>
            <Field label="Раздел">
              <select name="category" className={input} defaultValue="top">{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
            </Field>
          </div>
          <p className="mt-2 text-[13px] text-muted">Товар создаётся скрытым. Добавьте варианты, цену и фото, затем включите «Показывать на сайте».</p>
        </ActionForm>
      </Card>
    </>
  );
}
