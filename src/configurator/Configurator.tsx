"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useId, memo, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { bySlug, COLORS, formatRub, PRODUCTS, type Product, type Slot } from "@/catalog/data";
import { COLLECTION, inCollection, itemMotto, itemTitle } from "@/catalog/naming";
import { getField as t } from "@/content/registry";
import { fromQuery, lookSlot, missingSizes, toQuery, total, wornList, type LookSlot } from "./look";
import { DEFAULT_LOOK, useCart, useLook, useToast } from "./store";
import AskDialog from "@/shop/AskDialog";
import { priceFor, sizesFor, type PriceState } from "@/catalog/variants";
import { radioKeys, radioTab } from "@/lib/radio";
import ProductGallery from "@/shop/ProductGallery";
import ProductImage from "@/shop/ProductImage";
import PhotoRenderer from "./renderers/PhotoRenderer";
import LookPhoto from "./renderers/LookPhoto";
import { detectRenderer, type LookRendererHandle, type RendererKind } from "./renderers/types";
import { CONFIGURATOR_3D } from "./flags";
import { canTryOn, type View } from "./looks";

/** Заглушка на время загрузки 3D-модуля: занимает ровно место сцены, без сдвига вёрстки. */
function StageLoading() {
  return (
    <div className="absolute inset-0 grid place-items-center" role="status" aria-live="polite">
      <div aria-hidden className="absolute bottom-[4%] left-1/2 h-[86%] w-[26%] -translate-x-1/2 animate-pulse rounded-t-[999px] rounded-b-[40px] bg-black/[0.04]" />
      <span className="relative flex items-center gap-2 rounded-full bg-surface/95 px-3.5 py-2 text-[13px] text-muted shadow-sm">
        <span aria-hidden className="size-3.5 animate-spin rounded-full border-2 border-accent border-t-transparent" />
        {t("catalog.stage.loading")}
      </span>
    </div>
  );
}

const ThreeRenderer = dynamic(() => import("./renderers/ThreeRenderer"), { ssr: false, loading: StageLoading });

/* ---------- состояние страницы ---------- */

/** Образ уже открывали в этой вкладке: при возврате на главную он не сбрасывается. */
let opened = false;

/** Синхронизация образа с URL. Отдельный компонент: подписка на образ не перерисовывает всю страницу. */
function UrlSync() {
  const setLook = useLook((s) => s.setLook);
  const look = useLook((s) => s.look);
  const ready = useRef(false);
  useEffect(() => {
    const parsed = fromQuery(window.location.search);
    // ссылка с ?g= — это сохранённый образ (в том числе пустой после «Снять всё»); без неё при первом заходе
    // показываем образ по умолчанию, а при возврате на главную (логотип, меню) — тот, что уже собрали
    const saved = new URLSearchParams(window.location.search).has("g");
    if (saved || Object.keys(parsed.slots).length) setLook(parsed);
    else if (!opened) setLook({ ...DEFAULT_LOOK, gender: parsed.gender });
    opened = true;
    ready.current = true;
  }, [setLook]);
  useEffect(() => {
    if (!ready.current) return;
    const id = setTimeout(() => window.history.replaceState(window.history.state, "", `?${toQuery(look)}${window.location.hash}`), 300);
    return () => clearTimeout(id);
  }, [look]);
  return null;
}

function focusCard(slug: string) {
  const el = [...document.querySelectorAll<HTMLElement>(`[data-card="${slug}"]`)].find((e) => e.offsetParent !== null);
  el?.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
  // фокус на группу размеров, чтобы выбрать размер с клавиатуры (spec 2.5)
  const size = el?.querySelector<HTMLElement>('[role="radiogroup"][aria-label^="Размер"] [role="radio"]:not(:disabled)');
  size?.focus({ preventScroll: true });
}

/** Нажали на вещь на модели: показываем её карточку. Сабо, если ещё не надеты, сразу надеваем. */
function pickOnModel(slug: string) {
  const s = useLook.getState();
  if (slug === "sabo" && !s.look.slots.feet) s.toggle("sabo");
  focusCard(slug);
}

/** Действия корзины из конфигуратора: обычные функции над сторами, стабильные между рендерами. */
const toast = (text: string) => useToast.getState().show(text);
const addToCart = (items: { slug: string; color: string; size: string | null }[]) => useCart.getState().add(items);

function flag(slots: LookSlot[]) {
  useLook.getState().setInvalid(slots);
  const first = wornList(useLook.getState().look).find((x) => slots.includes(x.slot));
  if (first) requestAnimationFrame(() => focusCard(first.product.slug));
  toast(t("catalog.toast.needSizes"));
}
function addAll() {
  const look = useLook.getState().look;
  const miss = missingSizes(look);
  if (miss.length) return flag(miss);
  const list = wornList(look);
  if (!list.length) return toast(t("catalog.total.empty"));
  // в корзину идёт только то, что можно купить в выбранном цвете и размере
  const priced = list.filter((x) => priceFor(x.product, x.worn.color, x.worn.size).state === "ok");
  if (priced.length) addToCart(priced.map((x) => ({ slug: x.worn.slug, color: x.worn.color, size: x.worn.size })));
  toast(priced.length === list.length ? t("catalog.toast.addedLook") : priced.length ? t("catalog.toast.partial") : t("catalog.toast.pending"));
}
function addOne(slot: LookSlot) {
  const x = wornList(useLook.getState().look).find((w) => w.slot === slot);
  if (!x) return;
  if (x.product.sizes.length && !x.worn.size) return flag([slot]);
  const state = priceFor(x.product, x.worn.color, x.worn.size).state;
  if (state !== "ok") return toast(t(state === "soldout" ? "product.buy.soldOut" : "catalog.toast.pending"));
  addToCart([{ slug: x.worn.slug, color: x.worn.color, size: x.worn.size }]);
  toast(t("catalog.toast.added"));
}
/** Одна вещь из карточки (в том числе не надетая и без модели). false = нужен размер. */
function addItem(slug: string) {
  const p = bySlug.get(slug);
  const pick = useLook.getState().picks[slug];
  if (!p || !pick) return true;
  if (p.sizes.length && !pick.size) { toast(t("catalog.card.sizeMissing")); return false; }
  const { state } = priceFor(p, pick.color, pick.size);
  if (state !== "ok") { toast(t(state === "soldout" ? "product.buy.soldOut" : "catalog.toast.pending")); return true; }
  addToCart([{ slug, color: pick.color, size: pick.size }]);
  toast(t("catalog.toast.added"));
  return true;
}

