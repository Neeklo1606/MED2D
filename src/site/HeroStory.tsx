"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { preload } from "react-dom";
import hero from "../../public/hero/hero.json";
import { COLORS } from "@/catalog/data";
import { getField as t } from "@/content/registry";
import { HeroFrames } from "./heroFrames";

/**
 * Первый экран-прокрутка «Полотно»: общий план → портрет с термокружкой → сумка и карман карго → ткань во весь кадр,
 * которую можно перекрасить в любой цвет коллекции.
 *
 * - Пока JS не пришёл, виден первый кадр (`<picture>`, LCP) и первая глава: разметка с сервера, без сдвигов.
 * - Прокрутка задаёт цель, картинка мягко её догоняет (колесо мыши не даёт рывков). Всё пишется в `style` напрямую
 *   в requestAnimationFrame, без setState на кадр (no-jank-web, п. 4).
 * - Кадры грузятся после `load`, раскодировано только окно вокруг текущего (heroFrames.ts).
 * - prefers-reduced-motion: кадры не грузятся (статичный первый кадр), главы сменяются только прозрачностью.
 * - Телефон и узкие окна (ширина < высоты) берут вертикальный набор `m`, остальные — `d`.
 */
type Kind = "d" | "m";
type Set = { count: number; w: number; h: number; v: number };
const SETS = hero as unknown as Record<Kind, Set> & { stops: number[] };
const pad = (i: number) => String(i).padStart(3, "0");
const frameUrl = (kind: Kind, i: number) => `/hero/${kind}/${pad(i)}.webp?v=${SETS[kind].v}`;
const clothUrl = (kind: Kind, color: string) => `/hero/cloth/${kind}-${color}.webp?v=${SETS[kind].v}`;

/** Цвета полотна в последней главе: вся палитра костюма. Тёмно-синий — сам ролик. */
const CLOTH = ["navy", "blue", "emerald", "lightblue", "pink", "white"] as const;
type Cloth = (typeof CLOTH)[number];
const LIGHT = new globalThis.Set<Cloth>(["lightblue", "pink", "white"]);

/** Движение камеры по прокрутке: между остановками ролик идёт, на остановке картинка стоит и читается глава. */
const MOVE: [number, number][] = [[0.04, 0.27], [0.37, 0.57], [0.67, 0.85]];
/**
 * Когда видна глава: [появление, исчезновение]. На компьютере текст лежит на кадре и ждёт остановки камеры;
 * на телефоне он над кадром, поэтому главы сменяют друг друга сразу, без пустого места.
 */
const CHAPTERS: Record<Kind, [number, number][]> = {
  d: [[-1, 0.1], [0.25, 0.4], [0.55, 0.69], [0.82, 2]],
  m: [[-1, 0.16], [0.155, 0.46], [0.455, 0.76], [0.755, 2]],
};
const FADE = 0.04;

/** Точки на вещах: глава и место на кадре (доли кадра). */
const PINS: { slug: string; label: string; ch: number; d: [number, number]; m: [number, number] }[] = [
  { slug: "sabo", label: "home.story.saboPin", ch: 0, d: [0.748, 0.94], m: [0.5, 0.94] },
  { slug: "mug", label: "home.story.mugPin", ch: 1, d: [0.706, 0.745], m: [0.36, 0.745] },
  { slug: "shopper", label: "home.story.shopperPin", ch: 2, d: [0.77, 0.7], m: [0.66, 0.7] },
];

const ease = (x: number) => x * x * (3 - 2 * x);
const between = (p: number, a: number, b: number) => Math.min(1, Math.max(0, (p - a) / (b - a)));
/** Прогресс прокрутки → номер кадра (дробный) по остановкам hero.json. */
function frameAt(p: number) {
  const s = SETS.stops;
  let f = s[0];
  MOVE.forEach(([a, b], i) => { f += (s[i + 1] - s[i]) * ease(between(p, a, b)); });
  return f;
}
/** Главы стоят на одном месте экрана: старая исчезает до того, как проявится новая. */
const chapterOpacity = ([a, b]: [number, number], p: number) => Math.min(between(p, a, a + FADE), 1 - between(p, b - FADE, b));

/** Кадр на холсте по object-fit: cover. fx, fy — какая часть кадра остаётся при обрезке. */
const FOCUS: Record<Kind, [number, number]> = { d: [0.72, 0.3], m: [0.5, 0.2] };
/** То же по высоте, пока над окном видна шапка: режем сверху, чтобы сабо остались в кадре. */
const TOP_FY = 0.52;

