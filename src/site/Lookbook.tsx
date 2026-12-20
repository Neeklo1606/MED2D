"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { bySlug, COLORS, formatRub } from "@/catalog/data";
import { getField as t } from "@/content/registry";
import { ACC } from "@/configurator/looks";
import { toQuery } from "@/configurator/look";
import ProductImage from "@/shop/ProductImage";
import { CROP, LOOKS, type LookItem, type LookbookLook } from "./lookbook-data";

/**
 * Лукбук на главной: шесть готовых образов в ряд, выбранный в центре крупнее, соседние меньше и бледнее.
 * Точка на вещи показывает её название, цену и ссылку; рядом список всех вещей образа.
 *
 * Без дёрганья: двигаются только transform и opacity, фигуры собраны заранее в одну картинку на белом
 * (tools/looks/lookbook.mjs), списки вещей всех образов лежат в одной ячейке сетки, поэтому высота не меняется.
 */
const N = LOOKS.length;
const pad = (i: number) => String(i + 1).padStart(2, "0");
/** Место образа относительно выбранного по кругу: -2..3. */
const offset = (i: number, active: number) => { const d = (((i - active) % N) + N) % N; return d > N / 2 ? d - N : d; };
const SCALE = [1, 0.8, 0.68, 0.6];
const SHADE = [1, 0.5, 0.22, 0];
/** Сдвиг соседей в ширинах фигуры: крупная фигура раздвигает их. */
const SHIFT = [0, 0.86, 1.56, 2.1];

/** Точка вещи в долях фигуры. */
function pinOf(look: LookbookLook, it: LookItem) {
  const coat = !!look.look.slots.coat;
  const r = ACC.frames[`${look.look.gender}_front_${coat ? "coat" : "nocoat"}`][it.slug];
  const at = (x: number, y: number) => ({ x: (x - CROP[0]) / (CROP[1] - CROP[0]), y });
  if (it.slot === "head") return at(r.x + r.w * 0.5, r.y + r.h * 0.28);
  if (it.slot === "neck") return at(r.x + r.w * 0.5, r.y + r.h * 0.86);
  if (it.slot === "hand" || it.slot === "cup") return at(r.x + r.w * 0.5, r.y + r.h * 0.66);
  if (it.slot === "feet") return at(r.x + r.w * 0.5, r.y + r.h * 0.5);
  if (it.slot === "coat") return at(0.62, 0.5);
  if (it.slot === "top") return coat ? at(0.5, 0.44) : at(0.4, 0.3);
  return at(coat ? 0.44 : 0.57, coat ? 0.78 : 0.68);
}