/* ---------- первая подсказка жеста (один раз, до первого касания сцены) ---------- */

const HINT_KEY = "medform-stage-hint";
let hintSeen: boolean | null = null;
const hintListeners = new Set<() => void>();
const readHint = () => {
  if (hintSeen === null) { try { hintSeen = localStorage.getItem(HINT_KEY) === "1"; } catch { hintSeen = false; } }
  return hintSeen;
};
function dismissHint() {
  if (readHint()) return;
  hintSeen = true;
  try { localStorage.setItem(HINT_KEY, "1"); } catch { /* приватный режим */ }
  hintListeners.forEach((l) => l());
}
const subscribeHint = (cb: () => void) => { hintListeners.add(cb); return () => { hintListeners.delete(cb); }; };

const coarseMq = () => window.matchMedia("(pointer: coarse), (hover: none)");
const subscribeCoarse = (cb: () => void) => { const m = coarseMq(); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); };

function GestureHint() {
  const seen = useSyncExternalStore(subscribeHint, readHint, () => true);
  const coarse = useSyncExternalStore(subscribeCoarse, () => coarseMq().matches || navigator.maxTouchPoints > 0, () => true);
  if (seen) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[92px] z-10 flex justify-center lg:bottom-28" aria-live="polite">
      <p className="fade-up flex items-center gap-2 rounded-full bg-ink/85 py-2 pl-3 pr-4 text-[13px] font-medium text-white shadow-lg backdrop-blur-sm">
        <svg viewBox="0 0 24 24" className="hint-sway size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V10m0-1.5a1.5 1.5 0 0 1 3 0V11m0-1a1.5 1.5 0 0 1 3 0v4.5a6 6 0 0 1-6 6h-.6a5 5 0 0 1-3.9-1.9L4.6 15.2a1.5 1.5 0 0 1 2.3-1.9L9 15" />
        </svg>
        {coarse ? t("catalog.stage.hint") : t("catalog.stage.hintMouse")}
      </p>
    </div>
  );
}

/* ---------- иконки ---------- */

/** Значки строки «Итого»: контуры из макета (корзина 12 × 12, крестик в кольце 22 × 22). */
function IconCart({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 12.04 12.02" className={className} fill="currentColor" aria-hidden>
      <path d="M0 0H3C3.33 0 3.6.27 3.6.6V2.4H11.41C11.6 2.4 11.78 2.49 11.89 2.63S12.04 2.97 11.99 3.15L10.8 7.95C10.73 8.22 10.49 8.41 10.21 8.41H3C2.67 8.41 2.4 8.14 2.4 7.81V1.2H0Z" />
      <circle cx="3.6" cy="10.81" r="1.2" /><circle cx="9.01" cy="10.81" r="1.2" />
    </svg>
  );
}
/**
 * Фирменный знак за моделью: контуры и положение из макета (496 × 285 на фрейме 1440 × 720),
 * светло-серые градиенты по пипетке макета.
 */
function BrandMark({ className }: { className: string }) {
  // знак есть в двух разметках (телефон и десктоп): id градиентов у каждой свои, иначе ссылка уходит в скрытую копию
  const id = useId();
  return (
    <svg viewBox="0 0 496 285.2" aria-hidden data-brandmark className={`pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-1/2 ${className}`}>
      <defs>
        <linearGradient id={`${id}a`} x1="0" y1="0" x2="0.25" y2="1"><stop offset="0" stopColor="#ececec" /><stop offset="1" stopColor="#dedede" /></linearGradient>
        <linearGradient id={`${id}b`} x1="0.75" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f0f0f0" /><stop offset="1" stopColor="#dedede" /></linearGradient>
      </defs>
      <path fill={`url(#${id}a)`} d="M140.7 74V190.1H214.6V144.7C216.3 107.7 244.9 77.7 281.3 74H281.4V137.4H355.3V0H140.7C62.3 3.9 0 68.7 0 148V285.2H73.9V148C73.9 109.5 103.2 77.8 140.7 74Z" />
      <path fill={`url(#${id}b)`} d="M422.1 0V137.1C422.1 175.6 392.8 207.3 355.3 211.1V158.4H278.2C269.8 186.8 244.9 208 214.6 211.1H140.6V285.1H355.3C433.7 281.2 496 216.4 496 137.1V0Z" />
    </svg>
  );
}

/* ---------- управление моделью ---------- */

/** Квадратная кнопка модели и приближения: 34 px на телефоне, на десктопе 38 px вместе с рамкой. */
function SquareBtn({ on, className = "", ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean }) {
  return (
    <button type="button" {...rest}
      className={`relative grid size-[34px] place-items-center rounded-[9px] border text-[14px] font-medium md:text-[16px] leading-none transition-colors after:absolute after:-inset-[5px] lg:size-[38px] lg:rounded-[10px] lg:text-[18px] ${on ? "border-accent bg-accent text-white" : "border-line bg-surface text-ink hover:border-ink/25"} ${className}`} />
  );
}

