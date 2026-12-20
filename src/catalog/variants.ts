import type { Product } from "./data";

/** Вариант товара на витрине: цвет, размер, цена и наличие. Без остатков на складе (кроме предела количества). */
export interface VariantInfo {
  color: string;
  /** "" = без размера */
  size: string;
  priceRub: number | null;
  available: boolean;
  /** Сколько можно заказать, если включён учёт остатка (не больше 20). */
  max?: number;
}

const SIZE_ORDER = ["XXS", "XS", "S", "S-M", "M", "M-L", "L", "L-XL", "XL", "XXL", "3XL"];
export const sortSizes = (sizes: string[]) =>
  [...sizes].sort((a, b) => {
    const ia = SIZE_ORDER.indexOf(a), ib = SIZE_ORDER.indexOf(b);
    if (ia >= 0 && ib >= 0) return ia - ib;
    const na = Number(a), nb = Number(b);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
    return a.localeCompare(b, "ru");
  });

/** Размеры для выбранного цвета. Размер, которого в этом цвете нет или он закончился, приходит с ok: false. */
export function sizesFor(p: Pick<Product, "sizes" | "variants">, color: string): { size: string; ok: boolean }[] {
  if (!p.variants) return p.sizes.map((size) => ({ size, ok: true }));
  const all = sortSizes([...new Set(p.variants.map((v) => v.size).filter(Boolean))]);
  return all.map((size) => ({ size, ok: p.variants!.some((v) => v.color === color && v.size === size && v.available) }));
}

export interface PriceState {
  /** Цена за штуку; null: цены нет или купить нельзя. */
  rub: number | null;
  /** true: размер не выбран, а цены у вариантов разные («от …»). */
  from: boolean;
  state: "ok" | "pending" | "soldout";
  max: number;
}

/** Цена и наличие для выбранного цвета и размера: те же правила, что у сервера в quoteLines. */
export function priceFor(p: Pick<Product, "priceRub" | "variants" | "soldOut">, color: string, size: string | null): PriceState {
  if (p.soldOut) return { rub: null, from: false, state: "soldout", max: 0 };
  if (p.priceRub === null) return { rub: null, from: false, state: "pending", max: 20 };
  if (!p.variants) return { rub: p.priceRub, from: false, state: "ok", max: 20 };
  const hit = p.variants.filter((v) => v.color === color && v.available && (size === null || v.size === size));
  if (!hit.length) return { rub: null, from: false, state: "soldout", max: 0 };
  const prices = hit.map((v) => v.priceRub).filter((x): x is number => x !== null);
  if (!prices.length) return { rub: null, from: false, state: "pending", max: 20 };
  const min = Math.min(...prices);
  return { rub: min, from: Math.max(...prices) !== min, state: "ok", max: Math.max(1, Math.max(...hit.map((v) => v.max ?? 20))) };
}

/** Характеристики из поля админки: по строке на пункт, «Название: значение». Строка без двоеточия пропускается. */
export function parseSpecs(text: string): [string, string][] {
  return text.split("\n").map((l) => {
    const i = l.indexOf(":");
    return i < 1 ? null : ([l.slice(0, i).trim().slice(0, 60), l.slice(i + 1).trim().slice(0, 200)] as [string, string]);
  }).filter((x): x is [string, string] => !!x && !!x[0] && !!x[1]).slice(0, 30);
}
export const specsText = (s: [string, string][]) => s.map(([k, v]) => `${k}: ${v}`).join("\n");

/** Таблица размеров из текста: «S-M | 88-100 | 92-104», по строке на размер. */
export const parseSizeRows = (text: string): string[][] =>
  text.split("\n").map((l) => l.split("|").map((c) => c.trim())).filter((r) => r.length >= 2 && r[0]);

/** Адрес страницы из названия: «Халат женский» -> halat-zhenskij. */
const RU: Record<string, string> = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "j", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "c", ч: "ch", ш: "sh", щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya" };
export const slugify = (s: string) =>
  [...s.toLowerCase()].map((c) => RU[c] ?? c).join("").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");

/** Подряд идущие числовые размеры пишем диапазоном: 36, 37, 38 -> 36–38. */
export function sizeRange(sizes: string[]): string {
  const n = sizes.map(Number);
  return sizes.length > 2 && n.every((x, i) => Number.isInteger(x) && (i === 0 || x === n[i - 1] + 1)) ? `${sizes[0]}–${sizes.at(-1)}` : sizes.join(", ");
}
