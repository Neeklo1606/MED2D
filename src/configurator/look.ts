import { bySlug, type Gender, type Product, type Slot } from "@/catalog/data";
import { priceFor } from "@/catalog/variants";

/**
 * Слоты образа. У аксессуаров каталога свои места на модели: шнурок на шее, шопер в одной руке,
 * кружка в другой, поэтому их можно надеть все вместе.
 */
export type LookSlot = Exclude<Slot, "accessory"> | "neck" | "hand" | "cup";
export const lookSlot = (p: Pick<Product, "slot" | "slug">): LookSlot =>
  p.slot === "accessory" ? (p.slug === "lanyard" ? "neck" : p.slug === "mug" ? "cup" : "hand") : p.slot;
export const SLOT_ORDER: LookSlot[] = ["feet", "bottom", "top", "coat", "neck", "head", "hand", "cup"];

export interface Worn { slug: string; color: string; size: string | null }
export interface Look { gender: Gender; slots: Partial<Record<LookSlot, Worn>> }

export const emptyLook = (gender: Gender = "f"): Look => ({ gender, slots: {} });

/** Надеть вещь: одна вещь на слот, новая заменяет старую. */
export function wear(look: Look, w: Worn): Look {
  const p = bySlug.get(w.slug);
  if (!p) return look;
  return { ...look, slots: { ...look.slots, [lookSlot(p)]: w } };
}

export function takeOff(look: Look, slot: LookSlot): Look {
  const slots = { ...look.slots };
  delete slots[slot];
  return { ...look, slots };
}

export const clearLook = (look: Look): Look => ({ gender: look.gender, slots: {} });

export function wornList(look: Look): { slot: LookSlot; worn: Worn; product: Product }[] {
  return SLOT_ORDER.flatMap((slot) => {
    const worn = look.slots[slot];
    const product = worn && bySlug.get(worn.slug);
    return worn && product ? [{ slot, worn, product }] : [];
  });
}

/** Сумма образа по ценам выбранных вариантов (цвет и размер), как в корзине. from: где-то цена «от …». */
export function total(look: Look): { rub: number; from: boolean } {
  return wornList(look).reduce<{ rub: number; from: boolean }>((s, x) => {
    const p = priceFor(x.product, x.worn.color, x.worn.size);
    return { rub: s.rub + (p.rub ?? 0), from: s.from || p.from };
  }, { rub: 0, from: false });
}

/** Вещи, которым нужен размер, но он не выбран. */
export function missingSizes(look: Look): LookSlot[] {
  return wornList(look).filter((x) => x.product.sizes.length > 0 && !x.worn.size).map((x) => x.slot);
}

/** ?g=f&top=anorak.pink.M&bottom=joggers.pink */
export function toQuery(look: Look): string {
  const q = new URLSearchParams({ g: look.gender });
  for (const { slot, worn } of wornList(look)) {
    q.set(slot, [worn.slug, worn.color, worn.size].filter(Boolean).join("."));
  }
  return q.toString();
}

/** Неверные части молча отбрасываются. */
export function fromQuery(search: string): Look {
  const q = new URLSearchParams(search);
  let look = emptyLook(q.get("g") === "m" ? "m" : "f");
  for (const slot of SLOT_ORDER) {
    const raw = q.get(slot);
    if (!raw) continue;
    const [slug, color, size] = raw.split(".");
    const p = bySlug.get(slug);
    // в старых ссылках кружка стояла в слоте hand
    if (!p || (lookSlot(p) !== slot && !(slot === "hand" && slug === "mug")) || !p.colors.includes(color)) continue;
    look = wear(look, { slug, color, size: size && p.sizes.includes(size) ? size : null });
  }
  return look;
}
