"use client";
import { useRef, useState } from "react";
import { COLORS, type Product } from "@/catalog/data";
import { getField as t } from "@/content/registry";
import { suitColorOf } from "@/configurator/looks";
import ProductImage, { productViews } from "./ProductImage";

type Slide = { key: string; label: string; node: React.ReactNode };

/** Кадр примерочной (public/looks) целиком: вещь на модели. */
function LookShot({ frameKey }: { frameKey: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/looks/${frameKey}-m.webp`} alt="" loading="lazy" decoding="async" draggable={false} className="absolute inset-0 h-full w-full object-contain object-bottom pt-3 mix-blend-multiply" />
  );
}

/** Галерея карточки товара: студийные фото в выбранном цвете (спереди, сзади), затем на моделях Ж и М. */
export default function ProductGallery({ p, color, className = "" }: { p: Product; color: string; className?: string }) {
  const name = `${p.title}, ${COLORS[color]?.name}`;
  const label = (v: string) => (v === "back" ? t("product.gallery.back") : v === "front" ? t("product.gallery.front") : t("product.gallery.item"));
  const views = productViews(p.slug);
  const hasUploaded = (p.photos ?? []).some((ph) => !ph.color || ph.color === color);
  const slides: Slide[] = views.length
    ? views.map((v, n) => ({ key: v, label: label(v), node: <ProductImage slug={p.slug} color={color} view={v} large priority={n === 0 && !hasUploaded} className="absolute inset-5 md:inset-8" /> }))
    : [{ key: "item", label: t("product.gallery.item"), node: <ProductImage slug={p.slug} color={color} className="absolute inset-6" /> }];
  // на модели: костюм в цвете вещи; халат поверх тёмно-синего костюма
  const suit = p.slug === "halat" ? "navy" : p.slug === "anorak" || p.slug === "joggers" ? suitColorOf(color) : null;
  if (suit) {
    const coat = p.slug === "halat" ? "coat" : "nocoat";
    slides.push(
      { key: "model-f", label: `${t("product.gallery.onModel")}: Ж`, node: <LookShot frameKey={`f_front_${suit}_${coat}`} /> },
      { key: "model-m", label: `${t("product.gallery.onModel")}: М`, node: <LookShot frameKey={`m_front_${suit}_${coat}`} /> },
      { key: "model-back", label: `${t("product.gallery.onModel")}, ${t("product.gallery.back").toLowerCase()}`, node: <LookShot frameKey={`m_back_${suit}_${coat}`} /> },
    );
  }
  // фото из админки идут первыми: сначала снятые в выбранном цвете, затем общие
  const uploaded = (p.photos ?? []).filter((ph) => !ph.color || ph.color === color);
  if (uploaded.length) {
    slides.unshift(...uploaded.map((ph, n) => ({
      key: `photo-${n}-${ph.url}`, label: ph.alt || name,
      // eslint-disable-next-line @next/next/no-img-element
      node: <img src={ph.url} alt={ph.alt || name} className="absolute inset-0 size-full object-cover" loading={n ? "lazy" : "eager"} fetchPriority={n ? undefined : "high"} />,
    })));
  }
  const rail = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const go = (n: number) => {
    const el = rail.current;
    if (!el) return;
    const k = Math.max(0, Math.min(slides.length - 1, n));
    el.scrollTo({ left: k * el.clientWidth, behavior: "smooth" });
  };
  return (
    <div className={`relative overflow-hidden rounded-[16px] bg-[#f1f1f0] ${className}`} role="region" aria-roledescription="галерея" aria-label={name}>
      <div ref={rail} className="no-scrollbar flex h-full snap-x snap-mandatory overflow-x-auto"
        onScroll={(e) => setI(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
        {slides.map((s, n) => (
          <figure key={s.key} className="relative h-full w-full shrink-0 snap-center" aria-label={`${s.label} (${n + 1} из ${slides.length})`}>
            {s.node}
          </figure>
        ))}
      </div>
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
