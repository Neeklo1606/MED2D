import { sql } from "drizzle-orm";
import { STATIC_CATALOG } from "@/catalog/data";
import { LEGAL_VERSION } from "@/content/seller";
import { db, schema } from "./index";

const { products: PRODUCTS, colors: COLORS } = STATIC_CATALOG;

/** Идемпотентные сиды: временный каталог из src/catalog/data.ts (см. docs/blockers.md). */
export async function seed() {
  await seedCatalog();
  await syncCatalogRevision();
  await seedSettings();
}

/**
 * Ревизии каталога: правки данных заказчика после первого сида. Каждая применяется один раз
 * (setting catalog.rev) и только к своим товарам. Не удаляет строки и не трогает цены:
 * варианты не из каталога скрываются (available=false), недостающие добавляются с ценой товара,
 * новые товары ревизии добавляются целиком (цена null = «уточняется»).
 *  2 (10.12.2026): размеры S-M и L-XL, цвета сабо и футболки, названия по таблице; все товары.
 *  3 (11.12.2026): цвета костюма по таблице (белый вместо тёмно-зелёного), новая термокружка.
 *  4 (11.12.2026): устаревшие варианты (старые размеры и цвета) удаляются, а не только скрываются,
 *     чтобы в админке остались только актуальные. В заказах позиции остаются (variant_id -> null).
 *  5 (25.12.2026): названия коллекции OSSA и «Сабо MEDFORM»; версия документов для новых заказов.
 */
export const CATALOG_REV = 5;
/** Названия до ревизии 5: переименовываются только они, свои правки из админки не трогаем. */
const OLD_TITLES: Record<string, string> = { anorak: "Медицинский верх", joggers: "Медицинские брюки", halat: "Халат медицинский", dokerka: "Докерка", sabo: "Сабо" };
const REV_PRODUCTS: Record<number, string[] | "all"> = {
  2: "all",
  3: ["anorak", "joggers", "cap", "dokerka", "mug"],
  4: "all",
};
/** Товары, которых не было до ревизии: добавляются, если их нет в БД. */
const REV_NEW: Record<number, string[]> = { 3: ["mug"] };

async function syncCatalogRevision() {
  const [rev] = await db.select().from(schema.setting).where(sql`${schema.setting.key} = 'catalog.rev'`);
  const from = Number(rev?.value ?? 1);
  if (from >= CATALOG_REV) return;
  const revs = Object.keys(REV_PRODUCTS).map(Number).filter((r) => r > from && r <= CATALOG_REV);
  if (from < 5) {
    for (const [slug, old] of Object.entries(OLD_TITLES)) {
      const title = PRODUCTS.find((p) => p.slug === slug)!.title;
      await db.update(schema.product).set({ title }).where(sql`${schema.product.slug} = ${slug} and ${schema.product.title} = ${old}`);
    }
    await db.update(schema.setting).set({ value: LEGAL_VERSION })
      .where(sql`${schema.setting.key} = 'offer.version' and ${schema.setting.value} = '"2026-12-15"'::jsonb`);
  }
  const touched = revs.some((r) => REV_PRODUCTS[r] === "all") ? null : new Set(revs.flatMap((r) => REV_PRODUCTS[r] as string[]));
  const added = new Set(revs.flatMap((r) => REV_NEW[r] ?? []));
  await db.insert(schema.color).values(Object.entries(COLORS).map(([slug, c]) => ({ slug, name: c.name, hex: c.hex })))
    .onConflictDoNothing();
  for (const [i, p] of PRODUCTS.entries()) {
    if (touched && !touched.has(p.slug)) continue;
    let [row] = await db.select({ id: schema.product.id }).from(schema.product).where(sql`${schema.product.slug} = ${p.slug}`);
    if (!row && added.has(p.slug)) {
      const [{ max }] = await db.select({ max: sql<number | null>`max(${schema.product.sort})` }).from(schema.product);
      [row] = await db.insert(schema.product).values({
        slug: p.slug, type: p.category, slot: p.slot, model: p.model, title: p.title, short: p.short,
        sort: max === null ? i : Number(max) + 1, pricePending: p.priceRub === null, sizeChartId: null,
      }).onConflictDoNothing().returning({ id: schema.product.id });
    }
    if (!row) continue;
    // названия и короткие описания по таблице заказчика (до 10.12 их никто не правил в админке)
    if (from < 2) await db.update(schema.product).set({ title: p.title, short: p.short }).where(sql`${schema.product.id} = ${row.id}`);
    const existing = await db.select().from(schema.variant).where(sql`${schema.variant.productId} = ${row.id}`);
    const sizes = p.sizes.length ? p.sizes : [""];
    const want = new Set(p.colors.flatMap((c) => sizes.map((sz) => `${c}|${sz}`)));
    const price = existing.find((v) => v.priceKop !== null)?.priceKop ?? (p.priceRub === null ? null : p.priceRub * 100);
    for (const v of existing) {
      const keep = want.has(`${v.colorSlug}|${v.size}`);
      if (!keep && from < 4) await db.delete(schema.variant).where(sql`${schema.variant.id} = ${v.id}`);
      else if (v.available !== keep) await db.update(schema.variant).set({ available: keep }).where(sql`${schema.variant.id} = ${v.id}`);
    }
    const have = new Set(existing.map((v) => `${v.colorSlug}|${v.size}`));
    const add = [...want].filter((k) => !have.has(k)).map((k) => {
      const [c, sz] = k.split("|");
      return { productId: row.id, colorSlug: c, size: sz, sku: `MF-${p.slug}-${c}${sz ? `-${sz}` : ""}`.toUpperCase(), priceKop: price };
    });
    if (add.length) await db.insert(schema.variant).values(add).onConflictDoNothing();
  }
  if (from < 2) await db.update(schema.sizeChart).set({
    table: [["Размер", "Грудь, см", "Бёдра, см"], ["XS", "84-88", "88-92"], ["S-M", "88-100", "92-104"], ["L-XL", "100-116", "104-120"]],
  });
  await db.insert(schema.setting).values({ key: "catalog.rev", value: CATALOG_REV })
    .onConflictDoUpdate({ target: schema.setting.key, set: { value: CATALOG_REV } });
}

