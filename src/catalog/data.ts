/**
 * Каталог по умолчанию. Когда в БД есть товары, админка подменяет содержимое PRODUCTS / COLORS / bySlug
 * на месте через applyCatalog (сервер: src/server/live.ts, браузер: LiveData в корневом layout).
 * Временный каталог до этапа БД (шаг 3). Цены из макета, остальное price_pending.
 * Источник состава и цветов: docs/tz.md. HEX цветов приблизительные (docs/design-tokens.md).
 */
import type { VariantInfo } from "./variants";

export type Slot = "top" | "bottom" | "coat" | "head" | "feet" | "accessory";
export type Gender = "f" | "m";

const STATIC_COLORS: Record<string, { name: string; hex: string }> = {
  white: { name: "белый", hex: "#F4F4F2" },
  lightblue: { name: "голубой", hex: "#81A1D2" },
  navy: { name: "тёмно-синий", hex: "#1F2B5F" },
  emerald: { name: "изумрудный", hex: "#244F56" },
  darkgreen: { name: "тёмно-зелёный", hex: "#28382E" },
  blue: { name: "синий", hex: "#2738A2" },
  pink: { name: "розовый", hex: "#E5B2BB" },
  grey: { name: "серый", hex: "#9A9DA3" },
  black: { name: "чёрный", hex: "#1B1B1D" },
  silver: { name: "серебристый", hex: "#C9CCD1" },
};

export interface Product {
  slug: string;
  /** Имя GLB без суффикса пола: public/3d/models/{model}_{g}.glb (собирается tools/3d/build.sh) */
  model: string | null;
  slot: Slot;
  title: string;
  short: string;
  priceRub: number | null;
  colors: string[];
  sizes: string[];
  category: "top" | "bottom" | "coat" | "head" | "feet" | "accessory";
  /** Поля карточки из админки (нет в статическом каталоге). */
  description?: string;
  composition?: string;
  care?: string;
  country?: string;
  manufacturer?: string;
  photos?: { url: string; alt: string; color: string | null }[];
  /** Обзор 360, загруженный в админке: цвет -> кадры по кругу (важнее готовых наборов из public/products). */
  spin?: Record<string, string[]>;
  /** Варианты из БД: цена и наличие по цвету и размеру. Нет в статическом каталоге: там продаётся всё. */
  variants?: VariantInfo[];
  /** Все варианты закончились: товар виден, но купить нельзя. */
  soldOut?: boolean;
  /** Характеристики, заданные в админке (важнее набора из src/catalog/details.ts). */
  specs?: [string, string][];
}

// цвета из таблицы заказчика; порядок как в макете «Конфигуратор итог», белый вместо снятого тёмно-зелёного
// (darkgreen остаётся в STATIC_COLORS, чтобы старые заказы показывали цвет)
const SCRUB = ["navy", "blue", "emerald", "lightblue", "pink", "white"];
/** Размеры из таблицы заказчика: лекала унисекс, сдвоенные размеры. */
const CLOTH = ["S-M", "L-XL"];
const COAT = ["XS", "S-M", "L-XL"];

