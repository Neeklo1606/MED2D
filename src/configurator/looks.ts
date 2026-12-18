import { bySlug, type Gender, type Product } from "@/catalog/data";
import { CONFIGURATOR_3D } from "./flags";
import accManifest from "../../public/looks/acc.json";
import spinManifest from "../../public/looks/spin.json";
import frameManifest from "../../public/looks/manifest.json";
import { lookSlot, wear, type Look, type LookSlot } from "./look";

/**
 * Примерочная на готовых фото образов (public/looks, собирает tools/looks/build.mjs).
 * Кадр определяется полом, видом, цветом верха, цветом брюк и тем, надет ли халат.
 */
export type View = "front" | "back";
export type SuitColor = "navy" | "blue" | "emerald" | "white" | "lightblue" | "pink";

export interface LookFrame {
  key: string;
  gender: Gender;
  view: View;
  suitColor: SuitColor;
  coat: boolean;
  /** Цвет футболки, если на кадре футболка вместо медицинского верха (suitColor тогда = цвет брюк). */
  tee?: string | null;
  src: string;
  srcMobile: string;
  /** Брюки другого цвета, чем верх (suitColor = цвет верха). Нет: брюки в цвет верха. */
  pants?: SuitColor;
  /** Размытое превью до первого кадра; у кадров с pants нет (берётся у кадра того же цвета верха). */
  lqip?: string;
}

export interface LookTarget {
  gender: Gender; view: View; suitColor: SuitColor | null; coat: boolean; tee: string | null;
  /** Брюки другого цвета, чем медицинский верх (у футболки цвет брюк в suitColor). */
  pants?: SuitColor | null;
}

/** Слои аксессуаров (tools/looks/build-extra.mjs): рамки в долях кадра для каждой базы и цвета каждой вещи. */
export interface AccRect { x: number; y: number; w: number; h: number }
export interface AccManifest { colors: Record<string, string[]>; frames: Record<string, Record<string, AccRect>> }
export const ACC = accManifest as AccManifest;
/** Обзор 360: последовательность кадров на пол + халат + цвет костюма, значение = число кадров. */
export const SPIN = spinManifest as Record<string, number>;

/** Цвета футболки, для которых есть кадры (tools/looks/tee.mjs). */
export const TEE_COLORS = new Set((frameManifest as LookFrame[]).flatMap((f) => (f.tee ? [f.tee] : [])));

/** Вещи, которые есть на фото образов (костюм и халат в кадре, аксессуары слоями). Остальные: «Скоро». */
export const PHOTO_SLUGS = new Set(["anorak", "joggers", "halat", ...(TEE_COLORS.size ? ["tshirt"] : []), ...Object.keys(ACC.colors)]);
/** Цвет кадра, если костюм не надет (как в макете). */
export const FALLBACK_SUIT: SuitColor = "pink";

/** Цвет каталога -> цвет в имени файла кадра. */
const TO_SUIT: Record<string, SuitColor> = { navy: "navy", blue: "blue", emerald: "emerald", white: "white", lightblue: "lightblue", pink: "pink" };
export const suitColorOf = (catalogColor: string | undefined): SuitColor | null => (catalogColor && TO_SUIT[catalogColor]) || null;

/** Можно ли примерить вещь в текущем режиме. */
export function canTryOn(p: Product | undefined): boolean {
  if (!p) return false;
  return CONFIGURATOR_3D ? p.model !== null : PHOTO_SLUGS.has(p.slug);
}

export const frameKey = (t: { gender: Gender; view: View; suitColor: SuitColor; coat: boolean; tee?: string | null; pants?: SuitColor | null }) =>
  `${t.gender}_${t.view}_${t.suitColor}_${t.coat ? "coat" : "nocoat"}${t.tee ? `_tee-${t.tee}` : t.pants && t.pants !== t.suitColor ? `_pants-${t.pants}` : ""}`;

export function lookTarget(look: Look, view: View): LookTarget {
  const top = look.slots.top, bottom = look.slots.bottom;
  const coat = look.slots.coat?.slug === "halat";
  // футболка: на кадре футболка, брюки своего цвета (если не надеты, как у кадра без костюма)
  if (top?.slug === "tshirt") {
    const pants = bottom?.slug === "joggers" ? suitColorOf(bottom.color) : null;
    return { gender: look.gender, view, suitColor: pants, coat, tee: top.color };
  }
  const topColor = top?.slug === "anorak" ? suitColorOf(top.color) : null;
  const pantsColor = bottom?.slug === "joggers" ? suitColorOf(bottom.color) : null;
  // надета одна вещь костюма: на кадре вторая в тот же цвет
  const suitColor = topColor ?? pantsColor;
  const pants = topColor && pantsColor && pantsColor !== topColor ? pantsColor : null;
  return { gender: look.gender, view, suitColor, coat, tee: null, pants };
}

