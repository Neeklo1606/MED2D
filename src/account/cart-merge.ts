export interface Line { slug: string; color: string; size: string | null; qty: number }

/** Складывает строки в корзину: одинаковые товар, цвет и размер суммируются (не больше 20 шт.). */
export function mergeCart<T extends Line>(items: T[], add: Line[]): Line[] {
  const out: Line[] = items.map((i) => ({ slug: i.slug, color: i.color, size: i.size, qty: i.qty }));
  for (const a of add) {
    const hit = out.find((x) => x.slug === a.slug && x.color === a.color && x.size === a.size);
    if (hit) hit.qty = Math.min(20, hit.qty + a.qty);
    else out.push({ slug: a.slug, color: a.color, size: a.size, qty: Math.min(20, Math.max(1, a.qty)) });
  }
  return out;
}