function Controls({ stage }: { stage: React.RefObject<LookRendererHandle | null> }) {
  const gender = useLook((s) => s.look.gender);
  const setGender = useLook((s) => s.setGender);
  return (
    <div className="pointer-events-none flex items-end justify-between gap-4 [&_button]:pointer-events-auto">
      <div role="group" aria-labelledby="stage-gender">
        <p id="stage-gender" className="mb-[11.5px] text-[12px] font-medium leading-none tracking-[-0.015em] text-muted-soft lg:mb-[10px] lg:tracking-[-0.04em]">{t("catalog.stage.gender")}</p>
        <div className="flex gap-[4px]">
          {(["f", "m"] as const).map((g) => (
            <SquareBtn key={g} on={gender === g} aria-pressed={gender === g} aria-label={g === "f" ? t("catalog.stage.genderF") : t("catalog.stage.genderM")} onClick={() => setGender(g)} className="lg:pb-[3px]">{g === "f" ? "Ж" : "М"}</SquareBtn>
          ))}
        </div>
      </div>
      <div role="group" aria-labelledby="stage-zoom" className="text-right lg:max-xl:text-right xl:text-left">
        <p id="stage-zoom" className="mb-[11.5px] text-[12px] font-medium leading-none tracking-[-0.015em] text-muted-soft lg:mb-[10px] lg:tracking-[-0.04em]">{t("catalog.stage.zoom")}</p>
        <div className="flex justify-end gap-[4px] lg:max-xl:flex-col lg:max-xl:items-end xl:justify-start">
          <SquareBtn aria-label={t("catalog.stage.zoomIn")} onClick={() => stage.current?.zoomIn()} className="!text-accent"><svg viewBox="0 0 18 18" className="size-[12.5px] lg:size-[18px]" stroke="currentColor" strokeWidth="2.4" aria-hidden><path d="M9 .7v16.6M.7 9h16.6" /></svg></SquareBtn>
          <SquareBtn aria-label={t("catalog.stage.zoomOut")} onClick={() => stage.current?.zoomOut()} className="!text-[#dcdcdc]"><svg viewBox="0 0 18 18" className="size-[12.5px] lg:size-[18px]" stroke="currentColor" strokeWidth="2.4" aria-hidden><path d="M.3 9h17.4" /></svg></SquareBtn>
        </div>
      </div>
    </div>
  );
}

const pill = "inline-flex h-[34px] items-center rounded-[13px] border border-line bg-surface text-[12px] font-medium leading-none tracking-[-0.033em]";

/** Переключатель 3D / фото-модель (в макете фото; 3D — наш режим по умолчанию). */
function ViewToggle({ kind, setKind, webgl }: { kind: RendererKind; setKind: (k: RendererKind) => void; webgl: boolean }) {
  return (
    <div role="group" aria-label={t("catalog.stage.view")} className={`${pill} gap-0.5 px-[3px]`}>
      {(["three", "photo"] as const).map((k) => (
        <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} disabled={k === "three" && !webgl}
          aria-label={k === "three" ? t("catalog.stage.mode3dLabel") : t("catalog.stage.mode2dLabel")}
          className={`relative h-[26px] rounded-[10px] px-2.5 text-[12px] font-medium transition-colors after:absolute after:-inset-y-[9px] after:inset-x-0 disabled:opacity-40 ${kind === k ? "bg-ink text-white" : "text-ink"}`}>
          {k === "three" ? t("catalog.stage.mode3d") : t("catalog.stage.mode2d")}
        </button>
      ))}
    </div>
  );
}

/** Вид фото образа: спереди / сзади / обзор 360 (стоит на месте переключателя «3D / Фото», вёрстка та же). */
function ViewFlip({ view, setView }: { view: View | "360"; setView: (v: View | "360") => void }) {
  const label = { front: t("catalog.looks.front"), back: t("catalog.looks.back"), "360": t("catalog.looks.spin") };
  const text = { front: t("catalog.looks.showFront"), back: t("catalog.looks.showBack"), "360": t("catalog.looks.show360") };
  return (
    <div role="group" aria-label={t("catalog.stage.view")} className={`${pill} gap-0.5 px-[3px]`}>
      {(["front", "back", "360"] as const).map((v) => (
        <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} aria-label={label[v]} data-view={v}
          className={`relative h-[26px] rounded-[10px] px-2.5 text-[12px] font-medium transition-colors after:absolute after:-inset-y-[9px] after:inset-x-0 ${view === v ? "bg-ink text-white" : "text-ink"}`}>
          {text[v]}
        </button>
      ))}
    </div>
  );
}