/**
 * Точный кадр или ближайший: тот же пол и вид, совпадение цвета важнее халата.
 * Если кадров этого пола и вида нет совсем, берём тот же вид другого пола, затем что угодно.
 * exact=false: показать плашку «скоро».
 */
export function pickFrame(frames: LookFrame[], t: LookTarget): { frame: LookFrame | null; exact: boolean } {
  if (!frames.length) return { frame: null, exact: false };
  const color = t.suitColor ?? FALLBACK_SUIT;
  // цвет брюк: у футболки он в suitColor, у костюма отдельный (или в цвет верха)
  const pants = t.tee ? color : (t.pants ?? color);
  const fPants = (f: LookFrame) => (f.tee ? f.suitColor : (f.pants ?? f.suitColor));
  // верх (футболка или медицинский) важнее цвета брюк, цвет важнее халата
  const score = (f: LookFrame) =>
    (f.gender === t.gender ? 100000 : 0) + (f.view === t.view ? 10000 : 0) + ((f.tee ?? null) === t.tee ? 1000 : 0) +
    ((f.tee ? true : f.suitColor === color) ? 100 : 0) + (fPants(f) === pants ? 10 : 0) + (f.coat === t.coat ? 1 : 0);
  let best = frames[0];
  for (const f of frames) if (score(f) > score(best)) best = f;
  // без надетого костюма кадр приблизительный; футболка без брюк точная (брюки на кадре по умолчанию)
  const full = score(best) === 111111 || (t.tee !== null && t.suitColor === null && score(best) >= 111100);
  return { frame: best, exact: (t.suitColor !== null || t.tee !== null) && full };
}

/** Образ из ссылки в режиме фото: только вещи с фото. Цвета верха и брюк независимы. */
export function normalizeForPhotos(look: Look): Look {
  if (CONFIGURATOR_3D) return look;
  const slots = Object.fromEntries(Object.entries(look.slots).filter(([, w]) => w && PHOTO_SLUGS.has(w.slug)));
  return { ...look, slots };
}

/** Порядок слоёв аксессуаров поверх кадра: сабо, шопер, шнурок, головной убор сверху. */
const ACC_SLOTS: LookSlot[] = ["feet", "hand", "neck", "head"];

/** Слои аксессуаров для кадра: файл и рамка. Вещи без слоя (или в цвете без слоя) пропускаются. */
export function accLayers(look: Look, frame: Pick<LookFrame, "gender" | "view" | "coat">): (AccRect & { src: string; slug: string })[] {
  const base = `${frame.gender}_${frame.view}_${frame.coat ? "coat" : "nocoat"}`;
  const rects = ACC.frames[base];
  if (!rects) return [];
  return ACC_SLOTS.flatMap((slot) => {
    const w = look.slots[slot];
    const r = w && rects[w.slug];
    return w && r && ACC.colors[w.slug]?.includes(w.color) ? [{ ...r, slug: w.slug, src: `/looks/acc/${base}_${w.slug}_${w.color}.webp` }] : [];
  });
}

/** Головные уборы, снятые в 360 на модели (в цвет костюма, без халата). */
const SPIN_HEAD = new Set(["cap", "dokerka"]);

/**
 * Ключ обзора 360 и число кадров (0, если обзора для этого сочетания нет).
 * covers: вещи-аксессуары, которые видны на самом обзоре (остальные слои на 360 не накладываются).
 */
export function spinOf(look: Look): { key: string; frames: number; covers: string[]; pantsDiffer?: boolean } {
  const t = lookTarget(look, "front");
  // верх и брюки разных цветов сняты только спереди и сзади: в 360 обзор костюма в цвет верха
  if (!t.tee && t.pants) return { ...spinOf({ ...look, slots: { ...look.slots, bottom: { ...look.slots.bottom!, color: look.slots.top!.color } } }), pantsDiffer: true };
  // футболка: снята с брюками каждого цвета; без брюк — те же брюки, что на фото (FALLBACK_SUIT)
  if (t.tee) {
    const pre = `${look.gender}_tee-${t.tee}_`;
    const want = pre + (t.suitColor ?? FALLBACK_SUIT);
    const key = SPIN[want] ? want : Object.keys(SPIN).find((k) => k.startsWith(pre)) ?? want;
    return { key, frames: SPIN[key] ?? 0, covers: [] };
  }
  const base = `${look.gender}_${t.coat ? "coat" : "nocoat"}_${t.suitColor ?? FALLBACK_SUIT}`;
  // шапочка или докерка: обзор в цвет костюма (<база>_<убор>) или снятое отдельно сочетание (<база>_<убор>-<цвет убора>)
  const head = look.slots.head;
  if (head && SPIN_HEAD.has(head.slug) && !t.coat) {
    const key = head.color === t.suitColor ? `${base}_${head.slug}` : `${base}_${head.slug}-${head.color}`;
    if (SPIN[key]) return { key, frames: SPIN[key], covers: [head.slug] };
  }
  return { key: base, frames: SPIN[base] ?? 0, covers: [] };
}
