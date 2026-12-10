import { LAYER_TO_SKU, SKU_TO_LAYER } from "@/lib/looks/map";
import index from "../../public/looks/spin/index.json";
import type { Look } from "./look";

/**
 * 360° образа: 72 кадра (через 5°) из видео поворота модели (tools/spin/build.py), выровненных под фото примерочной.
 * Показ плавный, со смешиванием соседних кадров: renderers/spinPlayer.ts.
 * Ключ: <слой верха>.<слой брюк>[.halat], «none», если вещи нет. Кадр 0 смотрит прямо, как фото.
 */
/** rest: в покое модель встаёт только на кадры, кратные rest (остальные облегчённые, видны в движении). */
export interface SpinDef { frames: number; w: number; h: number; v: number; rest?: number }
const SPINS = index as Record<string, SpinDef>;

const layerOf = (w: { slug: string; color: string } | undefined) => (w ? SKU_TO_LAYER[`${w.slug}.${w.color}`] ?? null : null);

/** Ключ образа или null, если у надетой вещи нет фото-слоя (тогда и 360° быть не может). */
export function spinKey(look: Look): string | null {
  const { top, bottom, coat } = look.slots;
  const t = layerOf(top), b = layerOf(bottom), c = layerOf(coat);
  if ((top && !t) || (bottom && !b) || (coat && !c) || (!t && !b)) return null;
  return [t ?? "none", b ?? "none", ...(c ? ["halat"] : [])].join(".");
}

export function spinFor(look: Look): (SpinDef & { key: string }) | null {
  const key = spinKey(look);
  const def = key ? SPINS[key] : undefined;
  return key && def ? { key, ...def } : null;
}

export const frameUrl = (key: string, i: number, v: number) => `/looks/spin/${key}/${String(i).padStart(2, "0")}.webp?v=${v}`;

/** Сколько образов уже с 360°: для подписи «360° скоро». */
export const SPIN_COUNT = Object.keys(SPINS).length;

/** Образ с 360° как набор вещей каталога (для быстрого выбора «Образы с 360°»). */
export interface SpinLook { key: string; top: { slug: string; color: string } | null; bottom: { slug: string; color: string } | null; coat: { slug: string; color: string } | null; v: number }

export const SPIN_LOOKS: SpinLook[] = Object.entries(SPINS).map(([key, def]) => {
  const [t, b, c] = key.split(".");
  const sku = (id: string | undefined) => (id && id !== "none" ? LAYER_TO_SKU[id] ?? null : null);
  return { key, top: sku(t), bottom: sku(b), coat: c ? LAYER_TO_SKU.halat_white : null, v: def.v };
});
