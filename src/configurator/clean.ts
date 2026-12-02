import index from "../../public/looks/clean/index.json";
import type { Look } from "./look";
import { spinKey } from "./spin";

/**
 * Чистые фото образов (tools/looks/clean.py): фото из слоёв, отретушированное в цельный студийный снимок.
 * Есть для сочетаний верх × брюки × халат; примерочная показывает его вместо стопки слоёв.
 */
const CLEAN = new Set((index as { v: number; keys: string[] }).keys);
const V = (index as { v: number }).v;

export function cleanPhoto(look: Look): { src: string; srcSet: string } | null {
  const key = spinKey(look);
  if (!key || !CLEAN.has(key)) return null;
  const src = `/looks/clean/${key}.webp?v=${V}`;
  return { src, srcSet: `/looks/clean/${key}-m.webp?v=${V} 448w, ${src} 896w` };
}
