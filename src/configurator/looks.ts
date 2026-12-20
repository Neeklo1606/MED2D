import { bySlug, type Gender, type Product } from "@/catalog/data";
import { CONFIGURATOR_3D } from "./flags";
import accManifest from "../../public/looks/acc.json";
import spinManifest from "../../public/looks/spin.json";
import tintManifest from "../../public/looks/spin-tint.json";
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
    // сзади под халатом футболки не видно: кадр тот же, что у костюма с брюками этого цвета
    if (coat && view === "back") return { gender: look.gender, view, suitColor: pants ?? FALLBACK_SUIT, coat, tee: null, pants: null };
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

/** Слой «без обуви»: не вещь каталога, в списке аксессуаров не считается. */
export const BAREFOOT = "barefoot";

/** Порядок слоёв аксессуаров поверх кадра: сабо, шопер, шнурок, головной убор сверху. */
const ACC_SLOTS: LookSlot[] = ["feet", "hand", "cup", "neck", "head"];

/** Слои аксессуаров для кадра: файл и рамка. Вещи без слоя (или в цвете без слоя) пропускаются. */
export function accLayers(look: Look, frame: Pick<LookFrame, "gender" | "view" | "coat">): (AccRect & { src: string; slug: string })[] {
  const base = `${frame.gender}_${frame.view}_${frame.coat ? "coat" : "nocoat"}`;
  const rects = ACC.frames[base];
  if (!rects) return [];
  // модель снята в белых сабо: пока обувь не выбрана, слой «без обуви» закрывает их (tools/looks/barefoot.mjs)
  const bare = !look.slots.feet && rects[BAREFOOT] ? [{ ...rects[BAREFOOT], slug: BAREFOOT, src: `/looks/acc/${base}_${BAREFOOT}_skin.webp` }] : [];
  return [...bare, ...ACC_SLOTS.flatMap((slot) => {
    const w = look.slots[slot];
    const r = w && rects[w.slug];
    return w && r && ACC.colors[w.slug]?.includes(w.color) ? [{ ...r, slug: w.slug, src: `/looks/acc/${base}_${w.slug}_${w.color}.webp` }] : [];
  })];
}

/**
 * Какая вещь под точкой кадра (x, y в долях кадра 3:4): нажатие на модель ведёт к её карточке.
 * Сначала слои вещей (верхний важнее), затем части костюма. Ступни всегда ведут к сабо, даже если обувь ещё не надета.
 */
