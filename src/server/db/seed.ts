import { sql } from "drizzle-orm";
import { STATIC_CATALOG } from "@/catalog/data";
import { LEGAL_VERSION } from "@/content/seller";
import { db, schema } from "./index";

const { products: PRODUCTS, colors: COLORS } = STATIC_CATALOG;

/** Идемпотентные сиды: временный каталог из src/catalog/data.ts (см. docs/blockers.md). */
export async function seed() {
  await seedCatalog();
  await seedSettings();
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
