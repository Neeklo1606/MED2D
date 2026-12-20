"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { preload } from "react-dom";
import hero from "../../public/hero/hero.json";
import { getField as t } from "@/content/registry";

/**
 * Первый экран-прокрутка: камера облетает модель и подъезжает к ткани (кадры ролика на canvas).
 *
 * - Пока JS не пришёл, виден первый кадр (`<picture>`, LCP) и первая глава — разметка с сервера, без сдвигов.
 * - Прогресс прокрутки секции → номер кадра и прозрачность глав. Всё пишется в `style` напрямую
 *   в requestAnimationFrame, без setState (no-jank-web, п. 4).
 * - Кадры грузятся после `load`: каждый 8-й, 4-й, 2-й, затем остальные, 4 потока, `decode()` до рисования.
 *   Рисуется ближайший загруженный. Экономия трафика / слабое устройство → только чётные кадры.
 * - prefers-reduced-motion: кадры не грузятся (статичный первый кадр), главы сменяются только прозрачностью.
 * - Телефон и узкие окна (ширина < высоты) берут вертикальный набор `m`, остальные — `d`.
 */
type Set = { count: number; w: number; h: number; v: number };
const SETS = hero as unknown as { d: Set; m: Set };
const pad = (i: number) => String(i).padStart(3, "0");
const frameUrl = (kind: "d" | "m", i: number) => `/hero/${kind}/${pad(i)}.webp?v=${SETS[kind].v}`;

/**
 * Кадр: загрузка + decode(). Safari под нехваткой памяти отклоняет decode() у уже загруженной картинки;
 * такой кадр всё равно годится (drawImage разберёт его сам), поэтому не выбрасываем его. Сетевой сбой — одна повторная попытка.
 */
async function loadFrame(src: string, retry = 1): Promise<HTMLImageElement | null> {
  const img = new Image();
  img.decoding = "async";
  const loaded = new Promise<boolean>((res) => { img.onload = () => res(true); img.onerror = () => res(false); });
  img.src = src;
  try { await img.decode(); return img; } catch { /* Safari: см. выше */ }
  if ((await loaded) || (img.complete && img.naturalWidth > 0)) return img;
  return retry > 0 ? loadFrame(src, retry - 1) : null;
}

/** Где на первом кадре обувь (доли кадра): там стоит ссылка-точка на сабо. */
const FEET = { d: { x: 0.765, y: 0.925 }, m: { x: 0.655, y: 0.94 } };

/** Границы глав по прогрессу прокрутки (0..1). */
const CH = [0, 0.19, 0.4, 0.61, 0.82, 1];
const FADE = 0.05;

/**
 * Прозрачность главы: старая глава успевает исчезнуть до границы, новая проявляется после неё.
 * Главы стоят на одном месте экрана, поэтому одновременное проявление давало двойной текст.
 */
function chapterOpacity(i: number, p: number) {
  const a = CH[i], b = CH[i + 1];
  const inA = i === 0 ? 1 : Math.min(1, Math.max(0, (p - a) / FADE));
  const outB = i === CH.length - 2 ? 1 : Math.min(1, Math.max(0, (b - p) / FADE));
  return Math.min(inA, outB);
}

