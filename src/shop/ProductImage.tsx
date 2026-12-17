import { COLORS, type Product } from "@/catalog/data";
import manifest from "../../public/products/manifest.json";

/** Фото товаров (tools/products/build.sh): вид -> цвета, файлы /products/<slug>/<view>-<color>.webp */
export const PRODUCT_PHOTOS = manifest as Record<string, Record<string, string[]>>;
/** Порядок кадров в галерее: основной, сзади, сбоку, остальные ракурсы, деталь крупно в конце. */
const VIEW_ORDER = ["front", "main", "back", "side", "top", "open", "flat", "sole", "lid", "detail"];

/** Виды товара в порядке показа (спереди / основной, затем сзади). */
export function productViews(slug: string): string[] {
  const v = PRODUCT_PHOTOS[slug];
  const rank = (x: string) => (VIEW_ORDER.includes(x) ? VIEW_ORDER.indexOf(x) : VIEW_ORDER.length);
  return v ? Object.keys(v).sort((a, b) => rank(a) - rank(b)) : [];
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
 * Фото товара для OpenGraph, микроразметки и sitemap: загруженные в админке, затем студийные
 * в основном цвете (все виды), иначе старая общая картинка. Размеры известны только у студийных (1600 px).
 */
export function productImages(p: Pick<Product, "slug" | "colors" | "photos">): { url: string; width?: number; height?: number }[] {
  const out: { url: string; width?: number; height?: number }[] = (p.photos ?? []).map((ph) => ({ url: ph.url }));
  for (const v of productViews(p.slug)) {
    const src = productPhoto(p.slug, p.colors[0] ?? "", v);
    if (src) out.push({ url: src, width: 1600, height: 1600 });
  }
  if (!out.length) out.push({ url: `/products/${p.slug}.webp` });
  return out;
}

/**
 * Студийное фото товара в выбранном цвете. Белый фон снимка растворяется в фоне карточки (multiply).
 * Нет фото в манифесте: старая схема с маской и перекраской.
 */
/** Ширина показа большого фото в галерее карточки (поля inset-5 / md:inset-8, высота галереи 52svh-680 px). */
const LARGE_SIZES = "(min-width: 1024px) 620px, (min-width: 768px) 500px, calc(100vw - 80px)";

export default function ProductImage({ slug, color, view, className = "", alt = "", large = false, priority = false }: { slug: string; color: string; view?: string; className?: string; alt?: string; large?: boolean; priority?: boolean }) {
  const src = productPhoto(slug, color, view, !large);
  // большое фото: 600 px для телефонов с плотностью до ~1.8, 1600 px для остальных (раньше всем 1600 px)
  const srcSet = large && src ? `${src.replace(/\.webp$/, "-sm.webp")} 600w, ${src} 1600w` : undefined;
  const pos = /\babsolute\b/.test(className) ? "" : "relative ";
  if (src) {
    return (
      <div className={`${pos}${className}`} role={alt ? "img" : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={src} src={src} srcSet={srcSet} sizes={srcSet ? LARGE_SIZES : undefined} width={large ? 1600 : 600} height={large ? 1600 : 600} alt="" draggable={false}
          loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : undefined} decoding={priority ? undefined : "async"} className="absolute inset-0 h-full w-full object-contain mix-blend-multiply" />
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