function Stage({ kind, setKind, webgl, stage, desktop }: { kind: RendererKind; setKind: (k: RendererKind) => void; webgl: boolean; stage: React.RefObject<LookRendererHandle | null>; desktop: boolean }) {
  const [view, setView] = useState<View | "360">("front");
  const look = useLook((s) => s.look);
  const clear = useLook((s) => s.clear);
  const label = wornList(look).map((x) => `${itemTitle(x.product, x.worn.color)}, ${COLORS[x.worn.color]?.name}`).join("; ") || t("catalog.total.empty");
  const empty = !Object.keys(look.slots).length;
  const toggle = CONFIGURATOR_3D ? <ViewToggle kind={kind} setKind={setKind} webgl={webgl} /> : <ViewFlip view={view} setView={setView} />;
  const removeAll = (
    <button type="button" onClick={clear} disabled={empty} className={`${pill} relative w-[98px] justify-center max-md:h-[32px] lg:h-[32px] lg:w-[96px] lg:rounded-[12px] lg:text-[13px] lg:tracking-[-1px] after:absolute after:-inset-y-[5px] after:inset-x-0 enabled:hover:border-ink/25 disabled:text-[#c9c9c9]`}>{t("catalog.stage.removeAll")}</button>
  );
  return (
    <div className="relative h-full">
      {/* телефон (мобильный макет): «Снять всё» в один уровень с обувью слева, вид — столбиком справа, чтобы не закрывать модель.
          Планшет: кнопки строкой под моделью.
          Десктоп (макет 1440 × 720): модель от 85 до 695 px страницы, кадр занимает это место с полями 4% и 2% */}
      <div className={desktop ? "absolute inset-x-0 -top-[9px] bottom-[12px]" : "absolute inset-x-0 -top-[9px] -bottom-[7px] md:top-0 md:bottom-[44px]"}>
        {!desktop && <BrandMark className="top-[44.5%] w-[79%] md:top-1/2 md:w-[71%]" />}
        <div className="absolute inset-0">
          {!CONFIGURATOR_3D
            ? <LookPhoto ref={stage} look={look} label={label} view={view} onFlip={() => setView((v) => (v === "front" ? "back" : v === "back" ? "front" : v))} onPick={pickOnModel} />
            : kind === "three" ? <ThreeRenderer ref={stage} look={look} label={label} /> : <PhotoRenderer ref={stage} look={look} label={label} />}
        </div>
      </div>
      {CONFIGURATOR_3D && kind === "three" && <GestureHint />}
      {desktop ? (
        <>
          <div className="absolute right-0 top-[26px]">{removeAll}</div>
          <div className="absolute left-0 top-[25px] max-xl:left-[16px] max-xl:[&>[role=group]]:h-auto max-xl:[&>[role=group]]:flex-col max-xl:[&>[role=group]]:py-[3px] max-xl:[&_button]:after:-inset-y-px">{toggle}</div>
        </>
      ) : (
        <>
          <div className="absolute -bottom-[5px] left-0 md:bottom-[2px]">{removeAll}</div>
          <div className="absolute -bottom-[5px] right-0 max-md:[&>[role=group]]:h-auto max-md:[&>[role=group]]:flex-col max-md:[&>[role=group]]:py-[3px] max-md:[&_button]:after:-inset-y-px md:bottom-[2px]">{toggle}</div>
        </>
      )}
    </div>
  );
}

/* ---------- карточка ---------- */

/** Цена словами: сумма, «от …», «Нет в наличии» или «Цена уточняется» — как на странице товара. */
const priceLabel = (x: PriceState) => x.state === "soldout" ? t("product.buy.soldOut") : x.rub === null ? t("catalog.card.pricePending") : `${x.from ? `${t("product.buy.from")} ` : ""}${formatRub(x.rub)}`;

