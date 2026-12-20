import type { Gender } from "@/catalog/data";
import { emptyLook, wear, type Look, type LookSlot } from "@/configurator/look";
import data from "./lookbook-data.json";

/** Поля кадра, срезанные у фигур лукбука (tools/looks/lookbook.mjs). */
export const CROP = [0.2, 0.8] as const;

export interface LookItem { slot: LookSlot; slug: string; color: string; href: string }
export interface LookbookLook { id: string; frame: string; items: LookItem[]; look: Look }

/** Образы главной: вещи идут сверху вниз, как на модели. */
export const LOOKS: LookbookLook[] = data.map((l) => {
  const items = Object.entries(l.items as Partial<Record<LookSlot, string>>).map(([slot, v]) => {
    const [slug, color] = v.split(".");
    return { slot: slot as LookSlot, slug, color, href: `/product/${slug}?color=${color}` };
  });
  return { id: l.id, frame: l.frame, items, look: items.reduce((a, i) => wear(a, { slug: i.slug, color: i.color, size: null }), emptyLook(l.g as Gender)) };
});
