import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { CATEGORIES } from "@/catalog/data";
import { DETAILS } from "@/catalog/details";
import { specsText } from "@/catalog/variants";
import { PRODUCT_FACTS } from "@/content/product-facts";
import { isTbd } from "@/content/seller";
import { requireAdmin } from "@/server/admin/auth";
import { kopToRubInput } from "@/server/admin/labels";
import { db, schema } from "@/server/db";
import { sortSizes } from "@/server/live";
import { addVariants, deletePhoto, deleteProduct, deleteSpin, deleteVariant, savePhoto, saveProduct, saveVariant, uploadPhotos, uploadSpin } from "../../../_actions/catalog";
import productSpin from "../../../../../../public/products/spin.json";
import ActionForm from "../../../_ui/ActionForm";
import { btn, Card, Field, input, Notice, PageHead } from "../../../_ui/ui";

export const metadata: Metadata = { title: "Товар" };

const check = "size-5 accent-[var(--color-accent)]";

export default async function ProductAdmin({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  await requireAdmin("catalog");
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const [p] = await db.select().from(schema.product).where(eq(schema.product.id, id));
  if (!p) notFound();
  const [variants, media, colors] = await Promise.all([
    db.select().from(schema.variant).where(eq(schema.variant.productId, id)).orderBy(asc(schema.variant.id)),
    db.select().from(schema.media).where(eq(schema.media.productId, id)).orderBy(asc(schema.media.sort), asc(schema.media.id)),
    db.select().from(schema.color).orderBy(asc(schema.color.name)),
  ]);
  const photos = media.filter((m) => m.kind === "photo");
  const spins = media.filter((m) => m.kind === "spin");
  const builtIn = (productSpin as Record<string, Record<string, number>>)[p.slug] ?? {};
  const colorBy = Object.fromEntries(colors.map((c) => [c.slug, c]));
  const prices = [...new Set(variants.map((v) => v.priceKop))];
  const commonPrice = p.pricePending ? null : prices.length === 1 ? prices[0] : null;
  const usedColors = [...new Set(variants.map((v) => v.colorSlug))];
  const sizes = sortSizes([...new Set(variants.map((v) => v.size).filter(Boolean))]);
  const sp = await searchParams;
  // пустое поле на сайте заменяет текст из таблицы заказчика: показываем его, чтобы было видно, что сейчас читает покупатель
  const facts = PRODUCT_FACTS[p.slug];
  const now = (v?: string) => (v && !isTbd(v) ? v : "");
  const hint = (own: string, def?: string) => (!own && now(def) ? "Поле пустое: на сайте серый текст. Впишите свой, чтобы заменить" : undefined);
  const specs = Array.isArray(p.specs) && p.specs.length ? p.specs : DETAILS[p.slug]?.specs ?? [];

  return (
    <>
      <Link href="/admin/catalog" className="mb-3 inline-flex min-h-11 items-center text-sm text-muted hover:text-ink">Весь каталог</Link>
      <PageHead title={p.title} lead={<>/{p.slug} · {p.published ? "на сайте" : "скрыт"}</>}
        action={p.published ? <a className={btn.ghost} href={`/product/${p.slug}`} target="_blank" rel="noreferrer">Открыть на сайте</a> : undefined} />
      {sp.created && <div className="mb-4"><Notice tone="ok">Товар создан. Добавьте варианты и цену, затем включите показ на сайте.</Notice></div>}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card title="Карточка товара">
          <ActionForm action={saveProduct.bind(null, p.id)} testId="product-form">
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Название" className="md:col-span-2"><input name="title" required maxLength={120} defaultValue={p.title} className={input} /></Field>
              <Field label="Адрес (латиница)"><input name="slug" required pattern="[a-z0-9\-]+" maxLength={60} defaultValue={p.slug} className={input} /></Field>
              <Field label="Раздел">
                <select name="category" defaultValue={p.type} className={input}>{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
              </Field>
              <Field label="Цена для всех вариантов, ₽" hint={prices.length > 1 ? "У вариантов сейчас разные цены. Снимите галочку рядом, чтобы задать одну на всех" : "Пусто: на сайте «цена уточняется» и кнопка «Узнать цену»"}>
                <input name="price" inputMode="decimal" defaultValue={kopToRubInput(commonPrice)} placeholder={prices.length > 1 ? "разные" : ""} className={input} data-testid="price" />
              </Field>
              {prices.length > 1 && (
                <label className="flex items-center gap-2 self-end pb-3 text-sm"><input type="checkbox" name="applyPrice" value="no" defaultChecked className={check} /> не менять цены вариантов</label>
              )}
              <Field label="Порядок в каталоге"><input name="sort" type="number" min={0} max={9999} defaultValue={p.sort} className={input} /></Field>
              <Field label="Коротко (под названием)" className="md:col-span-2"><input name="short" maxLength={160} defaultValue={p.short} className={input} /></Field>
              <Field label="Описание" hint={hint(p.description, facts?.description)} className="md:col-span-2"><textarea name="description" rows={4} placeholder={now(facts?.description)} maxLength={4000} defaultValue={p.description} className={input} /></Field>
              <Field label="Состав" hint={hint(p.composition, facts?.composition) ?? (p.composition ? undefined : "Пусто: на сайте «уточняется»")} className="md:col-span-2"><input name="composition" maxLength={300} defaultValue={p.composition} className={input} placeholder={now(facts?.composition) || "Например: 65% полиэстер, 35% хлопок"} /></Field>
              <Field label="Уход" hint={hint(p.care, facts?.care)} className="md:col-span-2"><textarea name="care" rows={2} placeholder={now(facts?.care)} maxLength={600} defaultValue={p.care} className={input} /></Field>
              <Field label="Характеристики" hint="По одной в строке: «Рукав: короткий». Строка «Размеры» берётся из вариантов" className="md:col-span-2">
                <textarea name="specs" rows={Math.min(8, Math.max(4, specs.length + 1))} maxLength={4000} defaultValue={specsText(specs)} className={input} />
              </Field>
              <Field label="Страна производства"><input name="country" maxLength={80} defaultValue={p.country ?? ""} className={input} /></Field>
              <Field label="Производитель"><input name="manufacturerName" maxLength={200} defaultValue={p.manufacturerName ?? ""} className={input} /></Field>
              <Field label="Модель примерочной" hint="Служебное поле, менять не нужно"><input name="model" maxLength={60} defaultValue={p.model ?? ""} className={input} /></Field>
              <label className="flex min-h-11 items-center gap-2 self-end text-sm font-medium"><input type="checkbox" name="published" defaultChecked={p.published} className={check} /> Показывать на сайте</label>
            </div>
          </ActionForm>
        </Card>

        <div className="space-y-4">
          <Card title={`Фото (${photos.length})`}>
            {photos.length === 0 && (
              <p className="mb-3 text-sm text-muted">Сейчас на сайте стандартные студийные фото этого товара. Загруженные здесь фото встанут в галерее первыми.</p>
            )}
            {photos.length > 0 && (
              <ul className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3">
                {photos.map((m, n) => (
                  <li key={m.id} className="rounded-[var(--radius-sm)] border border-line bg-surface p-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={m.url} alt={m.alt} className="aspect-[3/4] w-full rounded-[6px] bg-bg object-cover" loading="lazy" />
                    <ActionForm action={savePhoto.bind(null, m.id)} submit="ОК" submitClass={`${btn.ghost} min-h-9 px-3 text-sm`} className="mt-2 space-y-1.5">
                      <input name="alt" defaultValue={m.alt} maxLength={200} placeholder="Подпись" aria-label="Подпись" className={`${input} min-h-9 text-sm`} />
                      <select name="color" defaultValue={m.colorSlug ?? ""} aria-label="Цвет фото" className={`${input} min-h-9 text-sm`}>
                        <option value="">Все цвета</option>
                        {usedColors.map((c) => <option key={c} value={c}>{colorBy[c]?.name ?? c}</option>)}
                      </select>
                      <select name="move" defaultValue="" aria-label="Порядок" className={`${input} min-h-9 text-sm`}>
                        <option value="">Порядок: {n + 1}</option>
                        {n > 0 && <option value="up">Раньше</option>}
                        {n < photos.length - 1 && <option value="down">Позже</option>}
                      </select>
                    </ActionForm>
                    <ActionForm action={deletePhoto.bind(null, m.id)} submit="Удалить" confirm="Удалить фото?" submitClass={`${btn.danger} mt-1 min-h-9 w-full px-3 text-sm`} />
                  </li>
                ))}
              </ul>
            )}
            <ActionForm action={uploadPhotos.bind(null, p.id)} submit="Загрузить" testId="upload-form">
              <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_200px]">
                <Field label="Файлы JPEG, PNG, WebP, до 12 МБ" hint="Сжимаем в WebP до 1600 px">
                  <input type="file" name="files" accept="image/jpeg,image/png,image/webp,image/avif" multiple required className="block w-full text-sm file:mr-3 file:min-h-10 file:rounded-full file:border-0 file:bg-ink file:px-4 file:text-white" />
                </Field>
                <Field label="Для цвета">
                  <select name="color" className={input} defaultValue="">
                    <option value="">Все цвета</option>
                    {usedColors.map((c) => <option key={c} value={c}>{colorBy[c]?.name ?? c}</option>)}
                  </select>
                </Field>
              </div>
            </ActionForm>
          </Card>

          <Card title="Обзор 360">
            <p className="mb-3 text-sm text-muted">
              Кадры вещи по кругу (8–72 фото, порядок по имени файла: 01, 02…). Каждый цвет отдельно. Загруженный набор
              встаёт в галерею последним слайдом вместо готового.
            </p>
            <ul className="mb-3 space-y-1.5 text-sm" data-testid="spin-list">
              {usedColors.map((c) => {
                const n = spins.filter((m) => m.colorSlug === c).length;
                return (
                  <li key={c} className="flex min-h-9 items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-line px-3">
                    <span><span className="mr-2 inline-block size-3 rounded-full border border-line align-middle" style={{ background: colorBy[c]?.hex }} />{colorBy[c]?.name ?? c}</span>
                    <span className="text-muted">{n ? `загружен, ${n} кадров` : builtIn[c] ? `готовый, ${builtIn[c]} кадров` : "нет"}</span>
                    {n > 0 && <ActionForm action={deleteSpin.bind(null, p.id, c)} submit="Удалить" confirm="Удалить загруженный обзор 360 этого цвета?" submitClass={`${btn.danger} min-h-8 px-3 text-xs`} />}
                  </li>
                );
              })}
            </ul>
            <ActionForm action={uploadSpin.bind(null, p.id)} submit="Загрузить 360" testId="spin-form">
              <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_200px]">
                <Field label="Кадры JPEG, PNG, WebP" hint="Сжимаем в WebP 800×800 на белом">
                  <input type="file" name="files" accept="image/jpeg,image/png,image/webp,image/avif" multiple required className="block w-full text-sm file:mr-3 file:min-h-10 file:rounded-full file:border-0 file:bg-ink file:px-4 file:text-white" />
                </Field>
                <Field label="Цвет">
                  <select name="color" className={input} required defaultValue={usedColors[0] ?? ""}>
                    {usedColors.map((c) => <option key={c} value={c}>{colorBy[c]?.name ?? c}</option>)}
                  </select>
                </Field>
              </div>
            </ActionForm>
          </Card>

          <Card title="Добавить варианты">
            <ActionForm action={addVariants.bind(null, p.id)} submit="Добавить" testId="add-variants">
              <fieldset>
                <legend className="mb-1 text-[13px] text-muted">Цвета</legend>
                <div className="flex flex-wrap gap-1.5">
                  {colors.map((c) => (
                    <label key={c.slug} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1.5 pr-3 text-sm has-[:checked]:border-ink">
                      <input type="checkbox" name="color" value={c.slug} className="sr-only" />
                      <span className="size-6 rounded-full border border-line" style={{ background: c.hex }} />{c.name}
                    </label>
                  ))}
                </div>
              </fieldset>
              <Field label="Размеры через запятую (пусто: без размера)" className="mt-3">
                <input name="sizes" className={input} defaultValue={sizes.join(", ")} placeholder="XS, S, M, L, XL" />
              </Field>
            </ActionForm>
          </Card>
        </div>
      </div>

      <Card title={`Варианты (${variants.length})`} className="mt-4">
        {variants.length === 0 ? <p className="text-sm text-muted">Вариантов нет: товар не показывается на сайте.</p> : (
          <div className="space-y-2" data-testid="variants">
            {usedColors.map((c) => {
              const list = variants.filter((v) => v.colorSlug === c);
              return (
                <details key={c} open={variants.length <= 12} className="rounded-[var(--radius-sm)] border border-line bg-surface px-3">
                  <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
                    <span className="size-5 shrink-0 rounded-full border border-line" style={{ background: colorBy[c]?.hex }} />
                    {colorBy[c]?.name ?? c}
                    <span className="font-normal text-muted">· вариантов {list.length}, в наличии {list.filter((v) => v.available).length}{list[0]?.priceKop != null ? ` · от ${Math.min(...list.map((v) => v.priceKop ?? Infinity)) / 100} ₽` : ""}</span>
                  </summary>
                  <ul className="divide-y divide-line border-t border-line">
                    {variants.filter((v) => v.colorSlug === c).map((v) => (
              <li key={v.id} className="flex flex-wrap items-end gap-2 pb-7 pt-2.5" data-variant={v.sku}>
                <p className="flex min-h-11 w-full items-center gap-2 text-sm font-medium md:w-44">
                  <span className="size-5 shrink-0 rounded-full border border-line" style={{ background: colorBy[v.colorSlug]?.hex }} />
                  {colorBy[v.colorSlug]?.name ?? v.colorSlug}{v.size ? `, ${v.size}` : ""}
                </p>
                <ActionForm action={saveVariant.bind(null, v.id)} inline submit="Сохранить" submitClass={`${btn.ghost} min-h-10 px-4 text-sm`} className="flex flex-1 flex-wrap items-end gap-2">
                  <Field label="Артикул" className="w-full sm:w-52"><input name="sku" defaultValue={v.sku} maxLength={60} className={`${input} min-h-10 text-sm`} /></Field>
                  <Field label="Цена, ₽" className="w-24"><input name="price" inputMode="decimal" defaultValue={kopToRubInput(v.priceKop)} className={`${input} min-h-10 text-sm`} /></Field>
                  <Field label="Остаток" className="w-20"><input name="stock" type="number" min={0} defaultValue={v.stock} className={`${input} min-h-10 text-sm`} /></Field>
                  <label className="flex min-h-10 items-center gap-1.5 text-sm"><input type="checkbox" name="available" defaultChecked={v.available} className={check} /> в наличии</label>
                  <label className="flex min-h-10 items-center gap-1.5 text-sm" title="Не продавать больше остатка"><input type="checkbox" name="trackStock" defaultChecked={v.trackStock} className={check} /> учёт остатка</label>
                </ActionForm>
                <ActionForm action={deleteVariant.bind(null, v.id)} inline submit="Удалить" confirm={`Удалить вариант ${v.sku}?`} submitClass={`${btn.danger} min-h-10 px-4 text-sm`} />
              </li>
            ))}
                  </ul>
                </details>
              );
            })}
          </div>
        )}
      </Card>

      <Card title="Удаление" className="mt-4">
        <p className="mb-2 text-sm text-muted">Чтобы убрать товар с сайта на время, снимите «Показывать на сайте». Удаление стирает варианты и фото; в старых заказах товар останется.</p>
        <ActionForm action={deleteProduct.bind(null, p.id)} submit="Удалить товар" confirm={`Удалить «${p.title}» навсегда?`} submitClass={btn.danger} />
      </Card>
    </>
  );
}
