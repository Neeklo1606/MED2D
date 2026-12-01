import { bySlug, type Gender, type Product } from "@/catalog/data";
import { CONFIGURATOR_3D } from "./flags";
import { wear, type Look } from "./look";

/**
 * Примерочная на готовых фото образов (public/looks, собирает tools/looks/build.mjs).
 * Кадр определяется полом, видом, цветом костюма (верх = брюки) и тем, надет ли халат.
 */
export type View = "front" | "back";
export type SuitColor = "navy" | "blue" | "emerald" | "green" | "lightblue" | "pink";

export interface LookFrame {
  key: string;
  gender: Gender;
  view: View;
  suitColor: SuitColor;
  coat: boolean;
  src: string;
  srcMobile: string;
  lqip: string;
}

export interface LookTarget { gender: Gender; view: View; suitColor: SuitColor | null; coat: boolean }

/** Вещи, которые есть на фото образов. Остальные: «Скоро». */
export const PHOTO_SLUGS = new Set(["anorak", "joggers", "halat"]);
/** Демо-правило: брюки всегда в цвет верха. */
export const SUIT_PAIR = ["anorak", "joggers"] as const;
/** Цвет кадра, если костюм не надет (как в макете). */
export const FALLBACK_SUIT: SuitColor = "pink";

/** Цвет каталога -> цвет в имени файла (в каталоге тёмно-зелёный = darkgreen). */
const TO_SUIT: Record<string, SuitColor> = { navy: "navy", blue: "blue", emerald: "emerald", darkgreen: "green", lightblue: "lightblue", pink: "pink" };
export const suitColorOf = (catalogColor: string | undefined): SuitColor | null => (catalogColor && TO_SUIT[catalogColor]) || null;

/** Можно ли примерить вещь в текущем режиме. */
export function canTryOn(p: Product | undefined): boolean {
  if (!p) return false;
  return CONFIGURATOR_3D ? p.model !== null : PHOTO_SLUGS.has(p.slug);
}

export const frameKey = (t: { gender: Gender; view: View; suitColor: SuitColor; coat: boolean }) =>
  `${t.gender}_${t.view}_${t.suitColor}_${t.coat ? "coat" : "nocoat"}`;

export function lookTarget(look: Look, view: View): LookTarget {
  const suit = look.slots.top?.slug === "anorak" ? look.slots.top : look.slots.bottom?.slug === "joggers" ? look.slots.bottom : undefined;
  return { gender: look.gender, view, suitColor: suitColorOf(suit?.color), coat: look.slots.coat?.slug === "halat" };
}

/**
 * Точный кадр или ближайший: тот же пол и вид, совпадение цвета важнее халата.
 * Если кадров этого пола и вида нет совсем, берём тот же вид другого пола, затем что угодно.
 * exact=false: показать плашку «скоро».
 */
export function pickFrame(frames: LookFrame[], t: LookTarget): { frame: LookFrame | null; exact: boolean } {
  if (!frames.length) return { frame: null, exact: false };
  const color = t.suitColor ?? FALLBACK_SUIT;
  const score = (f: LookFrame) =>
    (f.gender === t.gender ? 1000 : 0) + (f.view === t.view ? 100 : 0) + (f.suitColor === color ? 10 : 0) + (f.coat === t.coat ? 1 : 0);
  let best = frames[0];
  for (const f of frames) if (score(f) > score(best)) best = f;
  // без надетого костюма кадр всегда приблизительный
  return { frame: best, exact: t.suitColor !== null && score(best) === 1111 };
}

/** Брюки в цвет верха: при смене цвета одной вещи меняется и другая (и надетая тоже). */
export function syncSuit(look: Look, color: string): Look {
  let out = look;
  for (const slug of SUIT_PAIR) {
    const p = bySlug.get(slug);
    const w = p && out.slots[p.slot];
    if (p && w?.slug === slug && w.color !== color && p.colors.includes(color)) out = wear(out, { ...w, color });
  }
  return out;
}

/** Образ из ссылки в режиме фото: только вещи с фото, брюки в цвет верха. */
export function normalizeForPhotos(look: Look): Look {
  if (CONFIGURATOR_3D) return look;
  const slots = Object.fromEntries(Object.entries(look.slots).filter(([, w]) => w && PHOTO_SLUGS.has(w.slug)));
  const out: Look = { ...look, slots };
  const lead = out.slots.top?.slug === "anorak" ? out.slots.top.color : out.slots.bottom?.slug === "joggers" ? out.slots.bottom.color : null;
  return lead ? syncSuit(out, lead) : out;
}
