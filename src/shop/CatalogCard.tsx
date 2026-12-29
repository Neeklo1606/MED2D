"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { COLORS, formatRub, type Product } from "@/catalog/data";
import { COLLECTION, inCollection, itemMotto, itemTitle } from "@/catalog/naming";
import { priceFor } from "@/catalog/variants";
import { getField as t } from "@/content/registry";
import { SPIN, canTryOn } from "@/configurator/looks";
import { emptyLook, toQuery, wear } from "@/configurator/look";
import { keepSize, useLook, useToast } from "@/configurator/store";
import { radioKeys, radioTab } from "@/lib/radio";
import productSpin from "../../public/products/spin.json";
import ProductImage from "./ProductImage";
import { lookSpinKey } from "./ProductGallery";

const PRODUCT_SPIN = productSpin as Record<string, Record<string, number>>;
const pad2 = (i: number) => String(i).padStart(2, "0");
/** Кадров в превью обзора на карточке (равномерно по кругу). */
const PREVIEW = 18;
const FRAME_MS = 70;

/** Кадры обзора 360 для превью: вещь сама по себе (сабо, уборы…) или одежда на модели. */
function spinFrames(p: Product, color: string): { urls: string[]; onModel: boolean } | null {
  const ps = PRODUCT_SPIN[p.slug]?.[color];
  if (ps) return { urls: Array.from({ length: PREVIEW }, (_, k) => `/products/${p.slug}/spin/${color}/${pad2(Math.round((k * ps) / PREVIEW) % ps)}.webp?v=${ps}`), onModel: false };
  const lk = lookSpinKey(p.slug, color);
  const n = lk ? SPIN[lk] : 0;
  if (lk && n) return { urls: Array.from({ length: PREVIEW }, (_, k) => `/looks/spin/${lk}/${pad2(Math.round((k * n) / PREVIEW) % n)}.webp?v=${n}`), onModel: true };
  return null;
}

/**
 * Карточка каталога. Вся плитка — ссылка (растянутый `<Link>`), поверх неё кнопки цвета, 360 и «Примерить» (z-10).
 * - Цвет меняется сразу: фото в этом цвете, ссылка ведёт в карточку с `?color=`.
 * - Наведение мышью (или кнопка 360° на телефоне) — превью обзора: 18 кадров по кругу, смена `src` через ref,
 *   без перерисовки React. Кадры грузятся только при первом наведении.
 * - «Примерить»: в примерочной надевает вещь на модель и поднимает к ней; на других страницах ведёт в примерочную.
 */
