import "server-only";
import { createHash } from "node:crypto";
import { asc } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { applyCatalog, STATIC_CATALOG, type CatalogSnapshot, type Product } from "@/catalog/data";
import { sortSizes } from "@/catalog/variants";
import { setContentOverrides } from "@/content/registry";
import { db, hasDb, schema } from "./db";

/**
 * «Живые» данные витрины: правки текстов и каталога из админки.
 * Читаем БД при старте, раз в 20 с и сразу после записи в админке; страницы пересобираются
 * через revalidatePath (сразу) и revalidate = 60 в корневом layout (страховка), см. аудит C3.
 */

export { sortSizes };

type Row = {
  p: typeof schema.product.$inferSelect;
  variants: (typeof schema.variant.$inferSelect)[];
  photos: (typeof schema.media.$inferSelect)[];
};

/** Наборы 360 из админки: цвет -> адреса кадров по порядку (sort). */
function spinSets(media: Row["photos"]): Record<string, string[]> | undefined {
  const out: Record<string, string[]> = {};
  for (const m of [...media].filter((x) => x.kind === "spin" && x.colorSlug).sort((a, b) => a.sort - b.sort)) (out[m.colorSlug!] ??= []).push(m.url);
  return Object.keys(out).length ? out : undefined;
}

/** Товар из БД в форму витрины. Без вариантов товар не показываем. */
export function toProduct({ p, variants, photos }: Row): Product | null {
  if (!p.published || !variants.length) return null;
  // в продаже: отмечен «в наличии» и, если включён учёт остатка, остаток больше нуля
  const sellable = variants.filter((v) => v.available && (!v.trackStock || v.stock > 0));
  const use = sellable.length ? sellable : variants;
  const colors = [...new Set(use.map((v) => v.colorSlug))];
  const sizes = sortSizes([...new Set(use.map((v) => v.size).filter(Boolean))]);
  const prices = use.map((v) => v.priceKop).filter((x): x is number => x !== null);
  const priceRub = p.pricePending || !prices.length || !sellable.length ? null : Math.min(...prices) / 100;
  const category = (["top", "bottom", "coat", "head", "feet", "accessory"] as const).find((c) => c === p.type) ?? p.slot;
  return {
    slug: p.slug, model: p.model, slot: p.slot, category, title: p.title, short: p.short, priceRub, colors, sizes,
    description: p.description, composition: p.composition, care: p.care, country: p.country ?? "",
    manufacturer: p.manufacturerName ?? "",
    photos: photos.filter((m) => m.kind === "photo").map((m) => ({ url: m.url, alt: m.alt, color: m.colorSlug })),
    spin: spinSets(photos),
    variants: variants.map((v) => ({
      color: v.colorSlug, size: v.size, priceRub: p.pricePending || v.priceKop === null ? null : v.priceKop / 100,
      available: sellable.includes(v), ...(v.trackStock ? { max: Math.min(20, Math.max(0, v.stock)) } : {}),
    })),
    soldOut: !sellable.length,
    specs: Array.isArray(p.specs) && p.specs.length ? p.specs : undefined,
  };
}

export async function loadCatalogFromDb(): Promise<CatalogSnapshot | null> {
  const [products, variants, media, colors] = await Promise.all([
    db.select().from(schema.product).orderBy(asc(schema.product.sort), asc(schema.product.id)),
    db.select().from(schema.variant).orderBy(asc(schema.variant.id)),
    db.select().from(schema.media).orderBy(asc(schema.media.sort), asc(schema.media.id)),
    db.select().from(schema.color),
  ]);
  if (!products.length) return null;
  const list = products
    .map((p) => toProduct({ p, variants: variants.filter((v) => v.productId === p.id), photos: media.filter((m) => m.productId === p.id) }))
    .filter((x): x is Product => x !== null);
  const colorMap = { ...STATIC_CATALOG.colors, ...Object.fromEntries(colors.map((c) => [c.slug, { name: c.name, hex: c.hex }])) };
  const version = createHash("sha1").update(JSON.stringify([list, colorMap])).digest("hex").slice(0, 12);
  return { version, products: list, colors: colorMap };
}

export async function loadContentFromDb() {
  const rows = await db.select({ id: schema.contentField.id, value: schema.contentField.value }).from(schema.contentField);
  return Object.fromEntries(rows.map((r) => [r.id, r.value]));
}

let inflight: Promise<void> | null = null;

/** Перечитать тексты и каталог из БД в память процесса. Ошибка БД не роняет витрину: остаются прежние значения. */
export function refreshLive() {
  if (!hasDb()) return Promise.resolve();
  inflight ??= (async () => {
    try {
      const [content, catalog] = await Promise.all([loadContentFromDb(), loadCatalogFromDb()]);
      setContentOverrides(content);
      applyCatalog(catalog);
    } catch (e) {
      console.error("[live] refresh failed", e);
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

const g = globalThis as unknown as { __mfLiveTimer?: NodeJS.Timeout };

export function startLiveRefresh(everyMs = 20_000) {
  if (g.__mfLiveTimer || !hasDb()) return;
  g.__mfLiveTimer = setInterval(() => void refreshLive(), everyMs);
  g.__mfLiveTimer.unref?.();
}

/** После записи в админке: обновить память и сбросить кеш всех страниц витрины. */
export async function publishLive() {
  // чтение, начатое таймером до записи, вернёт старые данные: дождаться его и прочитать заново
  if (inflight) await inflight;
  await refreshLive();
  try {
    revalidatePath("/", "layout");
  } catch (e) {
    console.warn("[live] revalidate skipped", e);
  }
}