/** Попап карточки товара: обычные фото (без 3D), описание, цвет, размер, примерка и корзина. */
function ProductDialog({ p, onClose, onAddItem }: { p: Product; onClose: () => void; onAddItem: (slug: string) => boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const pick = useLook((s) => s.picks[p.slug]);
  const worn = useLook((s) => s.look.slots[lookSlot(p)]?.slug === p.slug);
  const { toggle, setColor, setSize } = useLook.getState();
  const [needSize, setNeedSize] = useState(false);
  useEffect(() => { ref.current?.showModal(); }, []);
  const [ask, setAsk] = useState(false);
  const titleId = `dlg-${p.slug}`;
  const price = priceFor(p, pick.color, pick.size);
  const sizes = sizesFor(p, pick.color), okSizes = sizes.filter((x) => x.ok).map((x) => x.size);
  const buyable = price.state === "ok", soldout = price.state === "soldout";
  return (
    <>
    <dialog ref={ref} onClose={onClose} aria-labelledby={titleId} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}
      className="m-0 mt-auto font-sans max-h-[92svh] w-full max-w-none overflow-y-auto rounded-t-[22px] bg-surface p-0 backdrop:bg-black/45 md:m-auto md:max-h-[86svh] md:w-[min(92vw,860px)] md:rounded-[22px]">
      <div className="md:grid md:grid-cols-[1.05fr_1fr]">
        <ProductGallery p={p} color={pick.color} className="h-[46svh] max-h-[420px] rounded-none md:h-full md:max-h-none md:min-h-[520px]" />
        <div className="p-5 md:p-7">
          <div className="flex items-start justify-between gap-3">
            <h2 id={titleId} className="font-display text-[18px] font-bold uppercase leading-[1.15] tracking-[-0.03em] md:text-[22px]">{itemTitle(p, pick.color)}</h2>
            <button type="button" onClick={() => ref.current?.close()} aria-label={t("product.dialog.close")} className="relative -mr-1 -mt-1 grid size-9 shrink-0 place-items-center rounded-full bg-bg after:absolute after:-inset-1">
              <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
          <p className="mt-2 font-display text-[18px] font-bold tracking-[-0.03em] tabular-nums">{price.rub === null ? <span className="text-[14px] font-normal text-muted">{priceLabel(price)}</span> : priceLabel(price)}</p>
          {itemMotto(p.slug, pick.color) && <p className="mt-2 min-h-[2lh] text-[14px] leading-snug" data-motto>{itemMotto(p.slug, pick.color)}</p>}
          {inCollection(p.slug) && <p className="mt-2 text-[14px] font-light text-muted">{COLLECTION.line}</p>}
          <p className="mt-2 text-[14px] leading-snug text-muted">{p.short}</p>

          <p className="mt-5 text-[13px] text-muted">{t("catalog.card.color")}: <span className="text-ink">{COLORS[pick.color]?.name}</span></p>
          <div role="radiogroup" aria-label={`${t("catalog.card.color")}: ${itemTitle(p, pick.color)}`} onKeyDown={radioKeys} className="mt-2 flex flex-wrap gap-2.5">
            {p.colors.map((c) => (
              <button key={c} type="button" role="radio" tabIndex={radioTab(c, pick.color, p.colors)} aria-checked={pick.color === c} aria-label={COLORS[c].name} onClick={() => setColor(p.slug, c)}
                className={`relative size-8 rounded-full after:absolute after:-inset-1.5 ${pick.color === c ? "ring-2 ring-ink ring-offset-2" : ""}`}>
                <span className={`block size-full rounded-full ${c === "white" || c === "silver" ? "border border-[#e2e2e2]" : ""}`} style={{ background: COLORS[c].hex }} />
              </button>
            ))}
          </div>
          {p.sizes.length > 0 && (
            <>
              <p className="mt-4 text-[13px] text-muted">{t("catalog.card.size")}{pick.size ? <>: <span className="text-ink">{pick.size}</span></> : ""}</p>
              <div role="radiogroup" aria-label={`${t("catalog.card.size")}: ${itemTitle(p, pick.color)}`} onKeyDown={radioKeys} className="mt-2 flex flex-wrap gap-2">
                {sizes.map(({ size: z, ok }) => (
                  <button key={z} type="button" role="radio" disabled={!ok} aria-label={ok ? z : `${z}, ${t("product.buy.sizeSoldOut")}`} tabIndex={radioTab(z, pick.size, okSizes)} aria-checked={pick.size === z} onClick={() => { setSize(p.slug, z); setNeedSize(false); }}
                    className={`grid h-11 min-w-11 place-items-center rounded-[10px] px-2 text-[14px] tabular-nums disabled:text-muted-soft disabled:line-through ${pick.size === z ? "bg-ink text-white" : needSize ? "border border-red-600/60" : "border border-[#e2e2e2]"}`}>{z}</button>
                ))}
              </div>
              {needSize && <p role="alert" className="mt-2 text-[13px] font-semibold text-red-700">{t("catalog.card.sizeMissing")}</p>}
            </>
          )}
          <div className="mt-6 flex gap-2">
            {canTryOn(p) ? (
              <button type="button" onClick={() => { toggle(p.slug); ref.current?.close(); }} aria-pressed={worn}
                className={`h-12 flex-1 rounded-full text-[14px] font-medium ${worn ? "border border-[#e2e2e2]" : "border border-ink"}`}>{worn ? t("catalog.card.takeOff") : t("catalog.card.tryOn")}</button>
            ) : (
              <button type="button" disabled aria-label={t("catalog.card.soonLabel")} className="h-12 flex-1 rounded-full border border-[#e2e2e2] text-[14px] font-medium text-[#a9a9a9]">{t("catalog.card.soon")}</button>
            )}
            <button type="button" onClick={() => (buyable ? setNeedSize(!onAddItem(p.slug)) : setAsk(true))} className="h-12 flex-1 rounded-full bg-ink px-2 text-[14px] font-medium leading-tight text-white">{t(buyable ? "product.buy.add" : soldout ? "product.buy.askStock" : "product.buy.askPrice")}</button>
          </div>
          <Link href={`/product/${p.slug}`} className="mt-4 inline-flex min-h-11 items-center text-[13px] underline underline-offset-[3px]">{t("product.dialog.page")}</Link>
        </div>
      </div>
    </dialog>
    {ask && <AskDialog title={t(soldout ? "product.ask.titleStock" : "product.ask.title")} onClose={() => setAsk(false)}
      message={`${soldout ? "Когда появится" : "Сколько стоит"}: ${[itemTitle(p, pick.color), COLORS[pick.color]?.name, pick.size].filter(Boolean).join(", ")}?`} />}
    </>
  );
}

