import { COLORS } from "@/catalog/data";
import photos from "../../public/products/photo/index.json";

/** Вещи с фото на модели (tools/products/photo_thumbs.py): `<slug>-<color>`. */
const PHOTO = new Set<string>(photos);
export const hasProductPhoto = (slug: string, color: string) => PHOTO.has(`${slug}-${color}`);

/**
 * Фото товара в выбранном цвете.
 * Вещи из примерочной: фото на модели `/products/photo/<slug>-<color>.webp` (кадр по вещи, 640x640).
 * Остальные (сабо, шапочки, аксессуары) — рендер `/products/<slug>.webp`, цвет через mask-image + multiply.
 */
export default function ProductImage({ slug, color, className = "", alt = "" }: { slug: string; color: string; className?: string; alt?: string }) {
  // позиция из className (absolute в галерее), иначе relative: оба класса сразу — побеждает случайный
  const pos = /\babsolute\b/.test(className) ? "" : "relative";
  if (hasProductPhoto(slug, color)) {
    return (
      <div className={`${pos} overflow-hidden ${className}`} role={alt ? "img" : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/products/photo/${slug}-${color}.webp`} alt="" draggable={false} loading="lazy" decoding="async" width={640} height={640}
          data-product-photo className="absolute inset-0 h-full w-full object-cover" />
      </div>
    );
  }
  const hex = COLORS[color]?.hex ?? "#ffffff";
  const mask = `url(/products/${slug}-mask.webp)`;
  return (
    <div className={`${pos} isolate ${className}`} role={alt ? "img" : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/products/${slug}.webp`} alt="" draggable={false} loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-contain" />
      <div
        className="absolute inset-0 transition-[background-color] duration-200 motion-reduce:transition-none"
        style={{ backgroundColor: hex, mixBlendMode: "multiply", WebkitMaskImage: mask, maskImage: mask, WebkitMaskSize: "contain", maskSize: "contain", WebkitMaskRepeat: "no-repeat", maskRepeat: "no-repeat", WebkitMaskPosition: "center", maskPosition: "center" }}
      />
    </div>
  );
}