const STATIC_PRODUCTS: Product[] = [
  // первые четыре карточки, названия и описания — как в макете
  { slug: "tshirt", model: "top_tshirt", slot: "top", category: "top", title: "Футболка оверсайз", short: "Прямой свободный силуэт, круглый вырез", priceRub: 2200, colors: ["white", "grey", "blue"], sizes: [] },
  { slug: "anorak", model: "top_anorak", slot: "top", category: "top", title: "Анорак SCAPULA", short: "Анорак без застёжки, V-вырез, карман-кенгуру", priceRub: 3200, colors: SCRUB, sizes: CLOTH },
  { slug: "joggers", model: "bottom_joggers", slot: "bottom", category: "bottom", title: "Джоггеры FEMUR", short: "Джоггеры: резинка со стоппером, карманы карго", priceRub: 3000, colors: SCRUB, sizes: CLOTH },
  { slug: "sabo", model: "feet_sabo", slot: "feet", category: "feet", title: "Сабо MEDFORM", short: "Лёгкие, из резины, не боятся влаги", priceRub: 3000, colors: ["white", "grey", "black", "navy", "pink"], sizes: ["36", "37", "38", "39", "40", "41", "42", "43", "44", "45"] },
  { slug: "halat", model: "coat_halat", slot: "coat", category: "coat", title: "Халат оверсайз COLUMNA", short: "Унисекс, прямой, на кнопках", priceRub: null, colors: ["white"], sizes: COAT },
  { slug: "cap", model: "head_cap", slot: "head", category: "head", title: "Шапочка медицинская", short: "Анатомическая форма, регулировка объёма", priceRub: null, colors: SCRUB, sizes: [] },
  { slug: "dokerka", model: "head_dokerka", slot: "head", category: "head", title: "Докерка TEMPORALE", short: "Без козырька, жёсткий впитывающий отворот", priceRub: null, colors: SCRUB, sizes: [] },
  { slug: "lanyard", model: "acc_lanyard", slot: "accessory", category: "accessory", title: "Шнурок для телефона и пропуска", short: "Паракорд 4 мм, длина 95–165 см", priceRub: null, colors: ["black", "grey", "blue"], sizes: [] },
  { slug: "shopper", model: "acc_shopper", slot: "accessory", category: "accessory", title: "Шопер", short: "Непромокаемый, 50 × 35 × 15 см, на молнии", priceRub: null, colors: ["silver"], sizes: [] },
  { slug: "mug", model: null, slot: "accessory", category: "accessory", title: "Термокружка", short: "Двойные стенки, тепло до 4 часов, холод до 8", priceRub: null, colors: ["silver"], sizes: [] },
];

/**
 * Общие объекты в globalThis: на сервере слои сборки (RSC, SSR, route handlers) видят один и тот же каталог.
 * Ссылки PRODUCTS / COLORS / bySlug не меняются, меняется только содержимое.
 */
type Live = { products: Product[]; colors: Record<string, { name: string; hex: string }>; bySlug: Map<string, Product>; version: string };
const g = globalThis as unknown as { __mfCatalog?: Live };
const live = (g.__mfCatalog ??= {
  products: STATIC_PRODUCTS.map((p) => ({ ...p })),
  colors: { ...STATIC_COLORS },
  bySlug: new Map(),
  version: "static",
});
if (!live.bySlug.size) for (const p of live.products) live.bySlug.set(p.slug, p);

export const PRODUCTS: Product[] = live.products;
export const COLORS: Record<string, { name: string; hex: string }> = live.colors;
export const bySlug: Map<string, Product> = live.bySlug;
export const STATIC_CATALOG = { products: STATIC_PRODUCTS, colors: STATIC_COLORS };

export interface CatalogSnapshot {
  version: string;
  products: Product[];
  colors: Record<string, { name: string; hex: string }>;
}

export const catalogVersion = () => live.version;
export const catalogSnapshot = (): CatalogSnapshot => ({ version: live.version, products: live.products, colors: live.colors });

/** Подменяет каталог на месте. Пустой список товаров = вернуть статический каталог. */
export function applyCatalog(snap: CatalogSnapshot | null) {
  const products = snap?.products.length ? snap.products : STATIC_PRODUCTS.map((p) => ({ ...p }));
  const colors = snap?.products.length ? { ...STATIC_COLORS, ...snap.colors } : STATIC_COLORS;
  const version = snap?.products.length ? snap.version : "static";
  if (version === live.version && version !== "static") return;
  // объекты товаров сохраняем по slug: ссылки, взятые раньше, видят новые значения
  const prev = new Map(live.products.map((p) => [p.slug, p]));
  const next = products.map((p) => {
    const old = prev.get(p.slug);
    if (!old) return { ...p };
    for (const k of Object.keys(old) as (keyof Product)[]) if (!(k in p)) delete old[k];
    return Object.assign(old, p);
  });
  live.products.splice(0, live.products.length, ...next);
  for (const k of Object.keys(live.colors)) if (!(k in colors)) delete live.colors[k];
  Object.assign(live.colors, colors);
  live.bySlug.clear();
  for (const p of live.products) live.bySlug.set(p.slug, p);
  live.version = version;
}

export const CATEGORIES: { id: Product["category"]; label: string }[] = [
  { id: "top", label: "Верх" },
  { id: "bottom", label: "Низ" },
  { id: "coat", label: "Халат" },
  { id: "head", label: "Голова" },
  { id: "feet", label: "Обувь" },
  { id: "accessory", label: "Аксессуары" },
];

export const formatRub = (v: number) => new Intl.NumberFormat("ru-RU").format(v) + " ₽";