const ProductCard = memo(function ProductCard({ p, onAddItem, mobile }: { p: Product; onAddItem: (slug: string) => boolean; mobile?: boolean }) {
  const pick = useLook((s) => s.picks[p.slug]);
  const worn = useLook((s) => s.look.slots[lookSlot(p)]?.slug === p.slug);
  const flagged = useLook((s) => s.invalid.includes(lookSlot(p)) && s.look.slots[lookSlot(p)]?.slug === p.slug);
  const [needSize, setNeedSize] = useState(false);
  const invalid = flagged || (needSize && !pick.size);
  const { toggle, setColor, setSize } = useLook.getState();
  const canWear = canTryOn(p);
  const price = priceFor(p, pick.color, pick.size);
  const sizes = sizesFor(p, pick.color), okSizes = sizes.filter((x) => x.ok).map((x) => x.size);
  const titleId = `card-${p.slug}-${mobile ? "m" : "d"}`;
  const [details, setDetails] = useState(false);
  const btn = "relative inline-flex shrink-0 items-center justify-center rounded-[12px] text-[12px] font-semibold leading-none tracking-[-0.03em] after:absolute after:-inset-y-[6px] after:inset-x-0 lg:pb-[2px] lg:text-[13px] lg:font-medium lg:tracking-[-1px]";
  return (
    <article data-card={p.slug} data-cat={p.category} aria-labelledby={titleId}
      className={`relative flex min-h-[171px] shrink-0 flex-col rounded-[13px] rounded-tl-[39px] border bg-card px-[16px] pb-[15px] pt-[16px] lg:min-h-[174px] lg:rounded-[12px] lg:rounded-tl-[38px] lg:p-[15px] transition-[border-color] duration-200 ${mobile ? "w-[calc(100vw-40px)] snap-center md:w-[332px]" : "w-[330px]"} ${invalid ? "border-red-600" : "border-line"}`}>
      <div className="flex gap-[17px]">
        <button type="button" onClick={() => setDetails(true)} tabIndex={-1} aria-hidden className="size-[38px] shrink-0 overflow-hidden rounded-[12px] lg:size-[39px] bg-[#f7f7f7]">
          <ProductImage slug={p.slug} color={pick.color} className="h-full w-full" />
        </button>
        <div className="min-w-0 flex-1 pt-[2.5px] lg:pt-[3.5px]">
          <div className="flex items-start justify-between gap-2">
            <h2 id={titleId} className={`font-display text-[12px] font-semibold uppercase leading-[15px] tracking-[-0.04em] text-black ${price.state !== "soldout" && price.rub === null ? "text-muted-soft" : ""}`}>{itemTitle(p, pick.color)}</h2>
            <p className="shrink-0 font-display text-[12px] font-semibold leading-[15px] tracking-[-0.02em] text-[#7b7b7b]">{price.rub === null ? "" : priceLabel(price)}</p>
          </div>
          {itemMotto(p.slug, pick.color) && <p className="mt-[4px] truncate text-[11px] font-medium leading-[14px] tracking-[-0.045em]" data-motto>{itemMotto(p.slug, pick.color)}</p>}
          <p className="mt-[4.5px] text-[11px] font-medium leading-[14px] tracking-[-0.045em] text-muted-soft">
            {worn && <span className="sr-only">{t("catalog.card.worn")}. </span>}
            {price.rub === null ? `${priceLabel(price)} · ` : ""}{p.short}
          </p>
        </div>
      </div>

      <div className="mt-[10px] flex items-center">
        <span className="w-[55px] shrink-0 text-[12px] font-medium tracking-[-0.04em] text-muted-soft lg:relative lg:top-px lg:font-semibold">{t("catalog.card.color")}:</span>
        <div role="radiogroup" aria-label={`${t("catalog.card.color")}: ${itemTitle(p, pick.color)}`} onKeyDown={radioKeys} className="flex flex-wrap gap-[8px]">
          {p.colors.map((c) => (
            <button key={c} type="button" role="radio" tabIndex={radioTab(c, pick.color, p.colors)} aria-checked={pick.color === c} aria-label={COLORS[c].name} onClick={() => setColor(p.slug, c)}
              className={`no-press relative size-6 rounded-full after:absolute after:-inset-[8px] ${pick.color === c ? "ring-1 ring-black ring-offset-1 ring-offset-card" : ""}`}>
              <span className={`block size-full rounded-full ${pick.color === c ? "" : "shadow-[inset_0_0_0_1px_rgb(0_0_0/0.1)]"}`} style={{ background: COLORS[c].hex }} />
            </button>
          ))}
        </div>
      </div>

      <div className="mt-[6px] flex items-start lg:mt-[10px]">
        <span className="w-[55px] shrink-0 text-[12px] font-medium leading-[24px] tracking-[-0.04em] text-muted-soft lg:relative lg:top-px lg:font-semibold">{t("catalog.card.size")}:</span>
        {p.sizes.length ? (
          <div role="radiogroup" aria-label={`${t("catalog.card.size")}: ${itemTitle(p, pick.color)}`} onKeyDown={radioKeys} className="flex min-w-0 flex-1 flex-wrap gap-[8px]">
            {sizes.map(({ size: s, ok }) => (
              <button key={s} type="button" role="radio" disabled={!ok} aria-label={ok ? s : `${s}, ${t("product.buy.sizeSoldOut")}`} tabIndex={radioTab(s, pick.size, okSizes)} aria-checked={pick.size === s} onClick={() => { setSize(p.slug, s); setNeedSize(false); }}
                className={`no-press relative grid h-[24px] min-w-[24px] shrink-0 place-items-center rounded-[8px] border px-[3px] text-[12px] font-medium leading-none tabular-nums disabled:text-[#a9a9a9] disabled:line-through after:absolute after:-inset-x-[4px] after:-inset-y-[8px] max-lg:after:-inset-y-[5px] ${pick.size === s ? "border-black bg-black text-white" : invalid ? "border-red-600/60 bg-surface" : "border-line bg-surface hover:border-ink/30"}`}>{s}</button>
            ))}
          </div>
        ) : <span className="text-[12px] font-medium leading-[24px]">{t("catalog.card.oneSize")}</span>}
      </div>
      {invalid && <p role="alert" className="mt-2 text-[12px] font-semibold text-red-700">{t("catalog.card.sizeMissing")}</p>}

      <div className="mt-auto flex items-end justify-between gap-3 pt-[2px]">
        <button type="button" onClick={() => setDetails(true)} aria-haspopup="dialog" className="relative mb-[4.5px] text-[11px] font-medium leading-none tracking-[-0.044em] underline underline-offset-[2px] lg:mb-[3.5px] lg:underline-offset-[1px] after:absolute after:-inset-y-3 after:inset-x-0">{t("catalog.card.details")}</button>
        {canWear ? (
          <button type="button" onClick={() => toggle(p.slug)} aria-pressed={worn} aria-describedby={titleId}
            className={`${btn} ${worn ? "mb-px h-[32px] w-[64px] border lg:mb-0 lg:w-[62px] border-line bg-surface text-black hover:border-ink/40" : "mb-px h-[32px] w-[92px] bg-black lg:mb-0 text-white hover:bg-[#262626]"}`}>
            {worn ? t("catalog.card.takeOff") : t("catalog.card.tryOn")}
          </button>
        ) : (
          // вещи без фото образа: примерка позже, купить можно из «Подробнее»
          <button type="button" disabled data-soon aria-label={`${t("catalog.card.soonLabel")}: ${p.title}`} className={`${btn} mb-px h-[32px] w-[92px] cursor-default lg:mb-0 border border-line bg-surface text-[#a9a9a9]`}>{t("catalog.card.soon")}</button>
        )}
      </div>
      {details && <ProductDialog p={p} onClose={() => setDetails(false)} onAddItem={onAddItem} />}
    </article>
  );
});