export default function CatalogCard({ p, tryOn = "link", priority = false, color: initial }: { p: Product; tryOn?: "store" | "link"; priority?: boolean; color?: string }) {
  const [color, setColor] = useState(initial ?? p.colors[0]);
  const [playing, setPlaying] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  const timer = useRef(0);
  const spin = spinFrames(p, color);
  const price = priceFor(p, color, null);
  const toast = useToast((s) => s.show);
  const tryable = canTryOn(p);
  const href = `/product/${p.slug}${color !== p.colors[0] ? `?color=${color}` : ""}`;

  useEffect(() => {
    if (!playing || !spin) return;
    const img = imgRef.current;
    if (!img) return;
    let alive = true;
    let k = 0;
    const loaded: HTMLImageElement[] = [];
    // кадры по порядку; показываем следующий, только когда он раскодирован
    spin.urls.forEach((u, i) => { const im = new Image(); im.decoding = "async"; im.src = u; im.decode().then(() => { loaded[i] = im; }, () => {}); });
    let last = 0;
    const tick = (now: number) => {
      if (!alive) return;
      if (now - last >= FRAME_MS) {
        const next = (k + 1) % spin.urls.length;
        if (loaded[next]) { k = next; img.src = loaded[next].src; last = now; }
      }
      timer.current = requestAnimationFrame(tick);
    };
    timer.current = requestAnimationFrame(tick);
    return () => { alive = false; cancelAnimationFrame(timer.current); };
    // spin.urls зависит от color: перезапуск при смене цвета
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, color]);

  const onTry = () => {
    if (tryOn === "link") return;
    const s = useLook.getState();
    s.setLook(wear(s.look, { slug: p.slug, color, size: keepSize(p, color, s.picks[p.slug]?.size ?? null) }));
    toast(t("catalog.grid.tryOnDone"));
    window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };

  return (
    <article className="press-card group relative flex h-full flex-col rounded-[var(--radius-card)] border border-line bg-card p-2 transition-[border-color] duration-200 hover:border-ink/25 min-[360px]:p-3 md:p-4"
      onPointerEnter={(e) => { if (e.pointerType === "mouse" && spin) setPlaying(true); }}
      onPointerLeave={(e) => { if (e.pointerType === "mouse") setPlaying(false); }}>
      <div className="press-target relative aspect-square overflow-hidden rounded-[12px] bg-bg" aria-hidden>
        <ProductImage slug={p.slug} color={color} priority={priority} className={`absolute inset-3 transition-opacity duration-150 ${playing ? "opacity-0" : "opacity-100"}`} />
        {/* превью 360: поверх фото, появляется только во время проигрывания */}
        {spin && (
          // eslint-disable-next-line @next/next/no-img-element
          <img ref={imgRef} src={playing ? spin.urls[0] : undefined} alt="" draggable={false} decoding="async"
            className={`absolute inset-0 size-full mix-blend-multiply transition-opacity duration-150 ${spin.onModel ? "object-contain object-bottom pt-2" : "object-contain p-3"} ${playing ? "opacity-100" : "opacity-0"}`} />
        )}
      </div>
      <h3 className="mt-3 break-words text-[13px] font-semibold leading-[1.25] md:text-[15px]">
        <Link href={href} className="after:absolute after:inset-0 after:rounded-[var(--radius-card)] after:content-['']">{itemTitle(p, color)}</Link>
      </h3>
      {/* подпись-перевод: на телефоне место под две строки, чтобы смена цвета не двигала кнопки */}
      {itemMotto(p.slug, color) && <p className="mt-0.5 min-h-[2lh] text-[11px] md:min-h-0 leading-[1.3] text-muted md:text-xs" data-motto>{itemMotto(p.slug, color)}</p>}
      {inCollection(p.slug) && <p className="mt-0.5 text-xs font-light text-muted" data-collection>{COLLECTION.line}</p>}
      <p className="mt-1 text-sm font-semibold tabular-nums">{price.rub === null ? <span className="font-normal text-muted">{price.state === "soldout" ? t("product.buy.soldOut") : t("catalog.card.pricePending")}</span> : `${price.from ? `${t("product.buy.from")} ` : ""}${formatRub(price.rub)}`}</p>
      <div className="mt-auto flex items-center gap-1 pt-2">
        <div role="radiogroup" aria-label={`${t("catalog.grid.colorOf")}: ${itemTitle(p, color)}`} onKeyDown={radioKeys} className="relative z-10 -ml-1 flex flex-wrap min-[400px]:-ml-1.5">
          {p.colors.map((c) => (
            <button key={c} type="button" role="radio" tabIndex={radioTab(c, color, p.colors)} aria-checked={color === c} aria-label={COLORS[c]?.name ?? c} onClick={() => setColor(c)}
              className="grid size-6 place-items-center rounded-full min-[400px]:size-8 lg:size-9">
              <span className={`size-4 rounded-full transition-transform duration-150 md:size-[18px] ${c === "white" || c === "silver" ? "border border-ink/20" : ""} ${color === c ? "scale-110 ring-[1.5px] ring-ink ring-offset-2 ring-offset-card" : ""}`} style={{ background: COLORS[c]?.hex }} />
            </button>
          ))}
        </div>
      </div>
      {/* кнопки поверх фото: 360 и «Примерить» */}
      <div className="absolute left-3.5 right-3.5 top-3.5 z-10 flex items-start justify-between gap-2 min-[360px]:left-4.5 min-[360px]:right-4.5 min-[360px]:top-4.5 md:left-6 md:right-6 md:top-6">
        {spin ? (
          <button type="button" aria-pressed={playing} aria-label={t("catalog.grid.spinPlay")} onClick={() => setPlaying((x) => !x)}
            className={`press -m-1.5 grid min-h-11 min-w-11 place-items-center p-1.5`}>
            <span className={`rounded-full px-2 py-[3px] text-[11px] font-semibold tabular-nums ${playing ? "bg-ink text-white" : "bg-white/90 text-ink"}`}>{t("catalog.grid.spinBadge")}</span>
          </button>
        ) : <span />}
        {tryable && (tryOn === "store" ? (
          <button type="button" onClick={onTry} className="press -m-1.5 grid min-h-11 place-items-center p-1.5 opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100">
            <span className="rounded-full bg-ink px-2.5 py-[3px] text-[11px] font-semibold text-white">{t("catalog.card.tryOn")}</span>
          </button>
        ) : (
          <Link href={`/catalog?${toQuery(wear(emptyLook("f"), { slug: p.slug, color, size: null }))}`} className="press -m-1.5 grid min-h-11 place-items-center p-1.5 opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100">
            <span className="rounded-full bg-ink px-2.5 py-[3px] text-[11px] font-semibold text-white">{t("catalog.card.tryOn")}</span>
          </Link>
        ))}
      </div>
    </article>
  );
}
