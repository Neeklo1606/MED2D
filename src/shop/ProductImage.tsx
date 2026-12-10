import { COLORS } from "@/catalog/data";
import manifest from "../../public/products/manifest.json";

/** Фото товаров (tools/products/build.sh): вид -> цвета, файлы /products/<slug>/<view>-<color>.webp */
export const PRODUCT_PHOTOS = manifest as Record<string, Record<string, string[]>>;
const VIEW_ORDER = ["front", "main", "back"];

/** Виды товара в порядке показа (спереди / основной, затем сзади). */
export function productViews(slug: string): string[] {
  const v = PRODUCT_PHOTOS[slug];
  return v ? Object.keys(v).sort((a, b) => VIEW_ORDER.indexOf(a) - VIEW_ORDER.indexOf(b)) : [];
}

/** Адрес фото товара в цвете; если этого цвета нет, первый доступный. */
export function productPhoto(slug: string, color: string, view?: string, small = false): string | null {
  const views = PRODUCT_PHOTOS[slug];
  if (!views) return null;
  const v = view && views[view] ? view : productViews(slug)[0];
  const colors = views[v];
  const c = colors.includes(color) ? color : colors[0];
  return `/products/${slug}/${v}-${c}${small ? "-sm" : ""}.webp`;
}

/**
 * Студийное фото товара в выбранном цвете. Белый фон снимка растворяется в фоне карточки (multiply).
 * Нет фото в манифесте: старая схема с маской и перекраской.
 */
export default function ProductImage({ slug, color, view, className = "", alt = "", large = false }: { slug: string; color: string; view?: string; className?: string; alt?: string; large?: boolean }) {
  const src = productPhoto(slug, color, view, !large);
  const pos = /\babsolute\b/.test(className) ? "" : "relative ";
  if (src) {
    return (
      <div className={`${pos}${className}`} role={alt ? "img" : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={src} src={src} alt="" draggable={false} loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-contain mix-blend-multiply" />
      </div>
    );
  }
  const hex = COLORS[color]?.hex ?? "#ffffff";
  const mask = `url(/products/${slug}-mask.webp)`;
  return (
    <div className={`${pos}isolate ${className}`} role={alt ? "img" : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/products/${slug}.webp`} alt="" draggable={false} loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-contain" />
      <div
        className="absolute inset-0"
        style={{ backgroundColor: hex, mixBlendMode: "multiply", WebkitMaskImage: mask, maskImage: mask, WebkitMaskSize: "contain", maskSize: "contain", WebkitMaskRepeat: "no-repeat", maskRepeat: "no-repeat", WebkitMaskPosition: "center", maskPosition: "center" }}
      />
    </div>
  );
}