/** Мобильная карусель карточек: карточка по центру, соседние видны по краям (как в макете). */
function CardRail({ onAddItem }: { onAddItem: (slug: string) => boolean }) {
  const rail = useRef<HTMLDivElement>(null);
  // при первом показе по центру — первая надетая вещь (в макете «Медицинский верх»)
  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    const id = setTimeout(() => {
      const slots = useLook.getState().look.slots;
      const first = PRODUCTS.find((p) => slots[lookSlot(p)]?.slug === p.slug && p.slot !== "feet");
      const card = first && el.querySelector<HTMLElement>(`[data-card="${first.slug}"]`);
      if (card) el.scrollLeft = card.offsetLeft - el.offsetLeft - (el.clientWidth - card.clientWidth) / 2;
    }, 50);
    return () => clearTimeout(id);
  }, []);
  return (
    <div ref={rail} data-scroller className="no-scrollbar flex snap-x snap-mandatory items-start gap-[7px] overflow-x-auto px-5 md:px-10">
      {PRODUCTS.map((p) => <ProductCard key={p.slug} p={p} mobile onAddItem={onAddItem} />)}
    </div>
  );
}

/* ---------- итог ---------- */

const IconCircleX = () => (
  <svg viewBox="0 0 22 22" className="size-[20px] lg:size-[22px]" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="10.5" /><path d="M6.95 6.95l8.1 8.1M15.05 6.95l-8.1 8.1" /></svg>
);

function TotalRow({ slot, onAdd }: { slot: LookSlot; onAdd: (s: LookSlot) => void }) {
  const worn = useLook((s) => s.look.slots[slot]);
  const remove = useLook((s) => s.remove);
  const product = worn ? bySlug.get(worn.slug) : undefined;
  if (!worn || !product) return null;
  const price = priceFor(product, worn.color, worn.size);
  return (
    <li className="flex h-[26px] items-center gap-[7px] border-b border-white/15 md:max-lg:h-[40px] lg:pb-[3px] md:max-lg:gap-[14px]">
      <span className="min-w-0 flex-1 truncate text-[14px] font-medium tracking-[-0.055em] text-white/65 lg:relative lg:-top-px lg:tracking-[-0.8px]">
        {itemTitle(product, worn.color)}<span className="sr-only">, {COLORS[worn.color]?.name}{worn.size ? `, ${worn.size}` : ""}</span>
      </span>
      <span className="mr-[2px] shrink-0 text-[14px] font-medium tracking-[-0.05em] text-white/65 lg:relative lg:-top-px lg:mr-0 lg:tracking-[-0.8px]">{price.rub === null ? "—" : priceLabel(price)}</span>
      <button type="button" aria-label={`${t("catalog.total.remove")}: ${itemTitle(product, worn.color)}`} onClick={() => remove(slot)} className="relative grid shrink-0 place-items-center text-white after:absolute after:-inset-[2px] md:max-lg:after:-inset-[11px]"><IconCircleX /></button>
      <button type="button" aria-label={`${t("catalog.total.addOne")}: ${itemTitle(product, worn.color)}`} onClick={() => onAdd(slot)} className="relative grid size-[20px] shrink-0 place-items-center rounded-full bg-white text-black after:absolute after:-inset-[3px] md:max-lg:after:-inset-[12px]"><IconCart className="size-[12px]" /></button>
    </li>
  );
}

/** ИТОГО по макету: фирменный синий блок 330 × 222, правый верхний угол скруглён сильнее, белая кнопка. */
function TotalBlock({ onAdd, onAddAll }: { onAdd: (s: LookSlot) => void; onAddAll: () => void }) {
  const look = useLook((s) => s.look);
  const sum = total(look);
  // порядок строк как в каталоге (в макете: футболка, верх, брюки, сабо)
  const list = wornList(look).sort((a, b) => PRODUCTS.indexOf(a.product) - PRODUCTS.indexOf(b.product));
  return (
    <div data-total className="on-accent rounded-[12px] rounded-tr-[38px] bg-accent px-4 pb-4 pt-[20px] text-white">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-display text-[20px] font-semibold uppercase leading-[22px] tracking-[-0.04em] lg:tracking-[-1px] lg:[font-variation-settings:'wght'_566]">{t("catalog.total.label")}</h2>
        <span className="font-display text-[20px] font-semibold leading-[22px] tracking-[-0.04em] lg:tracking-[-1px] lg:[font-variation-settings:'wght'_566]" aria-live="polite">{sum.from ? `${t("product.buy.from")} ` : ""}{formatRub(sum.rub)}</span>
      </div>
      {list.length ? (
        <ul className="mt-[15px]">{list.map(({ slot }) => <TotalRow key={slot} slot={slot} onAdd={onAdd} />)}</ul>
      ) : <p className="mt-[18px] text-[14px] text-white/85">{t("catalog.total.empty")}</p>}
      <button type="button" onClick={onAddAll} disabled={!list.length}
        className="relative mt-[14px] flex h-[32px] w-full items-center justify-center rounded-[12px] bg-white px-4 text-[14px] font-semibold tracking-[-0.04em] lg:mt-[13px] lg:pb-px lg:tracking-[-0.5px] text-black enabled:hover:bg-white/90 after:absolute after:-inset-y-1.5 after:inset-x-0 disabled:opacity-60">{t("catalog.total.addAll")}</button>
    </div>
  );
}