export function itemAt(look: Look, frame: Pick<LookFrame, "gender" | "view" | "coat">, x: number, y: number): string | null {
  const hit = accLayers(look, frame).reverse().find((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
  if (hit) return hit.slug === BAREFOOT ? "sabo" : hit.slug;
  return garmentAt(look, frame.view, x, y);
}

/** То же на обзоре 360: hit — вещь под пальцем на текущем кадре (SpinPlayer.hit), turn — поворот модели, 0..1. */
export function spinItemAt(look: Look, hit: string | null, turn: number, x: number, y: number): string | null {
  if (hit) return hit;
  if (x > 0.27 && x < 0.73) {
    if (y > 0.9) return "sabo";
    if (y < 0.165 && look.slots.head) return look.slots.head.slug;
  }
  // верх под халатом виден, только пока модель стоит почти лицом
  return garmentAt(look, turn < 0.12 || turn > 0.88 ? "front" : "back", x, y);
}

/** Часть костюма под точкой кадра. */
function garmentAt(look: Look, view: View, x: number, y: number): string | null {
  if (x < 0.27 || x > 0.73 || y < 0.12 || y > 0.94) return null;
  const { coat, top, bottom } = look.slots;
  // халат закрывает бока до середины бедра, по центру виден верх
  if (coat && y < 0.66 && (view === "back" || Math.abs(x - 0.5) > 0.05)) return coat.slug;
  return (y < 0.48 ? top?.slug : bottom?.slug) ?? null;
}

/** Головные уборы, которые видны на обзоре 360. */
const SPIN_HEAD = new Set(["cap", "dokerka"]);

/** Наборы для обзора, который красится на лету (tools/looks/spin-tint.mjs): части ткани и их место в файле слоёв. */
type TintPart = "pants" | "top" | "head";
/** rev: ролик снят с поворотом в другую сторону, кадры читаются с конца. */
interface TintSheet { w: number; h: number; rev?: boolean; parts: Partial<Record<TintPart, number[]>> }
export const TINT = tintManifest as Record<string, TintSheet>;
const TINT_FRAMES = 72;
/** Цвета ткани как на фото образов (tools/looks/recolor.mjs, tee.mjs): не из каталога, чтобы 360 совпадал с фото. */
const FABRIC: Record<string, string> = { navy: "#1F2B5F", blue: "#2738A2", emerald: "#244F56", white: "#F4F4F2", lightblue: "#81A1D2", pink: "#E5B2BB", grey: "#9A9DA3" };

export interface SpinAcc { slug: string; file: string; hex?: string }
/** Цвета сабо на обзоре, как на фото образов (tools/looks/acc-extract.mjs). Белые сабо уже на кадрах. */
const SABO: Record<string, string> = { grey: "#9A9DA3", black: "#2A2A2D", navy: "#1F2B5F", pink: "#E5B2BB" };

/** Аксессуары образа, которые ложатся слоями на кадры обзора: обувь, вещь в руке, шнурок. */
function spinAcc(look: Look): SpinAcc[] {
  const { feet, hand, cup, neck } = look.slots, out: SpinAcc[] = [];
  if (feet?.slug === "sabo" && SABO[feet.color]) out.push({ slug: "sabo", file: "feet", hex: SABO[feet.color] });
  for (const held of [hand, cup]) if (held?.slug === "shopper" || held?.slug === "mug") out.push({ slug: held.slug, file: held.slug });
  if (neck?.slug === "lanyard") out.push({ slug: "lanyard", file: `lanyard-${neck.color}` });
  return out;
}

export interface SpinView {
  key: string;
  /** Число кадров (0, если обзора для этого сочетания нет). */
  frames: number;
  /** Вещи-аксессуары, которые видны на обзоре. */
  covers: string[];
  /** Вещи слоями поверх набора кадров (tools/looks/spin-acc.mjs); hex: слой красится в этот цвет. */
  acc: SpinAcc[];
  /** Обзор собирается из набора кадров и цветов ткани; нет: отдельный ролик с ключом key. */
  tint?: { sheet: string; colors: Partial<Record<TintPart, string>> };
}

/**
 * Обзор 360 для образа. Сочетание, снятое отдельным роликом, берётся как есть; остальные собираются из набора
 * того же силуэта (пол, халат, футболка, убор) с тканью в выбранных цветах.
 */
export function spinOf(look: Look): SpinView {
  const t = lookTarget(look, "front");
  const g = look.gender;
  const topColor = t.tee ?? t.suitColor ?? FALLBACK_SUIT;
  const pants = t.tee ? (t.suitColor ?? FALLBACK_SUIT) : (t.pants ?? topColor);
  const head = look.slots.head && SPIN_HEAD.has(look.slots.head.slug) ? look.slots.head : null;
  // слои вещей подогнаны к наборам для окраски: с аксессуаром обзор всегда собирается из набора, а не из ролика
  const acc = spinAcc(look);
  // на всех кадрах модель в белых сабо
  const covers = [...(head ? [head.slug] : []), ...(look.slots.feet?.slug === "sabo" && look.slots.feet.color === "white" ? ["sabo"] : []), ...acc.map((a) => a.slug)];

  let key = "";
  if (t.tee) key = !t.coat && !head ? `${g}_tee-${t.tee}_${pants}` : "";
  else if (pants === topColor) {
    const base = `${g}_${t.coat ? "coat" : "nocoat"}_${topColor}`;
    key = !head ? base : t.coat ? "" : `${base}_${head.slug}${head.color === topColor ? "" : `-${head.color}`}`;
  }
  if (key && SPIN[key] && !acc.length) return { key, frames: SPIN[key], covers, acc };

  const sheet = `${g}_${t.tee ? (t.coat ? "teecoat" : "tee") : t.coat ? "coat" : "nocoat"}${head ? `_${head.slug}` : ""}`;
  // этот убор с этим силуэтом ещё не снят: обзор без убора и честная плашка
  if (head && !TINT[sheet]) return spinOf({ ...look, slots: { ...look.slots, head: undefined } });
  const name = `${sheet}.${t.tee ? "tee-" : ""}${topColor}.${pants}${head ? `.${head.color}` : ""}`;
  return {
    key: [name, ...acc.map((a) => (a.slug === "sabo" ? `sabo-${look.slots.feet!.color}` : a.file))].join("+"), frames: TINT[sheet] ? TINT_FRAMES : 0, covers, acc,
    tint: { sheet, colors: { pants: FABRIC[pants], top: FABRIC[topColor], ...(head ? { head: FABRIC[head.color] } : {}) } },
  };
}

/** Описание набора для SpinPlayer. */
export function spinTint(tint: NonNullable<SpinView["tint"]>, acc: SpinAcc[] = []) {
  const at = (i: number) => (TINT[tint.sheet].rev ? (TINT_FRAMES - i) % TINT_FRAMES : i);
  const file = (p: string) => (i: number) => `/looks/spin-tint/${tint.sheet}/${p}${String(at(i)).padStart(2, "0")}.webp`;
  return {
    sheet: tint.sheet, base: file("b"), layers: file(""),
    parts: (Object.entries(TINT[tint.sheet].parts) as [TintPart, number[]][]).map(([part, r]) => ({ rect: r as unknown as readonly [number, number, number, number, number], hex: tint.colors[part] ?? "#F4F4F2" })),
    acc: acc.map((a) => ({ slug: a.slug, src: `/looks/spin-acc/${tint.sheet}/${a.file}.webp`, map: `/looks/spin-acc/${tint.sheet}/${a.file}.json`, hex: a.hex })),
  };
}