export default function HeroStory() {
  // первый кадр — LCP: <link rel=preload> в <head>, каждому экрану только свой набор
  preload(frameUrl("m", 0), { as: "image", fetchPriority: "high", media: "(orientation: portrait)" });
  preload(frameUrl("d", 0), { as: "image", fetchPriority: "high", media: "(orientation: landscape)" });
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const chapters = useRef<(HTMLDivElement | null)[]>([]);
  const bar = useRef<HTMLDivElement>(null);
  const hint = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const sabo = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const sec = section.current, cv = canvas.current;
    if (!sec || !cv) return;
    const ctx = cv.getContext("2d", { alpha: false });
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const kind: "d" | "m" = window.innerWidth < window.innerHeight ? "m" : "d";
    const set = SETS[kind];
    const N = set.count;
    const nav = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string }; deviceMemory?: number };
    // Safari не сообщает память устройства и хуже держит сотни разобранных кадров: берём каждый второй
    const safari = /^((?!chrome|chromium|crios|fxios|android|edg).)*safari/i.test(navigator.userAgent);
    const lite = safari || !!nav.connection?.saveData || /(^|-)2g|3g/.test(nav.connection?.effectiveType ?? "") || (nav.deviceMemory ?? 8) <= 2;
    const imgs: (HTMLImageElement | null)[] = new Array(N).fill(null);
    let alive = true;
    let raf = 0;
    let want = 0; // нужный кадр
    let drawn = -1; // нарисованный кадр
    let progress = -1;

    const size = () => {
      // холст под плотность экрана: при 1.5 на Retina кадр рисовался меньше окна и мылился. Рисуем один кадр за раз, это дёшево
      const dpr = Math.min(window.devicePixelRatio || 1, kind === "m" ? 3 : 2);
      const w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; drawn = -1; if (ctx) { ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high"; } }
      // точка на обуви: та же геометрия, что у кадра в draw()
      if (sabo.current) {
        const cw = cv.clientWidth, chh = cv.clientHeight, s = Math.max(cw / set.w, chh / set.h);
        const x = (cw - set.w * s) * (kind === "d" ? 0.62 : 0.5) + FEET[kind].x * set.w * s;
        const y = (chh - set.h * s) * (kind === "d" ? 0.3 : 0.15) + FEET[kind].y * set.h * s;
        // шапка стоит в потоке над секцией: до прокрутки низ окна за краем экрана, на компьютере держим точку в видимой части
        const seen = kind === "d" ? window.innerHeight - sec.offsetTop - 30 : Infinity;
        sabo.current.style.transform = `translate3d(${Math.round(x - 22)}px, ${Math.round(Math.min(y, chh - 24, seen) - 22)}px, 0)`;
      }
    };

    const nearest = (i: number) => {
      for (let d = 0; d < N; d++) {
        if (imgs[i - d]) return i - d;
        if (imgs[i + d]) return i + d;
      }
      return -1;
    };

    const draw = () => {
      if (!ctx) return;
      const k = nearest(want);
      if (k < 0 || k === drawn) return;
      const img = imgs[k]!;
      // object-fit: cover, фокус справа-по центру (модель в правой трети кадра)
      const s = Math.max(cv.width / img.naturalWidth, cv.height / img.naturalHeight);
      const w = img.naturalWidth * s, h = img.naturalHeight * s;
      const fx = kind === "d" ? 0.62 : 0.5;
      // по вертикали срезаем в основном низ: голова модели в верхней части кадра не должна уходить за край
      const fy = kind === "d" ? 0.3 : 0.15;
      ctx.drawImage(img, (cv.width - w) * fx, (cv.height - h) * fy, w, h);
      if (drawn < 0) cv.style.opacity = "1";
      drawn = k;
    };

    const update = () => {
      raf = 0;
      const r = sec.getBoundingClientRect();
      const span = Math.max(1, r.height - window.innerHeight);
      const p = Math.min(1, Math.max(0, -r.top / span));
      if (p !== progress) {
        progress = p;
        chapters.current.forEach((el, i) => {
          if (!el) return;
          const o = chapterOpacity(i, p);
          el.style.opacity = String(o);
          el.style.transform = reduced ? "" : `translate3d(0, ${(1 - o) * (p > (CH[i] + CH[i + 1]) / 2 ? -14 : 14)}px, 0)`;
          el.style.visibility = o < 0.01 ? "hidden" : "visible";
        });
        if (bar.current) bar.current.style.transform = `scaleX(${p})`;
        if (scrim.current) scrim.current.style.opacity = String(Math.min(1, Math.max(0, (p - 0.5) / 0.15)));
        if (sabo.current) {
          // камера уходит от обуви: точка гаснет вместе с первым движением
          const o = Math.max(0, 1 - p * 25);
          sabo.current.style.opacity = String(o);
          sabo.current.style.visibility = o < 0.01 ? "hidden" : "visible";
        }
        if (hint.current) hint.current.style.opacity = String(Math.max(0, 1 - p * 12));
        // небольшая пауза в начале: первые 3 % прокрутки модель стоит
        const pv = Math.min(1, Math.max(0, (p - 0.03) / 0.94));
        want = Math.round(pv * (N - 1));
      }
      if (!reduced) draw();
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };

    // загрузка кадров: грубо → точно
    const order: number[] = [];
    const seen = new Set<number>();
    for (const step of [8, 4, 2, 1]) {
      if (lite && step === 1) break;
      for (let i = 0; i < N; i += step) if (!seen.has(i)) { seen.add(i); order.push(i); }
    }
    if (!seen.has(N - 1)) order.splice(1, 0, N - 1);
    let cursor = 0;
    const worker = async () => {
      while (alive && cursor < order.length) {
        const i = order[cursor++];
        const img = await loadFrame(frameUrl(kind, i));
        if (!img) continue;
        if (!alive) return;
        imgs[i] = img;
        onScroll(); // перерисует, только если ближайший к нужному кадр сменился
      }
    };

    const ro = new ResizeObserver(() => { size(); drawn = -1; onScroll(); });
    ro.observe(cv);
    size();
    window.addEventListener("scroll", onScroll, { passive: true });
    update();

    let started = false;
    const start = () => {
      if (started || reduced || !alive) return;
      started = true;
      for (let k = 0; k < 4; k++) void worker();
    };
    if (!reduced) {
      if (document.readyState === "complete") setTimeout(start, 50);
      else window.addEventListener("load", () => setTimeout(start, 50), { once: true });
      // пользователь уже листает до события load — начинаем сразу
      window.addEventListener("scroll", start, { once: true, passive: true });
    }
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("scroll", start);
    };
  }, []);

  const ch = [
    { t: t("home.story.c2t"), d: t("home.story.c2d") },
    { t: t("home.story.c3t"), d: t("home.story.c3d") },
    { t: t("home.story.c4t"), d: t("home.story.c4d") },
  ];
  const set = (el: HTMLDivElement | null, i: number) => { chapters.current[i] = el; };
  const hidden = { opacity: 0, visibility: "hidden" as const };

  return (
    <section ref={section} data-hero-story aria-labelledby="hero-title" className="relative h-[380svh] md:h-[420svh]">
      <div className="sticky top-0 h-svh overflow-hidden">
        {/* окно с кадрами: телефон — под текстом, компьютер — во весь экран */}
        <div className="absolute inset-x-3 bottom-3 top-[41%] overflow-hidden rounded-[var(--radius-lg)] bg-[#ebe7e1] landscape:inset-0 landscape:rounded-none">
          <picture>
            <source media="(orientation: portrait)" srcSet={frameUrl("m", 0)} />
            <img src={frameUrl("d", 0)} alt="" aria-hidden fetchPriority="high" decoding="sync" draggable={false}
              className="absolute inset-0 size-full object-cover object-[50%_15%] landscape:object-[62%_30%]" />
          </picture>
          <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full opacity-0" />
          <Link ref={sabo} href="/product/sabo" data-hero-sabo aria-label={t("home.story.saboPin")} style={{ opacity: 0, visibility: "hidden" }}
            className="absolute left-0 top-0 grid size-11 place-items-center">
            <span className="pin-dot" />
          </Link>
          {/* подложка под текст, когда камера подъехала к ткани (компьютер): сплошной градиент, без blur */}
          <div ref={scrim} aria-hidden className="absolute inset-y-0 left-0 hidden w-[62%] bg-[linear-gradient(90deg,rgb(240_237_232/0.94)_0%,rgb(240_237_232/0.86)_48%,rgb(240_237_232/0)_100%)] opacity-0 landscape:block" />
        </div>

        {/* главы */}
        <div className="pointer-events-none absolute inset-x-0 top-0 mx-auto h-[41%] max-w-[1440px] px-5 pt-[max(76px,10svh)] landscape:inset-y-0 landscape:h-full landscape:px-10 landscape:pt-0 md:px-10">
          <div ref={(el) => set(el, 0)} data-chapter="0" className="pointer-events-auto absolute inset-x-5 top-[72px] will-change-transform landscape:inset-x-auto landscape:top-1/2 landscape:max-w-[min(620px,44vw)] landscape:-translate-y-1/2 md:inset-x-10 landscape:md:left-10">
            <p className="text-[11px] font-semibold uppercase tracking-[0.25em] text-accent">{t("home.hero.eyebrow")}</p>
            <h1 id="hero-title" className="mt-2 font-display text-[26px] font-black uppercase leading-[1.02] min-[390px]:text-[29px] landscape:text-[clamp(30px,4.2vw,60px)]">
              {t("home.hero.h1Start")} <span className="text-accent">{t("home.hero.h1Accent")}</span>
            </h1>
            <p className="mt-3 hidden max-w-md text-[15px] text-ink/70 landscape:block md:text-lg">{t("home.hero.lead")}</p>
            <div className="mt-4 flex gap-2 landscape:mt-6">
              <Link href="/catalog" className="press inline-flex min-h-11 flex-1 items-center justify-center rounded-full bg-accent whitespace-nowrap px-4 text-[14px] font-semibold text-white min-[390px]:text-[15px] landscape:min-h-12 landscape:flex-none landscape:px-6">{t("home.hero.cta")}</Link>
              <Link href="/catalog#all-products" className="press inline-flex min-h-11 flex-1 items-center justify-center rounded-full border border-ink/80 whitespace-nowrap px-4 text-[14px] font-semibold min-[390px]:text-[15px] landscape:min-h-12 landscape:flex-none landscape:px-6">{t("home.hero.secondary")}</Link>
            </div>
          </div>
          {ch.map((c, i) => (
            <div key={i} ref={(el) => set(el, i + 1)} data-chapter={i + 1} style={hidden}
              className="absolute inset-x-5 top-[72px] will-change-transform landscape:inset-x-auto landscape:left-10 landscape:top-1/2 landscape:-mt-16 landscape:max-w-[min(520px,40vw)] md:inset-x-10">
              <p className="font-display text-xs font-bold tabular-nums text-accent">0{i + 2} / 05</p>
              <h2 className="mt-2 font-display text-[24px] font-black uppercase leading-[1.05] min-[390px]:text-[27px] landscape:text-[clamp(28px,3.4vw,48px)]">{c.t}</h2>
              <p className="mt-3 max-w-md text-[15px] leading-snug text-ink/75 md:text-lg">{c.d}</p>
            </div>
          ))}
          <div ref={(el) => set(el, 4)} data-chapter="4" style={hidden}
            className="pointer-events-auto absolute inset-x-5 top-[72px] will-change-transform landscape:inset-x-auto landscape:left-10 landscape:top-1/2 landscape:-mt-20 landscape:max-w-[min(520px,40vw)] md:inset-x-10">
            <p className="font-display text-xs font-bold tabular-nums text-accent">05 / 05</p>
            <h2 className="mt-2 font-display text-[24px] font-black uppercase leading-[1.05] min-[390px]:text-[27px] landscape:text-[clamp(28px,3.4vw,48px)]">{t("home.story.c5t")}</h2>
            <p className="mt-3 max-w-md text-[15px] leading-snug text-ink/75 md:text-lg">{t("home.story.c5d")}</p>
            <Link href="/catalog" className="press mt-4 inline-flex min-h-11 items-center justify-center rounded-full bg-ink px-6 text-[15px] font-semibold text-white landscape:min-h-12">{t("home.story.c5cta")}</Link>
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