/* ---------- страница ---------- */

const noop = () => () => {};
const mq = () => window.matchMedia("(min-width: 1024px)");
const subscribeMq = (cb: () => void) => { const m = mq(); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); };

export default function Configurator() {
  const webgl = useSyncExternalStore(noop, () => CONFIGURATOR_3D && detectRenderer() === "three", () => false);
  // реалистичная 3D-модель по умолчанию, если устройство тянет WebGL; фото-модель — переключателем
  const [choice, setKind] = useState<RendererKind | null>(null);
  const kind: RendererKind = choice ?? (webgl ? "three" : "photo");
  const stage = useRef<LookRendererHandle>(null);
  // сцену монтируем только в видимой раскладке (3D тяжёлое)
  const desktop = useSyncExternalStore(subscribeMq, () => mq().matches, () => false);
  const stageEl = <Stage kind={kind} setKind={setKind} webgl={webgl} stage={stage} desktop={desktop} />;

  const title = (() => { const [first, ...rest] = t("catalog.hero.titleStart").split(" "); return <>{first}<br />{rest.join(" ")} </>; })();

  return (
    <>
      <UrlSync />
      {/* телефон и планшет: мобильный макет */}
      <div className="maket pb-8 lg:hidden">
        <section className="px-5 pt-[29px] md:px-10 md:pt-[30px]">
          <h1 className="font-display text-[min(32.5px,8.67vw)] font-semibold uppercase leading-[34.6px] tracking-[-0.0414em] text-black [text-wrap:initial] [font-variation-settings:'wght'_566] md:text-[44px] md:leading-[47.48px]">
            {title}<span className="text-accent">{t("catalog.hero.titleAccent")}</span>
          </h1>
          <p className="mt-[15px] max-w-[300px] text-[14.4px] font-medium leading-[17px] tracking-[-0.028em] text-muted-soft md:mt-[19px] md:max-w-xl md:text-[16px] md:font-normal md:leading-snug md:tracking-normal">{t("catalog.hero.subtitle")}</p>
        </section>
        <section aria-label={t("catalog.stage.gender")} onPointerDownCapture={dismissHint} onWheelCapture={dismissHint}
          className="relative mx-5 mt-[26px] h-[328px] md:mx-10 md:mt-[25px] md:h-[600px]">
          {!desktop && stageEl}
          <div className="pointer-events-none absolute inset-x-0 top-[5px] z-10 md:top-0"><Controls stage={stage} /></div>
        </section>
        <section aria-label={t("catalog.card.list")} className="mt-[30px]">
          <CardRail onAddItem={addItem} />
        </section>
        <section aria-label={t("catalog.total.label")} className="mt-3 px-5 md:px-10">
          <div className="md:max-w-[560px]"><TotalBlock onAdd={addOne} onAddAll={addAll} /></div>
        </section>
      </div>

      {/* десктоп: фрейм 1440 × 720 из макета (68 px шапка + эта секция). Колонки прижаты к краям окна (24 px),
          без ограничения ширины; модель и знак по центру */}
      <div className="maket relative hidden h-[calc(100svh-68px)] max-h-[900px] min-h-[652px] overflow-x-clip lg:block">
        {/* знак растёт вместе с моделью: в макете 285,2 px при высоте секции 652 px; ограничение ширины — чтобы не заходил на колонки */}
        <BrandMark className="top-[44.8%] h-[43.74%] w-auto max-w-[42vw] max-xl:max-w-[calc(100vw-720px)]" />
        <section className="pointer-events-none absolute bottom-[25px] left-[24px] top-0 flex w-[330px] flex-col justify-between">
          <div className="pt-[55px]">
            <h1 className="relative z-10 -ml-[5px] w-max font-display text-[length:min(44px,3vw)] xl:text-[length:min(44px,3.44vw)] font-semibold uppercase leading-[1.0791] tracking-[-0.0414em] text-black [text-wrap:initial] [font-variation-settings:'wght'_566]">
              {title}<span className="text-accent">{t("catalog.hero.titleAccent")}</span>
            </h1>
            <p className="pointer-events-auto mt-[22.5px] w-[min(383px,calc(50vw-240px))] text-[14px] font-medium leading-[16.8px] tracking-[-0.5px] text-muted-soft">{t("catalog.hero.subtitle")}</p>
          </div>
          <div aria-label={t("catalog.total.label")} role="region" className="pointer-events-auto w-[330px]"><TotalBlock onAdd={addOne} onAddAll={addAll} /></div>
        </section>
        <section aria-label={t("catalog.stage.gender")} onPointerDownCapture={dismissHint} onWheelCapture={dismissHint} className="absolute inset-x-0 inset-y-0 mx-auto w-[min(448px,calc(100vw-720px))]">
          {desktop && stageEl}
          <div className="pointer-events-none absolute inset-x-0 bottom-[25px] z-10"><Controls stage={stage} /></div>
        </section>
        {/* затемнение снизу — статичный градиент поверх колонки, без blur и без анимаций */}
        <section aria-label={t("catalog.card.list")} className="absolute bottom-[25px] right-[24px] top-0 w-[330px]">
          <div className="no-scrollbar flex h-full flex-col gap-[6px] overflow-y-auto overscroll-contain pb-[72px] pt-[26px]">
            {PRODUCTS.map((p) => <ProductCard key={p.slug} p={p} onAddItem={addItem} />)}
          </div>
          <div aria-hidden data-cards-fade className="pointer-events-none absolute inset-x-0 bottom-0 h-[72px] bg-gradient-to-t from-bg to-transparent" />
        </section>
      </div>
    </>
  );
}
