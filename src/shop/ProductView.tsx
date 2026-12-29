"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { COLORS, formatRub, type Product } from "@/catalog/data";
import { COLLECTION, inCollection, itemMotto, itemTitle } from "@/catalog/naming";
import { getField as t } from "@/content/registry";
import { emptyLook, toQuery, wear } from "@/configurator/look";
import { useCart, useToast } from "@/configurator/store";
import { mergeCart } from "@/account/cart-merge";
import { priceFor, sizesFor } from "@/catalog/variants";
import { radioKeys, radioTab } from "@/lib/radio";
import { useCartHydrated } from "./hooks";
import { Stepper } from "./Stepper";
import AskDialog from "./AskDialog";
import ProductGallery from "./ProductGallery";
import SizeChart, { sizeRows } from "./SizeChart";

export default function ProductView({ p }: { p: Product }) {
  const [color, setColorState] = useState(p.colors[0]);
  const [size, setSize] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [needSize, setNeedSize] = useState(false);
  const [chart, setChart] = useState(false);
  const [ask, setAsk] = useState(false);
  const sizes = sizesFor(p, color);
  const hasSizes = sizes.length > 0;
  const price = priceFor(p, color, size);
  const buyable = price.state === "ok";
  // в другом цвете выбранного размера может не быть: не оставляем невозможное сочетание
  const setColor = (c: string) => {
    setColorState(c);
    if (size && !sizesFor(p, c).some((s) => s.size === size && s.ok)) setSize(null);
    setQty((q) => Math.min(q, Math.max(1, priceFor(p, c, null).max)));
  };
  const pickSize = (s: string) => {
    setSize(s);
    setNeedSize(false);
    setQty((q) => Math.min(q, Math.max(1, priceFor(p, color, s).max)));
  };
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
  // цвет из адреса (?color=), с которым пришли из каталога
  useEffect(() => {
    const c = new URLSearchParams(window.location.search).get("color");
    if (c && p.colors.includes(c)) setColorState(c); // eslint-disable-line react-hooks/set-state-in-effect
  }, [p.colors]);
  const hydrated = useCartHydrated();
  const inCart = useCart((s) => s.items.filter((i) => i.slug === p.slug && i.color === color && (!hasSizes || i.size === size)).reduce((n, i) => n + i.qty, 0));
  const toast = useToast((s) => s.show);
  const look = p.model ? wear(emptyLook("f"), { slug: p.slug, color, size }) : emptyLook("f");

  const addToCart = () => {
    if (!buyable) { setAsk(true); return; }
    if (hasSizes && !size) {
      setNeedSize(true);
      toast(t("catalog.card.sizeMissing"));
      document.getElementById("size-group")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (inCart >= price.max) { toast(t("product.buy.max")); return; }
    // не больше предела одной позиции (20 шт. или остаток): иначе корзина не пересчитается на сервере
    useCart.setState((s) => ({ items: mergeCart(s.items, [{ slug: p.slug, color, size, qty: Math.min(qty, price.max - inCart) }]) }));
    toast(t("catalog.toast.added"));
  };

  const priceText = price.state === "soldout" ? t("product.buy.soldOut") : price.rub === null ? t("catalog.card.pricePending") : `${price.from ? `${t("product.buy.from")} ` : ""}${formatRub(price.rub)}`;
  const buyLabel = buyable ? t("product.buy.add") : price.state === "soldout" ? t("product.buy.askStock") : t("product.buy.askPrice");
  const question = `${price.state === "soldout" ? "Когда появится" : "Сколько стоит"}: ${[itemTitle(p, color), COLORS[color]?.name, size].filter(Boolean).join(", ")}${qty > 1 ? `, ${qty} шт.` : ""}?`;

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-8">
      {/* обычные фото товара, без 3D: 3D-примерка — в конфигураторе */}
      <ProductGallery p={p} color={color} className="h-[52svh] max-h-[560px] min-h-[340px] md:h-[560px] lg:sticky lg:top-4 lg:h-[min(680px,calc(100svh-32px))] lg:max-h-none lg:self-start" />

      <div className="mt-5 lg:mt-0">
        <h1 className={`font-display text-[22px] font-black uppercase leading-[1.1] md:text-3xl ${p.slug === "tshirt" ? "min-h-[2lh]" : ""}`}>{itemTitle(p, color)}</h1>
        {itemMotto(p.slug, color) && <p className="mt-1 text-[15px] leading-snug" data-motto>{itemMotto(p.slug, color)}</p>}
        {inCollection(p.slug) && <p className="mt-1 text-[15px] font-light text-muted" data-collection>{COLLECTION.line}</p>}
        <p className="mt-2 font-display text-2xl font-black tabular-nums" data-price data-state={price.state}>{price.rub === null ? <span className="text-base text-muted">{priceText}</span> : priceText}</p>
        <p className="mt-3 text-[15px] leading-snug text-muted">{p.short}</p>

        <div className="mt-5 space-y-4 rounded-[var(--radius-lg)] bg-surface p-4">
          <div>
            <p className="text-sm text-muted">{t("catalog.card.color")}: <span className="font-semibold text-ink">{COLORS[color]?.name}</span></p>
            <div role="radiogroup" aria-label={t("catalog.card.color")} onKeyDown={radioKeys} className="-mx-1.5 mt-1 flex flex-wrap">
              {p.colors.map((c) => (
                <button key={c} type="button" role="radio" tabIndex={radioTab(c, color, p.colors)} aria-checked={color === c} aria-label={COLORS[c].name} onClick={() => setColor(c)} className="grid size-11 place-items-center rounded-full">
                  <span className={`size-8 rounded-full ${c === "white" || c === "silver" ? "border border-ink/20" : ""} ${color === c ? "ring-2 ring-ink ring-offset-2" : ""}`} style={{ background: COLORS[c].hex }} />
                </button>
              ))}
            </div>
          </div>
          {hasSizes && (
            <div id="size-group" className="scroll-mt-24">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-muted">{/* ошибка в этой же строке: кнопки под размерами не сдвигаются */}
                  {needSize ? <span role="alert" className="font-semibold text-red-700">{t("catalog.card.sizeMissing")}</span> : <>{t("catalog.card.size")}{size ? <>: <span className="font-semibold text-ink">{size}</span></> : ""}</>}</p>
                {sizeRows(sizes.map((s) => s.size)).length > 0 && <button type="button" onClick={() => setChart(true)} className="-my-3 flex min-h-11 items-center text-sm underline decoration-line underline-offset-[3px] hover:decoration-ink">{t("catalog.card.sizeChart")}</button>}
              </div>
              <div role="radiogroup" aria-label={t("catalog.card.size")} onKeyDown={radioKeys} className="mt-2 flex flex-wrap gap-1.5">
                {sizes.map(({ size: s, ok }) => (
                  <button key={s} type="button" role="radio" tabIndex={radioTab(s, size, sizes.filter((x) => x.ok).map((x) => x.size))} aria-checked={size === s} disabled={!ok} aria-label={ok ? s : `${s}, ${t("product.buy.sizeSoldOut")}`} title={ok ? undefined : t("product.buy.sizeSoldOut")} onClick={() => pickSize(s)}
                    className={`grid min-h-11 min-w-11 place-items-center rounded-full px-2.5 text-sm font-semibold tabular-nums ${!ok ? "border border-dashed border-line text-muted line-through" : size === s ? "border border-ink bg-ink text-white" : needSize ? "border border-red-600/60" : "border border-line hover:border-ink/30"}`}>{s}</button>
                ))}
              </div>
            </div>
          )}
          <div ref={buyRef} className="flex items-center gap-3">
            {buyable && <Stepper value={qty} onChange={setQty} max={price.max} label="Количество" />}
            <button type="button" onClick={addToCart} data-buy className="press flex min-h-12 flex-1 items-center justify-center rounded-full bg-accent px-3 text-base font-semibold text-white">{buyLabel}</button>
          </div>
          {p.model && (
            <Link href={`/catalog?${toQuery(look)}`} className="press flex min-h-12 items-center justify-center rounded-full border border-ink text-sm font-semibold">{t("product.buy.tryOn")}</Link>
          )}
          {/* последней строкой: появляется после «В корзину», кнопки выше не едут */}
          {buyable && (
            <p className="-mt-2 flex min-h-11 items-center justify-between gap-3 text-sm empty:hidden" aria-live="polite" data-in-cart={hydrated ? inCart : 0}>
              {hydrated && inCart > 0 && <><span className="text-muted">{t("product.buy.inCart")}: {inCart} шт.</span><Link href="/cart" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-2">{t("product.buy.toCart")}</Link></>}
            </p>
          )}
        </div>

      </div>
      {buyHidden && (
        <div className="fade-up fixed inset-x-3 z-40 mx-auto flex max-w-[560px] items-center gap-3 rounded-full bg-surface py-1.5 pl-5 pr-1.5 shadow-[0_8px_24px_rgb(0_0_0/0.14)] ring-1 ring-line lg:hidden" style={{ bottom: "max(12px, env(safe-area-inset-bottom, 0px))" }}>
          <span className="min-w-0 flex-1 truncate font-display text-[13px] tabular-nums min-[360px]:text-[15px]">{priceText}</span>
          <button type="button" onClick={addToCart} className="min-h-11 shrink-0 rounded-full bg-accent px-4 text-[15px] font-semibold text-white min-[360px]:px-6">{buyLabel}</button>
        </div>
      )}
      {chart && <SizeChart sizes={sizes.map((s) => s.size)} onClose={() => setChart(false)} />}
      {ask && <AskDialog title={price.state === "soldout" ? t("product.ask.titleStock") : t("product.ask.title")} message={question} onClose={() => setAsk(false)} />}
    </div>
  );
}
