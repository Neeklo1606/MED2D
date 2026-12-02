"use client";
import { useRef, useState } from "react";
import { COLORS, type Product } from "@/catalog/data";
import { getField as t } from "@/content/registry";
import type { Look } from "@/configurator/look";
import { cleanPhoto } from "@/configurator/clean";
import { BASE_SRC, BASE_SRCSET, layerStack } from "@/configurator/looks";
import ProductImage, { hasProductPhoto } from "./ProductImage";

type Slide = { key: string; label: string; node: React.ReactNode };

/** Вещь на фото-модели примерочной: база + слой вещи (те же файлы, что в конфигураторе). */
function OnModel({ slug, color, slot }: { slug: string; color: string; slot: Product["slot"] }) {
  const look: Look = { gender: "f", slots: { [slot]: { slug, color, size: null } } };
  const st = layerStack(look);
  const layer = st.bottom ?? st.top ?? st.coat;
  if (!layer) return null;
  const img = "absolute inset-0 h-full w-full object-contain";
  const clean = cleanPhoto(look);
  if (clean) {
    return (
      <div className="absolute inset-0 bg-[#e9e9e7]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={clean.src} srcSet={clean.srcSet} sizes="(min-width: 1024px) 560px, 100vw" alt="" draggable={false} loading="lazy" className={img} />
      </div>
    );
  }
  return (
    <div className="absolute inset-0 bg-[#e9e9e7]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={BASE_SRC} srcSet={BASE_SRCSET} sizes="(min-width: 1024px) 560px, 100vw" alt="" draggable={false} className={img} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={layer} alt="" draggable={false} loading="lazy" className={img} />
    </div>
  );
}

/** Галерея карточки товара: фото вещи на модели (крупно и целиком). Листается пальцем, точки и стрелки внизу. */
export default function ProductGallery({ p, color, className = "" }: { p: Product; color: string; className?: string }) {
  const photo = hasProductPhoto(p.slug, color);
  const onModel = layerStack({ gender: "f", slots: { [p.slot]: { slug: p.slug, color, size: null } } });
  const hasLayer = !!(onModel.bottom ?? onModel.top ?? onModel.coat);
  const part = photo;
  const name = `${p.title}, ${COLORS[color]?.name}`;
  const slides: Slide[] = [
    { key: "item", label: t("product.gallery.item"), node: <ProductImage slug={p.slug} color={color} className={photo ? "absolute inset-0" : "absolute inset-6"} /> },
    ...(hasLayer ? [{ key: "model", label: t("product.gallery.onModel"), node: <OnModel slug={p.slug} color={color} slot={p.slot} /> }] : []),
  ];
  const rail = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const go = (n: number) => {
    const el = rail.current;
    if (!el) return;
    const k = Math.max(0, Math.min(slides.length - 1, n));
    el.scrollTo({ left: k * el.clientWidth, behavior: "smooth" });
  };
  return (
    <div className={`relative overflow-hidden rounded-[16px] bg-[#ededed] ${className}`} role="region" aria-roledescription="галерея" aria-label={name}>
      <div ref={rail} className="no-scrollbar flex h-full snap-x snap-mandatory overflow-x-auto"
        onScroll={(e) => setI(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
        {slides.map((s, n) => (
          <figure key={s.key} className="relative h-full w-full shrink-0 snap-center" aria-label={`${s.label} (${n + 1} из ${slides.length})`}>
            {s.node}
          </figure>
        ))}
      </div>
      {!part && <p className="pointer-events-none absolute left-3 top-3 rounded-full bg-white/90 px-3 py-1.5 text-[11.5px] text-muted">{t("product.gallery.pending")}</p>}
      {slides.length > 1 && (
        <div className="absolute inset-x-0 bottom-3 flex items-center justify-center gap-3">
          <button type="button" onClick={() => go(i - 1)} disabled={i === 0} aria-label={t("product.gallery.prev")} className="relative grid size-8 place-items-center rounded-full bg-white/90 shadow-sm disabled:opacity-40 after:absolute after:-inset-1.5">‹</button>
          <div className="flex gap-1.5" aria-hidden>
            {slides.map((s, n) => <span key={s.key} className={`h-1.5 rounded-full transition-all ${n === i ? "w-5 bg-ink" : "w-1.5 bg-ink/25"}`} />)}
          </div>
          <button type="button" onClick={() => go(i + 1)} disabled={i === slides.length - 1} aria-label={t("product.gallery.next")} className="relative grid size-8 place-items-center rounded-full bg-white/90 shadow-sm disabled:opacity-40 after:absolute after:-inset-1.5">›</button>
        </div>
      )}
      <p className="sr-only" aria-live="polite">{slides[i]?.label}</p>
    </div>
  );
}