const Arrow = ({ flip = false }: { flip?: boolean }) => (
  <svg viewBox="0 0 24 24" className={`size-5 ${flip ? "-scale-x-100" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12h14M13 6l6 6-6 6" /></svg>
);

export default function Lookbook() {
  // prev нужен, чтобы образ, который переходит с одного края ряда на другой, не ехал через весь экран
  const [{ active, prev }, setState] = useState({ active: 0, prev: 0 });
  const [pick, setPick] = useState<string | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; dx: number; on: boolean } | null>(null);
  const swiped = useRef(false);
  const go = (i: number) => { setPick(null); setState((s) => { const n = ((i % N) + N) % N; return n === s.active ? s : { active: n, prev: s.active }; }); };
  const cur = LOOKS[active];

  /** Палец ведёт ряд напрямую через style, без перерисовки React. */
  const move = (dx: number, animate: boolean) => {
    const el = strip.current;
    if (!el) return;
    el.style.transition = animate ? "transform 420ms cubic-bezier(0.22, 1, 0.36, 1)" : "none";
    el.style.transform = dx ? `translate3d(${dx}px, 0, 0)` : "";
  };
  const end = (e: React.PointerEvent, cancel = false) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.on) return;
    move(0, true);
    swiped.current = true;
    setTimeout(() => { swiped.current = false; }, 0); // клик после свайпа не выбирает вещь
    if (!cancel && Math.abs(d.dx) > 44) go(active + (d.dx < 0 ? 1 : -1));
  };

  const arrows = (
    <>
      <button type="button" data-look-prev aria-label={t("home.looks.prev")} onClick={() => go(active - 1)} className="press grid size-11 shrink-0 place-items-center rounded-full border border-line bg-surface"><Arrow flip /></button>
      <button type="button" data-look-next aria-label={t("home.looks.next")} onClick={() => go(active + 1)} className="press -ml-1 grid size-11 shrink-0 place-items-center rounded-full bg-ink text-white"><Arrow /></button>
    </>
  );

  return (
    <div data-lookbook className="relative grid grid-cols-[minmax(0,1fr)] overflow-clip rounded-[var(--radius-lg)] bg-surface lg:h-[min(760px,86svh)] lg:min-h-[600px] lg:grid-cols-[270px_minmax(0,1fr)_312px] xl:grid-cols-[300px_minmax(0,1fr)_340px]">
      {/* слева: заголовок и выбор образа */}
      <div className="relative z-20 px-5 pt-6 md:px-8 lg:flex lg:bg-surface lg:flex-col lg:justify-between lg:pb-8 lg:pr-0 lg:pt-9">
        <div>
          <h2 id="looks-title" className="font-display text-2xl font-black uppercase leading-tight md:text-4xl lg:text-[30px] xl:text-[34px]">{t("home.looks.title")}</h2>
          <p className="mt-2 max-w-sm text-[15px] leading-snug text-muted md:text-base lg:mt-4">{t("home.looks.lead")}</p>
          <div className="mt-6 hidden gap-3 lg:flex">{arrows}</div>
        </div>
        <ol className="hidden lg:block">
          {LOOKS.map((l, i) => (
            <li key={l.id}>
              <button type="button" aria-current={i === active} onClick={() => go(i)}
                className={`flex min-h-11 w-full items-center gap-3 text-left text-[14px] leading-tight ${i === active ? "font-semibold text-ink" : "text-muted hover:text-ink"}`}>
                <span className="w-6 shrink-0 font-display text-[12px] font-bold tabular-nums">{pad(i)}</span>
                <span aria-hidden className="relative h-px w-6 shrink-0 bg-line"><span className={`absolute inset-x-0 -top-px h-[3px] origin-left rounded-full bg-accent transition-transform duration-300 ease-out ${i === active ? "scale-x-100" : "scale-x-0"}`} /></span>
                <span>{t(`home.looks.${l.id}`)}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>

      {/* в центре: ряд моделей */}
      <div role="group" aria-roledescription="карусель" aria-label={t("home.looks.title")} data-lookbook-stage
        className="relative mt-3 h-[min(560px,66svh)] min-h-[400px] select-none [touch-action:pan-y] md:h-[640px] lg:mt-0 lg:h-auto"
        onKeyDown={(e) => { if (e.key === "ArrowLeft") go(active - 1); if (e.key === "ArrowRight") go(active + 1); if (e.key === "Escape") setPick(null); }}
        onPointerDown={(e) => { if (e.button === 0) drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, on: false }; }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || d.id !== e.pointerId) return;
          d.dx = e.clientX - d.x;
          if (!d.on && Math.abs(d.dx) > 8 && Math.abs(d.dx) > Math.abs(e.clientY - d.y)) { d.on = true; e.currentTarget.setPointerCapture(e.pointerId); }
          if (d.on) move(d.dx * 0.6, false);
        }}
        onPointerUp={(e) => end(e)} onPointerCancel={(e) => end(e, true)}
        onClickCapture={(e) => { if (swiped.current) { e.preventDefault(); e.stopPropagation(); } }}>
        {/* края ряда растворяются в фоне: соседние модели не заходят под текст и список */}
        <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 z-20 hidden w-16 bg-[linear-gradient(90deg,#fff,rgb(255_255_255/0))] lg:block" />
        <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 z-20 hidden w-16 bg-[linear-gradient(270deg,#fff,rgb(255_255_255/0))] lg:block" />
        <div ref={strip} className="absolute inset-x-0 bottom-5 top-2 lg:bottom-9 lg:top-7">
          {LOOKS.map((l, i) => {
            const o = offset(i, active), a = Math.abs(o), jump = Math.abs(o - offset(i, prev)) > 3;
            return (
              <div key={l.id} data-look={l.id} data-offset={o}
                className={`absolute bottom-0 left-1/2 h-full origin-bottom ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${jump ? "transition-opacity" : "transition-[transform,opacity]"} duration-[420ms]`}
                style={{ aspectRatio: "9 / 20", transform: `translate3d(${-50 + Math.sign(o) * SHIFT[a] * 100}%, 0, 0) scale(${SCALE[a]})`, opacity: SHADE[a], zIndex: 10 - a, pointerEvents: a > 2 ? "none" : undefined }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/lookbook/${l.id}-sm.webp?v=1`} srcSet={`/lookbook/${l.id}-sm.webp?v=1 360w, /lookbook/${l.id}.webp?v=1 675w`} sizes="(min-width: 1024px) 320px, 260px"
                  width={675} height={1500} alt={a === 0 ? `${t(`home.looks.${l.id}`)}: ${l.items.map((x) => bySlug.get(x.slug)?.title).join(", ")}` : ""}
                  loading="lazy" decoding="async" draggable={false} className="absolute inset-0 size-full object-contain object-bottom" />
                <span aria-hidden className="pointer-events-none absolute inset-x-[14%] -bottom-[1.6%] h-[3.4%] rounded-[50%] bg-[radial-gradient(closest-side,rgb(0_0_0/0.2),rgb(0_0_0/0))] mix-blend-multiply" />
                {a > 0 && <button type="button" tabIndex={-1} aria-hidden onClick={() => go(i)} className="absolute inset-0" />}
              </div>
            );
          })}

          {/* точки выбранного образа: отдельный слой, соседям точки не нужны */}
          <div key={cur.id} className="pins-in pointer-events-none absolute bottom-0 left-1/2 z-20 h-full -translate-x-1/2" style={{ aspectRatio: "9 / 20" }}>
            {cur.items.map((it) => {
              const p = pinOf(cur, it), prod = bySlug.get(it.slug), on = pick === it.slug;
              if (!prod) return null;
              // подсказка открывается к центру экрана, у нижних вещей вверх
              const up = p.y > 0.75;
              return (
                <div key={it.slug} className={`absolute ${on ? "z-30" : ""}`} style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}>
                  {/* у сабо нажимается вся обувь, а не только точка */}
                  <button type="button" data-pin={it.slug} aria-pressed={on} aria-label={`${prod.title}, ${COLORS[it.color]?.name}`} onClick={() => setPick(on ? null : it.slug)}
                    className={`pointer-events-auto absolute grid -translate-x-1/2 -translate-y-1/2 place-items-center ${it.slot === "feet" ? "h-11 w-[104px] md:w-[130px]" : "size-11"}`}>
                    <span className="pin-dot" />
                  </button>
                  <div data-pin-card={it.slug} inert={!on}
                    className={`pointer-events-none absolute left-0 w-[184px] -translate-x-1/2 transition-[opacity,visibility] duration-150 ${up ? "bottom-6" : "top-6"} ${on ? "visible opacity-100" : "invisible opacity-0"}`}>
                    <Link href={it.href} className={`${on ? "pointer-events-auto" : ""} block rounded-[14px] bg-ink px-3.5 py-2.5 text-white shadow-[0_8px_24px_rgb(0_0_0/0.22)]`}>
                      <span className="block text-[13px] font-semibold leading-tight">{prod.title}</span>
                      <span className="mt-1 flex items-center justify-between gap-2 text-[12px] text-white/75">
                        <span>{prod.priceRub === null ? COLORS[it.color]?.name : formatRub(prod.priceRub)}</span>
                        <span className="font-semibold text-white underline underline-offset-2">{t("home.looks.open")}</span>
                      </span>
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* телефон и планшет: номер, полоса, название, стрелки */}
      <div className="relative z-30 flex items-center gap-3 px-5 md:px-8 lg:hidden">
        <div className="min-w-0 flex-1">
          {/* div, а не p: у p в globals.css text-wrap, он отменяет перенос в одну строку, и кнопки рядом прыгали */}
          <div className="font-display text-[12px] font-bold leading-none tabular-nums text-accent">{pad(active)} / {pad(N - 1)}</div>
          <div className="mt-1.5 truncate text-[15px] font-semibold leading-tight">{t(`home.looks.${cur.id}`)}</div>
          <div aria-hidden className="mt-2 h-[2px] overflow-hidden rounded-full bg-line"><div className="h-full w-full origin-left bg-accent transition-transform duration-300 ease-out" style={{ transform: `scaleX(${(active + 1) / N})` }} /></div>
        </div>
        {arrows}
      </div>

      {/* справа: вещи образа. Списки всех образов в одной ячейке, виден один: высота постоянная */}
      <div className="relative z-20 grid grid-cols-[minmax(0,1fr)] px-3 pb-3 pt-4 md:px-6 md:pb-6 lg:bg-surface lg:py-6 lg:pl-0 lg:pr-6">
        {LOOKS.map((l, i) => {
          const on = i === active;
          return (
            <div key={l.id} data-look-panel={l.id} inert={!on} aria-hidden={!on}
              className={`flex min-w-0 flex-col rounded-[18px] bg-bg p-3 transition-[opacity,visibility] duration-200 [grid-area:1/1] lg:p-4 ${on ? "visible opacity-100" : "invisible opacity-0"}`}>
              <p className="flex items-baseline justify-between px-1 text-[15px] font-semibold">{t("home.looks.inLook")}<span className="text-[13px] font-normal tabular-nums text-muted">{l.items.length} вещей</span></p>
              <ul className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-1.5 md:max-lg:grid-cols-2 lg:mt-3">
                {l.items.map((it) => {
                  const prod = bySlug.get(it.slug);
                  if (!prod) return null;
                  return (
                    <li key={it.slug}>
                      <Link href={it.href} data-look-item={it.slug}
                        className={`press flex min-h-[64px] items-center gap-3 rounded-[12px] bg-surface p-2 pr-3 ring-inset ${on && pick === it.slug ? "ring-2 ring-accent" : "hover:ring-1 hover:ring-ink/20"}`}>
                        <ProductImage slug={it.slug} color={it.color} className="size-12 shrink-0 lg:size-14" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[14px] font-semibold leading-tight">{prod.title}</span>
                          <span className="mt-1 flex items-center gap-1.5 text-[12.5px] text-muted">
                            <span aria-hidden className="size-2.5 rounded-full ring-1 ring-black/10" style={{ background: COLORS[it.color]?.hex }} />{COLORS[it.color]?.name}
                          </span>
                        </span>
                        {prod.priceRub !== null && <span className="shrink-0 text-[13px] font-semibold tabular-nums">{formatRub(prod.priceRub)}</span>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
              <Link href={`/catalog?${toQuery(l.look)}`} data-look-try className="press mt-3 inline-flex min-h-12 items-center justify-center rounded-full bg-accent px-6 font-semibold text-white lg:mt-auto">{t("home.looks.tryOn")}</Link>
            </div>
          );
        })}
      </div>
    </div>
  );
}