/**
 * Каталог сидится один раз: дальше источник правды — админка (иначе рестарт затирал бы правки и
 * возвращал удалённые товары). Метка: setting catalog.seeded.
 */
async function seedCatalog() {
  const [seeded] = await db.select().from(schema.setting).where(sql`${schema.setting.key} = 'catalog.seeded'`);
  if (seeded) return;
  await db.insert(schema.color).values(Object.entries(COLORS).map(([slug, c]) => ({ slug, name: c.name, hex: c.hex })))
    .onConflictDoNothing();
  const [chart] = await db.select().from(schema.sizeChart).limit(1);
  const chartId = chart?.id ?? (await db.insert(schema.sizeChart).values({
    title: "Одежда унисекс",
    table: [["Размер", "Грудь, см", "Бёдра, см"], ["XS", "84-88", "88-92"], ["S-M", "88-100", "92-104"], ["L-XL", "100-116", "104-120"]],
    hint: "Значения предварительные, уточняются у фабрики.",
  }).returning())[0].id;

  for (const [i, p] of PRODUCTS.entries()) {
    const [row] = await db.insert(schema.product).values({
      slug: p.slug, type: p.category, slot: p.slot, model: p.model, title: p.title, short: p.short,
      sort: i, pricePending: p.priceRub === null, sizeChartId: p.sizes.length && p.slot !== "feet" ? chartId : null,
    }).onConflictDoNothing().returning();
    const productId = row?.id ?? (await db.select({ id: schema.product.id }).from(schema.product).where(sql`${schema.product.slug} = ${p.slug}`))[0].id;
    const sizes = p.sizes.length ? p.sizes : [""];
    const variants = p.colors.flatMap((c) => sizes.map((s) => ({
      productId, colorSlug: c, size: s, sku: `MF-${p.slug}-${c}${s ? `-${s}` : ""}`.toUpperCase(),
      priceKop: p.priceRub === null ? null : p.priceRub * 100,
    })));
    await db.insert(schema.variant).values(variants).onConflictDoNothing();
  }
  await db.insert(schema.setting).values({ key: "catalog.seeded", value: new Date().toISOString() }).onConflictDoNothing();
  await db.insert(schema.setting).values({ key: "catalog.rev", value: CATALOG_REV }).onConflictDoNothing();
}

async function seedSettings() {
  const defaults: Record<string, unknown> = {
    "offer.version": LEGAL_VERSION,
    "telegram.chatId": "",
    "telegram.sendContacts": false,
    "payments.enabled": false,
    "delivery.cdekEnabled": false,
    "seller.requisites": { pending: true },
  };
  await db.insert(schema.setting).values(Object.entries(defaults).map(([key, value]) => ({ key, value }))).onConflictDoNothing();
}
