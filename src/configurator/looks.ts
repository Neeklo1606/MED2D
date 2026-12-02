import type { Product } from "@/catalog/data";
import { LAYER_TO_SKU, SKU_TO_LAYER } from "@/lib/looks/map";
import manifest from "../../public/looks/f_front/manifest.json";
import { CONFIGURATOR_3D } from "./flags";
import type { Look } from "./look";

/**
 * Фото-примерочная из прозрачных слоёв (public/looks/f_front, 896x1200, выровнены пиксель в пиксель).
 * Снизу вверх: база (модель в майке и леггинсах), брюки, верх (под халатом обрезанный вариант), халат.
 */
export interface LayerDef { id: string; slot: "base" | "bottom" | "top" | "coat"; z: number; src: string; src_under_coat?: string }
export interface LayerManifest { width: number; height: number; base: string; layers: LayerDef[] }

export const MANIFEST = manifest as LayerManifest;
const byId = new Map(MANIFEST.layers.map((l) => [l.id, l]));
const url = (f: string) => MANIFEST.base + f;

export const BASE_SRC = url(byId.get("base")!.src);
/** База (картинка LCP) в половинном размере для телефонов: модель там шириной ~220 px. */
export const BASE_SRCSET = `${url("base-m.webp")} 448w, ${BASE_SRC} 896w`;

/** Вещи, которые есть в слоях. Остальные (сабо, шапочки, докерка, шнурок, шопер) — «Скоро». */
export const PHOTO_SLUGS = new Set(Object.values(LAYER_TO_SKU).map((s) => s.slug));

/** Режим примерочной: фото из слоёв (по умолчанию) или 3D-манекен. */
export type Mode = "photo" | "three";

/** Можно ли примерить вещь в режиме. */
export function canTryOn(p: Product | undefined, mode: Mode = "photo"): boolean {
  if (!p) return false;
  return mode === "three" ? CONFIGURATOR_3D && p.model !== null : PHOTO_SLUGS.has(p.slug);
}

/** Вещь есть только в 3D: в фото-режиме её можно примерить, переключившись в 3D. */
export const only3d = (p: Product | undefined) => !!p && CONFIGURATOR_3D && p.model !== null && !PHOTO_SLUGS.has(p.slug);

export interface LayerStack {
  bottom: string | null;
  top: string | null;
  coat: string | null;
  /** Надетые вещи, для цвета которых слоя пока нет (показываем плашку). */
  missing: string[];
  /** Мужской модели пока нет: показываем женскую. */
  genderFallback: boolean;
  /** Надетые вещи, которых нет в фото (сабо, шапочки...): видны только в 3D. */
  hidden: string[];
}

/** Какие файлы показать для образа. */
export function layerStack(look: Look): LayerStack {
  const missing: string[] = [];
  const pick = (slot: "bottom" | "top" | "coat") => {
    const w = look.slots[slot];
    if (!w) return null;
    const id = SKU_TO_LAYER[`${w.slug}.${w.color}`];
    const def = id ? byId.get(id) : undefined;
    if (!def) { missing.push(w.slug); return null; }
    return def;
  };
  const bottom = pick("bottom"), top = pick("top"), coat = pick("coat");
  return {
    bottom: bottom ? url(bottom.src) : null,
    top: top ? url(coat && top.src_under_coat ? top.src_under_coat : top.src) : null,
    coat: coat ? url(coat.src) : null,
    missing,
    genderFallback: look.gender === "m",
    hidden: Object.values(look.slots).flatMap((w) => (w && !PHOTO_SLUGS.has(w.slug) ? [w.slug] : [])),
  };
}

/** Все файлы слоёв: для предзагрузки. */
export const ALL_LAYER_URLS: string[] = MANIFEST.layers.flatMap((l) => [l.src, ...(l.src_under_coat ? [l.src_under_coat] : [])]).map(url);

/** Образ из ссылки: без 3D остаются только вещи, которые есть в фото. */
export function normalizeForPhotos(look: Look): Look {
  if (CONFIGURATOR_3D) return look;
  const slots = Object.fromEntries(Object.entries(look.slots).filter(([, w]) => w && PHOTO_SLUGS.has(w.slug)));
  return { ...look, slots };
}
