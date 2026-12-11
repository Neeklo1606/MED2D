"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { COLORS, formatRub, type Product } from "@/catalog/data";
import { getField as t } from "@/content/registry";
import { emptyLook, toQuery, wear } from "@/configurator/look";
import { useCart, useToast } from "@/configurator/store";
import { Stepper } from "./Stepper";
import { DETAILS } from "@/catalog/details";
import ProductGallery from "./ProductGallery";
import SizeChart from "./SizeChart";


export default function ProductView({ p }: { p: Product }) {
  const [color, setColor] = useState(p.colors[0]);
  const [size, setSize] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [needSize, setNeedSize] = useState(false);
  const [chart, setChart] = useState(false);
  // мобильная панель «В корзину», пока основная кнопка вне экрана
  const buyRef = useRef<HTMLDivElement>(null);
  const [buyHidden, setBuyHidden] = useState(false);
  useEffect(() => {
    const el = buyRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setBuyHidden(!e.isIntersecting && e.boundingClientRect.top > 0));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const add = useCart((s) => s.add);
  const toast = useToast((s) => s.show);
  const look = p.model ? wear(emptyLook("f"), { slug: p.slug, color, size }) : emptyLook("f");

  const addToCart = () => {
    if (p.sizes.length && !size) {
      setNeedSize(true);
      toast(t("catalog.card.sizeMissing"));
      document.getElementById("size-group")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (p.priceRub === null) { toast(t("catalog.toast.pending")); return; }
    add(Array.from({ length: qty }, () => ({ slug: p.slug, color, size })));
    toast(t("catalog.toast.added"));
  };

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-8">
      {/* обычные фото товара, без 3D: 3D-примерка — в конфигураторе */}
      <ProductGallery p={p} color={color} className="h-[52svh] max-h-[560px] min-h-[340px] md:h-[560px] lg:sticky lg:top-4 lg:h-[min(680px,calc(100svh-32px))] lg:max-h-none lg:self-start" />

      <div className="mt-5 lg:mt-0">
        <h1 className="font-display text-[22px] font-black uppercase leading-[1.1] md:text-3xl">{p.title}</h1>
        <p className="mt-2 font-display text-2xl font-black tabular-nums" data-price>{p.priceRub === null ? <span className="text-base text-muted">{t("catalog.card.pricePending")}</span> : formatRub(p.priceRub)}</p>
        <p className="mt-3 text-[15px] leading-snug text-muted">{p.short}</p>
        {p.description && <p className="mt-3 whitespace-pre-line text-[15px] leading-snug" data-description>{p.description}</p>}

        <div className="mt-5 space-y-4 rounded-[var(--radius-lg)] bg-surface p-4">
          <div>
            <p className="text-sm text-muted">{t("catalog.card.color")}: <span className="font-semibold text-ink">{COLORS[color].name}</span></p>
            <div role="radiogroup" aria-label={t("catalog.card.color")} className="-mx-1.5 mt-1 flex flex-wrap">
              {p.colors.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={COLORS[c].name} onClick={() => setColor(c)} className="grid size-11 place-items-center rounded-full">
                  <span className={`size-8 rounded-full ${c === "white" || c === "silver" ? "border border-line" : ""} ${color === c ? "ring-2 ring-ink ring-offset-2" : ""}`} style={{ background: COLORS[c].hex }} />
                </button>
              ))}
            </div>
          </div>
          {p.sizes.length > 0 && (
            <div id="size-group" className="scroll-mt-24">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-muted">{t("catalog.card.size")}{size ? <>: <span className="font-semibold text-ink">{size}</span></> : ""}</p>
                <button type="button" onClick={() => setChart(true)} className="-my-3 flex min-h-11 items-center text-sm underline decoration-line underline-offset-[3px] hover:decoration-ink">{t("catalog.card.sizeChart")}</button>
              </div>
              <div role="radiogroup" aria-label={t("catalog.card.size")} className="mt-2 flex flex-wrap gap-1.5">
                {p.sizes.map((s) => (
                  <button key={s} type="button" role="radio" aria-checked={size === s} onClick={() => { setSize(s); setNeedSize(false); }}
                    className={`grid min-h-11 min-w-11 place-items-center rounded-full px-2.5 text-sm font-semibold tabular-nums ${size === s ? "bg-ink text-white" : needSize ? "border border-red-600/60" : "border border-line hover:border-ink/30"}`}>{s}</button>
                ))}
              </div>
              {needSize && <p role="alert" className="mt-1.5 text-sm font-semibold text-red-700">{t("catalog.card.sizeMissing")}</p>}
            </div>
          )}
          <div ref={buyRef} className="flex items-center gap-3">
            <Stepper value={qty} onChange={setQty} label="Количество" />
            <button type="button" onClick={addToCart} className="press flex min-h-12 flex-1 items-center justify-center rounded-full bg-accent text-base font-semibold text-white">{t("product.buy.add")}</button>
          </div>
          {p.model && (
            <Link href={`/catalog?${toQuery(look)}`} className="press flex min-h-12 items-center justify-center rounded-full border border-ink text-sm font-semibold">{t("product.buy.tryOn")}</Link>
          )}
        </div>

        {DETAILS[p.slug] && (
          <section className="mt-5 rounded-[var(--radius-lg)] bg-surface p-4" aria-labelledby="about-title">
            <h2 id="about-title" className="font-display text-sm uppercase">{t("product.info.about")}</h2>
            <p className="mt-2 text-[15px] leading-relaxed text-ink/85">{DETAILS[p.slug].description}</p>
          </section>
        )}
        <dl className="mt-3 divide-y divide-line rounded-[var(--radius-lg)] bg-surface px-4 text-sm">
          {(DETAILS[p.slug]?.specs ?? []).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 py-3">
              <dt className="text-muted">{k}</dt>
              <dd className="text-right">{v}</dd>
            </div>
          ))}
          {([
            ["product.info.composition", p.composition || DETAILS[p.slug]?.composition],
            ["product.info.care", p.care || DETAILS[p.slug]?.care],
            ["product.info.manufacturer", p.manufacturer],
            ["product.info.country", p.country],
          ] as const).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 py-3">
              <dt className="text-muted">{t(k)}</dt>
              <dd className="whitespace-pre-line text-right" data-info={k.split(".").pop()}>{v || t("product.info.pending")}</dd>
            </div>
          ))}
        </dl>
      </div>
      {buyHidden && (
        <div className="fade-up fixed inset-x-3 z-40 mx-auto flex max-w-[560px] items-center gap-3 rounded-full bg-surface py-1.5 pl-5 pr-1.5 shadow-[0_8px_24px_rgb(0_0_0/0.14)] ring-1 ring-line lg:hidden" style={{ bottom: "max(12px, env(safe-area-inset-bottom, 0px))" }}>
          <span className="min-w-0 flex-1 truncate font-display text-[13px] tabular-nums min-[360px]:text-[15px]">{p.priceRub === null ? t("catalog.card.pricePending") : formatRub(p.priceRub)}</span>
          <button type="button" onClick={addToCart} className="min-h-11 shrink-0 rounded-full bg-accent px-4 text-[15px] font-semibold text-white min-[360px]:px-6">{t("product.buy.add")}</button>
        </div>
      )}
      {chart && <SizeChart sizes={p.sizes} onClose={() => setChart(false)} />}
    </div>
  );
}