export default function HeroStory() {
  // первый кадр — LCP: <link rel=preload> в <head>, каждому экрану только свой набор
  preload(frameUrl("m", 0), { as: "image", fetchPriority: "high", media: "(orientation: portrait)" });
  preload(frameUrl("d", 0), { as: "image", fetchPriority: "high", media: "(orientation: landscape)" });
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const chapters = useRef<(HTMLDivElement | null)[]>([]);
  const pins = useRef<(HTMLAnchorElement | null)[]>([]);
  const bar = useRef<HTMLDivElement>(null);
  const hint = useRef<HTMLDivElement>(null);
  const cloths = useRef<HTMLDivElement>(null);
  const [color, setColor] = useState<Cloth>("navy");
  const [kind, setKind] = useState<Kind | null>(null);
  /** Полотна других цветов грузим, когда посетитель дошёл до сумки: первому экрану они не нужны. */
  const [near, setNear] = useState(false);

  useEffect(() => {
    const sec = section.current, cv = canvas.current;
    if (!sec || !cv) return;
    const ctx = cv.getContext("2d", { alpha: false });
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const kind: Kind = window.innerWidth < window.innerHeight ? "m" : "d";
    setKind(kind);
    const set = SETS[kind];
    const nav = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string }; deviceMemory?: number };
    const lite = !!nav.connection?.saveData || /(^|-)2g|3g/.test(nav.connection?.effectiveType ?? "") || (nav.deviceMemory ?? 8) <= 2;
    let raf = 0, drawn = -1, last = 0;
    let goal = 0; // прогресс прокрутки
    let p = -1; // показанный прогресс: догоняет goal
    let warned = false;
    const frames = new HeroFrames(set.count, (i) => frameUrl(kind, i), lite ? 2 : 1, () => kick());

    // Компьютер: шапка стоит в потоке над секцией, и до прокрутки низ окна (сабо) был бы за краем экрана.
    // Пока шапка видна, кадр вписан в видимую высоту и дорастает до полного окна вместе с прокруткой.
    let off = 0;
    /** Масштаб и левый верхний угол кадра в CSS-пикселях окна. */
    const geo = (iw: number, ih: number) => {
      const cw = cv.clientWidth, ch = cv.clientHeight - off, s = Math.max(cw / iw, ch / ih), [fx, fy] = FOCUS[kind];
      return { s, x: (cw - iw * s) * fx, y: (ch - ih * s) * (off ? fy + (TOP_FY - fy) * Math.min(1, off / 68) : fy) };
    };
    const place = () => {
      const { s, x, y } = geo(set.w, set.h);
      PINS.forEach((pin, i) => {
        const el = pins.current[i];
        if (el) el.style.transform = `translate3d(${Math.round(x + pin[kind][0] * set.w * s - 22)}px, ${Math.round(Math.min(y + pin[kind][1] * set.h * s, cv.clientHeight - off - 24) - 22)}px, 0)`;
      });
    };
    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, kind === "m" ? 3 : 2);
      const w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; drawn = -1; if (ctx) { ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high"; } }
      place();
    };

    const draw = () => {
      if (!ctx || reduced) return;
      const hit = frames.near(Math.round(frameAt(p)));
      if (!hit || hit.i === drawn) return;
      const { bmp } = hit, { s, x, y } = geo(bmp.width, bmp.height), k = cv.width / cv.clientWidth;
      ctx.drawImage(bmp, x * k, y * k, bmp.width * s * k, bmp.height * s * k);
      if (drawn < 0) cv.style.opacity = "1";
      drawn = hit.i;
    };

    const paint = () => {
      chapters.current.forEach((el, i) => {
        if (!el) return;
        const ch = CHAPTERS[kind][i], o = chapterOpacity(ch, p), hide = o < 0.01;
        el.style.opacity = String(o);
        el.style.transform = reduced ? "" : `translate3d(0, ${((1 - o) * (p > ch[1] - FADE * 2 ? -18 : 18)).toFixed(1)}px, 0)`;
        el.style.visibility = hide ? "hidden" : "visible";
      });
      PINS.forEach((pin, i) => {
        const el = pins.current[i];
        if (!el) return;
        // точка видна, только пока камера стоит на своей вещи
        const [a, b] = pin.ch === 0 ? [-1, 0.04] : [MOVE[pin.ch - 1][1], MOVE[pin.ch][0]];
        const o = reduced && pin.ch ? 0 : Math.min(between(p, a, a + 0.015), 1 - between(p, b, b + 0.015));
        el.style.opacity = String(o);
        el.style.visibility = o < 0.01 ? "hidden" : "visible";
      });
      if (cloths.current) { const o = between(p, 0.85, 0.88); cloths.current.style.opacity = String(o); }
      if (bar.current) bar.current.style.transform = `scaleX(${p.toFixed(4)})`;
      if (hint.current) hint.current.style.opacity = String(Math.max(0, 1 - p * 14));
      if (p > 0.45 && !warned) { warned = true; setNear(true); }
    };

    const tick = (now: number) => {
      raf = 0;
      const dt = Math.min(64, Math.max(1, now - last || 16));
      last = now;
      // догоняем прокрутку за ~110 мс; палец на телефоне уже плавный, там задержка короче
      const k = reduced || p < 0 ? 1 : 1 - Math.exp(-dt / (kind === "m" ? 45 : 110));
      const next = Math.abs(goal - p) < 0.0004 ? goal : p + (goal - p) * k;
      if (next !== p) { p = next; paint(); }
      draw();
      if (p !== goal) raf = requestAnimationFrame(tick);
    };
    function kick() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } }
    const onScroll = () => {
      const r = sec.getBoundingClientRect();
      const o = kind === "d" && !reduced ? Math.min(120, Math.max(0, r.top)) : 0;
      if (o !== off) { off = o; drawn = -1; place(); }
      goal = Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - window.innerHeight)));
      kick();
    };

    const ro = new ResizeObserver(() => { size(); drawn = -1; onScroll(); });
    ro.observe(cv);
    size();
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    let started = false;
    const start = () => { if (!started && !reduced) { started = true; frames.load(); } };
    let timer = 0;
    const later = () => { timer = window.setTimeout(start, 50); };
    if (document.readyState === "complete") later();
    else window.addEventListener("load", later, { once: true });
    // посетитель уже листает до события load: начинаем сразу
    window.addEventListener("scroll", start, { once: true, passive: true });
    return () => {
      frames.destroy();
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      ro.disconnect();
      window.removeEventListener("load", later);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("scroll", start);
    };
  }, []);

  const hidden = { opacity: 0, visibility: "hidden" as const };
  // место глав: телефон — над окном с кадром, компьютер — слева внизу, где фон всегда чистый
  const place = "absolute inset-x-5 top-[72px] md:inset-x-10 will-change-transform landscape:inset-x-auto landscape:bottom-[11svh] landscape:top-auto landscape:left-10";
  const h2 = "font-display text-[26px] font-black uppercase leading-[1.04] min-[390px]:text-[30px] md:text-[46px] landscape:text-[clamp(30px,3.9vw,60px)]";
  const p = "mt-3 max-w-md text-[15px] leading-snug text-ink/75 md:text-lg";
  const onCloth = LIGHT.has(color) ? "landscape:text-ink" : "landscape:text-white";

  return (
    <section ref={section} data-hero-story aria-labelledby="hero-title" className="relative h-[400svh] md:h-[460svh]">
      <div className="sticky top-0 h-svh overflow-hidden">
        {/* окно с кадрами: телефон — под текстом, компьютер — во весь экран */}
        <div className="absolute inset-x-3 bottom-3 top-[41%] overflow-hidden rounded-[var(--radius-lg)] bg-[#e6ddd5] landscape:inset-0 landscape:rounded-none">
          <picture>
            <source media="(orientation: portrait)" srcSet={frameUrl("m", 0)} />
            <img src={frameUrl("d", 0)} alt="" aria-hidden fetchPriority="high" decoding="sync" draggable={false}
              className="absolute inset-0 size-full object-cover object-[50%_20%] landscape:object-[72%_30%] lg:landscape:h-[calc(100%-68px)] lg:landscape:object-[72%_52%] motion-reduce:lg:landscape:h-full" />
          </picture>
          <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full opacity-0" />
          {/* полотно в других цветах: поверх последнего кадра, смена только прозрачностью */}
          <div ref={cloths} aria-hidden className="pointer-events-none absolute inset-0 opacity-0">
            {near && kind && CLOTH.filter((c) => c !== "navy").map((c) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={c} src={clothUrl(kind, c)} alt="" draggable={false} decoding="async" data-cloth={c}
                className={`absolute inset-0 size-full object-cover object-[50%_20%] transition-opacity duration-500 ease-out motion-reduce:transition-none landscape:object-[72%_30%] ${c === color ? "opacity-100" : "opacity-0"}`} />
            ))}
          </div>
          {PINS.map((pin, i) => (
            <Link key={pin.slug} ref={(el) => { pins.current[i] = el; }} href={`/product/${pin.slug}`} data-hero-pin={pin.slug} aria-label={t(pin.label)} style={hidden}
              className="absolute left-0 top-0 grid size-11 place-items-center">
              <span className="pin-dot" />
            </Link>
          ))}
        </div>

        {/* главы */}
        <div className="pointer-events-none absolute inset-x-0 top-0 mx-auto h-[41%] max-w-[1440px] landscape:inset-y-0 landscape:h-full">
          <div ref={(el) => { chapters.current[0] = el; }} data-chapter="0" className={`pointer-events-auto ${place} landscape:max-w-[min(660px,47vw)]`}>
            <p className="text-[11px] font-semibold uppercase tracking-[0.25em] text-accent">{t("home.hero.eyebrow")}</p>
            <h1 id="hero-title" className="mt-2 font-display text-[26px] font-black uppercase leading-[1.02] min-[390px]:text-[29px] md:text-[48px] landscape:text-[clamp(30px,4.2vw,64px)]">
              {t("home.hero.h1Start")} <span className="text-accent">{t("home.hero.h1Accent")}</span>
            </h1>
            <p className="mt-3 hidden max-w-md text-[15px] text-ink/70 landscape:block md:text-lg">{t("home.hero.lead")}</p>
            <div className="mt-4 flex gap-2 landscape:mt-6">
              <Link href="/catalog" className="press inline-flex min-h-11 flex-1 items-center justify-center rounded-full bg-accent whitespace-nowrap px-4 text-[14px] font-semibold text-white min-[390px]:text-[15px] landscape:min-h-12 landscape:flex-none landscape:px-6">{t("home.hero.cta")}</Link>
              <Link href="/catalog#all-products" className="press inline-flex min-h-11 flex-1 items-center justify-center rounded-full border border-ink/80 whitespace-nowrap px-4 text-[14px] font-semibold min-[390px]:text-[15px] landscape:min-h-12 landscape:flex-none landscape:px-6">{t("home.hero.secondary")}</Link>
            </div>
          </div>
          <div ref={(el) => { chapters.current[1] = el; }} data-chapter="1" style={hidden} className={`${place} landscape:max-w-[min(640px,42vw)]`}>
            <h2 className={h2}>{t("home.story.c2t")}</h2>
            <p className={p}>{t("home.story.c2d")}</p>
          </div>
          <div ref={(el) => { chapters.current[2] = el; }} data-chapter="2" style={hidden} className={`pointer-events-auto ${place} landscape:max-w-[min(560px,42vw)]`}>
            <h2 className={h2}>{t("home.story.c4t")}</h2>
            <p className={p}>{t("home.story.c4d")}</p>
          </div>
          <div ref={(el) => { chapters.current[3] = el; }} data-chapter="3" style={hidden} className={`pointer-events-auto ${place} transition-colors duration-500 landscape:max-w-[min(640px,50vw)] ${onCloth}`}>
            <h2 className={h2}>{t("home.story.c3t")}</h2>
            <div role="group" aria-label={t("home.story.c3t")} className="-ml-1.5 mt-3 flex landscape:mt-5">
              {CLOTH.map((c) => (
                <button key={c} type="button" data-cloth-pick={c} aria-pressed={c === color} aria-label={COLORS[c].name} title={COLORS[c].name} onClick={() => setColor(c)}
                  className="press grid size-11 place-items-center rounded-full landscape:size-12">
                  <span className={`block size-7 rounded-full border border-black/15 landscape:size-8 ${c === color ? "outline-2 outline-offset-2 outline-current" : "ring-1 ring-white/50"}`} style={{ background: COLORS[c].hex }} />
                </button>
              ))}
            </div>
            <p className="mt-3 hidden max-w-md text-lg leading-snug opacity-85 landscape:block">{t("home.story.c5d")}</p>
            <Link href="/catalog" className="press mt-3 inline-flex min-h-11 items-center justify-center rounded-full bg-accent px-6 text-[15px] font-semibold text-white landscape:mt-6 landscape:min-h-12 landscape:bg-white landscape:text-ink">{t("home.story.c5cta")}</Link>
          </div>
        </div>

        {/* подсказка и прогресс */}
        <div ref={hint} aria-hidden className="pointer-events-none absolute bottom-6 left-1/2 hidden -translate-x-1/2 items-center gap-2 rounded-full bg-white/85 px-3.5 py-1.5 text-[12px] text-ink/70 landscape:flex">
          <span className="hint-scroll block h-4 w-[2px] rounded-full bg-ink/50" />{t("home.story.hint")}
        </div>
        <div aria-hidden className="absolute inset-x-6 bottom-0 h-[2px] bg-ink/5 landscape:inset-x-10 landscape:bottom-4">
          <div ref={bar} className="h-full w-full origin-left bg-accent" style={{ transform: "scaleX(0)" }} />
        </div>
      </div>
    </section>
  );
}
