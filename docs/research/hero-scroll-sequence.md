# Первый экран «видео по прокрутке» (кадры на canvas) — исследование и реализация для MEDFORM

Дата: 18.12.2026. Для: агент, который переделывает главную med.neeklo.ru. Стек MEDFORM: Next.js 16 App Router, React 19,
Tailwind 4, Zustand, three/R3F. **GSAP, motion и Lenis в проекте нет — и для этого блока они не нужны.**

Короткий вывод: делаем **последовательность WebP-кадров на `<canvas>` внутри `sticky`-секции**, прогресс считаем сами
в `requestAnimationFrame`, загрузчик кадров — тот же, что уже есть в `src/configurator/renderers/spinPlayer.ts`
(шаг 8 → 4 → 2 → 1, не больше 6 запросов, `img.decode()`). Видео-скраб через `currentTime` — только как запасной вариант.

---

## 1. Что есть на GitHub (проверено 18.12.2026)

| Решение | Звёзды / последнее обновление | Подход | Safari iOS | Вес | Предзагрузка | Вердикт |
|---|---|---|---|---|---|---|
| [greensock/GSAP](https://github.com/greensock/GSAP) + хелпер [imageSequence](https://gsap.com/docs/v3/HelperFunctions/helpers/imageSequenceScrub) | 32,5k / ноя 2026 | ScrollTrigger `scrub` твинит `{frame}`, `onUpdate` рисует `drawImage` | хорошо, если не использовать `pin` (в Safari пин дёргается) | ~70 КБ (core+ScrollTrigger) | **нет**: все `new Image()` сразу, без `decode()`, недогруженный кадр рисуется пустым | эталон простоты; в чистом виде — нет |
| [dkaoster/scrolly-video](https://github.com/dkaoster/scrolly-video) (npm `scrolly-video` 0.0.24) | 1,1k / фев 2026 | видео; в Chrome — WebCodecs раскладывает MP4 в кадры и рисует на canvas, иначе `video.currentTime` | в Safari принудительно режим `currentTime`; при энергосбережении iOS **не работает вообще** (сказано в README) | 15 МБ в npm (обёртки React/Vue/Svelte, mp4box) | ролик целиком, кадры держит как `VideoFrame` в памяти | хорош для длинных роликов на десктопе; для iPhone не наш |
| [m5kr1pka/canvas-scroll-clip](https://github.com/m5kr1pka/canvas-scroll-clip) | 117 / 2024 | кадры на canvas, sticky-обёртка | норм. | 0 зависимостей | `Promise.all` — **ничего не показывает, пока не загрузит все кадры**; рисует на каждое событие scroll без rAF; высоту секции ставит в px после загрузки → прыжок вёрстки | пример того, как не надо |
| [darkroomengineering/lenis](https://github.com/darkroomengineering/lenis) | 17,9k / дек 2026 | плавная прокрутка (не кадры) | `syncTouch` нестабилен на iOS < 16, в Safari ограничение 60 fps (README); на iOS лучше нативная прокрутка | ~10 КБ | — | **не подключать** ради героя: нативная инерция iOS лучше |
| [darkroomengineering/tempus](https://github.com/darkroomengineering/tempus) | 366 / дек 2026 | один общий rAF на всё приложение | — | <2 КБ | — | идея полезна: один цикл на страницу |
| [motiondivision/motion](https://github.com/motiondivision/motion) | 36,9k / дек 2026 | `useScroll` → `useTransform` (motion value без ререндера) | хорошо | ~30–40 КБ | — | удобно, но в MEDFORM его нет; ставить ради одного блока не нужно |
| Codrops: [OPTIKKA, от видео к кадрам](https://tympanus.net/codrops/2025/10/16/creating-smooth-scroll-synchronized-animation-for-optikka-from-html5-video-to-frame-sequences/) (Zajno, Awwwards) | статья 2025 | сначала было видео + ScrollTrigger → ушли на WebP-кадры из-за артефактов сжатия и дёрганья на телефонах | стабильно | — | первые 10 кадров сразу, остальные очередью; при прокрутке догружают 5 кадров **по направлению** | лучший живой разбор; отдельные наборы кадров для компьютера/планшета/телефона |
| CSS `animation-timeline: scroll()` | — | без JS | в WebKit без ускорения, дёргается (наш навык no-jank-web) | 0 | — | не использовать |

Вывод по сравнению:
- **Кадры на canvas** — единственный способ, который одинаково ровно идёт назад и вперёд и в Safari iOS. Видео назад
  нормально не играет (`playbackRate` не бывает отрицательным), а `currentTime`-скраб требует кодирования «каждый кадр
  ключевой» (`-g 1`), иначе в Safari рывки, — и файл от этого раздувается.
- Готовой библиотеки, которая делает всё правильно (прогрессивная загрузка + decode + DPR + ресайз + reduced-motion +
  мобильный набор), **нет**. Пишем свой компонент на ~150 строк, у нас уже есть 2/3 кода (`spinPlayer.ts`).

## 2. Как устроены лучшие (что берём)

**GSAP imageSequence** — главное достоинство: рисует **только когда сменился номер кадра**
(`if (frame !== curFrame)`), прогресс — обычное число, рисование отдельно от событий. Минус: нет предзагрузки и
`decode()`, недогруженный кадр = пустота; canvas не масштабируется под экран.

**ScrollyVideo** — достоинства: сглаживание к цели (`transitionSpeed`), `object-fit: cover` вручную. Ошибки, которые
не повторяем: в `paintCanvasFrame` на **каждом** кадре заново ставит `canvas.width/height` (это сброс контекста и
перевыделение памяти — дорого); держит все кадры как `VideoFrame` (сотни МБ на длинном ролике).

**OPTIKKA (Codrops)** — достоинства: `fps=30` → WebP q80; отдельные наборы под брейкпоинты (на телефоне меньше кадров);
стартовая петля, пока человек не начал крутить; догрузка по направлению прокрутки; cover-расчёт с учётом DPR.

## 3. Правильная реализация для Next.js (без дёрганья)

Правила (из навыка `no-jank-web` + разбор выше):
1. **Секция** `relative h-[300svh] max-md:h-[220svh]`, внутри `sticky top-0 h-svh overflow-hidden`. Никакого `pin`.
2. **Постер** — обычный `<img>` первого кадра с `fetchPriority="high"` (это LCP). Canvas лежит поверх и
   проявляется `opacity` после первой отрисовки. Пока JS не пришёл — человек видит правильную картинку, ничего не прыгает.
3. **Canvas вне React-ререндеров**: никакого `useState` на прогресс/кадр. Всё в `useRef` и прямой записи в
   `style.transform`/`style.opacity`. React рендерит компонент один раз.
4. **Один цикл `requestAnimationFrame`**, который крутится, только пока секция на экране (`IntersectionObserver`).
   Слушатель `scroll` — `passive`, он лишь ставит флаг «надо пересчитать». В кадре: один `getBoundingClientRect()`
   секции → прогресс 0…1 → номер кадра → `drawImage` **только если номер сменился**.
5. **Нужный кадр ещё не загружен → рисуем ближайший загруженный** (прокрутка не «замирает» и не мигает пустотой).
6. **Размер холста** меняется только в `ResizeObserver`: `canvas.width = cssW * dpr`, `dpr = min(devicePixelRatio, 2)`
   на компьютере и `min(dpr, 1.5)` на телефоне. Cover-расчёт (как `object-fit: cover`) — в функции рисования.
7. **Загрузка** после события `load` страницы (герой не должен красть полосу у постера, шрифтов и CSS):
   кадр 0 → каждый 8-й → 4-й → 2-й → остальные, ≤ 6 запросов, `await img.decode()` перед тем, как кадр считается готовым
   (иначе Safari распаковывает картинку прямо в момент прокрутки — это и есть рывок).
8. **Телефон — свой набор кадров** (вертикальный вырез 9:16 или 3:4, меньше кадров). Выбор набора — по
   `matchMedia` **после монтирования** (в первом рендере нельзя — ошибка гидрации); постер — через `<picture><source media>`.
9. **`prefers-reduced-motion: reduce`** и `navigator.connection.saveData` → кадры не грузим вообще, остаётся постер,
   подписи видны сразу.
10. **Текст поверх** — главы по прогрессу, только `opacity` и `translate3d`, без blur, без `letter-spacing`, без
    масштабирования canvas больше чем в 1,08 раза (мылится).
11. **Кеш**: кадры с версией в имени папки (`/hero/v3/d/0001.webp`) и заголовок `Cache-Control: public,
    max-age=31536000, immutable` — добавить правило в `next.config.ts` → `headers()` для `/hero/:path*`.
    Service worker (`public/sw.js`) кадры **не кеширует** (сотни файлов забьют Cache Storage) — проверить, что `/hero/`
    не попадает в cache-first ветку.
12. Пока страница стоит и человек не начал крутить — можно проиграть **короткую петлю первых 1–2 секунд** из тех же
    кадров (как OPTIKKA) или короткий MP4 (H.264, `muted playsInline`), затем пауза и canvas.

### Бюджет кадров

| | Компьютер | Телефон |
|---|---|---|
| Размер кадра | 1600×900 (16:9) | 720×1280 (9:16) или 750×1000 |
| Кадров | 120–200 (≈ 12–15 кадров на секунду ролика) | 80–120 |
| WebP | `-quality 60–72`, ≈ 35–60 КБ кадр | `-quality 60`, ≈ 25–40 КБ |
| Всего | **≤ 8 МБ** | **≤ 4 МБ** |

Память: каждый декодированный кадр — `ширина × высота × 4` байта (1600×900 ≈ 5,8 МБ). Браузер выгружает
распакованные `<img>`, но iOS убивает вкладку при перерасходе — поэтому на телефоне кадров меньше и они меньше.
Не превращать все кадры в `ImageBitmap` (их браузер не выгружает).

AVIF на 20–30% легче WebP, но дольше декодируется и даёт рывки на старых iPhone — для кадров **WebP**. Спрайт-листы
(много кадров в одной картинке) при HTTP/2 не нужны: огромная картинка декодируется целиком и хуже кешируется.

## 4. Пример кода (React 19, без зависимостей)

`src/site/HeroSequence.tsx` — заготовка, не подключена. Загрузчик можно заменить на `SpinPlayer`/`loadImage` из
`spinPlayer.ts`, чтобы не держать два одинаковых.

```tsx
"use client";
import { useEffect, useRef } from "react";

type SetDef = { base: string; count: number; w: number; h: number }; // base: "/hero/v1/d/" → 0001.webp
const DESKTOP: SetDef = { base: "/hero/v1/d/", count: 160, w: 1600, h: 900 };
const MOBILE: SetDef = { base: "/hero/v1/m/", count: 96, w: 720, h: 1280 };
const src = (s: SetDef, i: number) => `${s.base}${String(i + 1).padStart(4, "0")}.webp`;

/** Порядок загрузки: 0, каждый 8-й, 4-й, 2-й, остальные — грубая версия всей анимации приходит первой. */
function loadOrder(n: number) {
  const seen = new Set<number>(), order: number[] = [];
  for (const step of [8, 4, 2, 1]) for (let i = 0; i < n; i += step) if (!seen.has(i)) { seen.add(i); order.push(i); }
  return order;
}

export default function HeroSequence({ chapters }: { chapters: { title: string; from: number; to: number }[] }) {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const caps = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const sec = section.current, cv = canvas.current;
    if (!sec || !cv) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const saveData = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
    if (reduce || saveData) return; // остаётся постер, подписи видны (см. CSS ниже)

    const set = matchMedia("(max-width: 767px)").matches ? MOBILE : DESKTOP;
    const imgs: (HTMLImageElement | undefined)[] = new Array(set.count);
    const ctx = cv.getContext("2d", { alpha: false })!;
    let drawn = -1, raf = 0, dirty = true, visible = false, alive = true;

    // размер холста — только при ресайзе (не в каждом кадре!)
    const resize = () => {
      const dpr = Math.min(devicePixelRatio || 1, set === MOBILE ? 1.5 : 2);
      cv.width = Math.round(cv.clientWidth * dpr);
      cv.height = Math.round(cv.clientHeight * dpr);
      drawn = -1; dirty = true;
    };
    const ro = new ResizeObserver(resize); ro.observe(cv); resize();

    const nearest = (i: number) => {
      for (let d = 0; d < set.count; d++) {
        if (imgs[i - d]) return i - d;
        if (imgs[i + d]) return i + d;
      }
      return -1;
    };
    const draw = (i: number) => {
      const img = imgs[i]; if (!img) return;
      // object-fit: cover
      const s = Math.max(cv.width / set.w, cv.height / set.h);
      const w = set.w * s, h = set.h * s;
      ctx.drawImage(img, (cv.width - w) / 2, (cv.height - h) / 2, w, h);
      if (drawn === -1) cv.style.opacity = "1"; // первый кадр нарисован — прячем постер под холстом
      drawn = i;
    };

    const tick = () => {
      raf = 0;
      if (!alive || !visible) return;
      if (dirty) {
        dirty = false;
        const r = sec.getBoundingClientRect();
        const p = Math.min(1, Math.max(0, -r.top / (r.height - innerHeight)));
        const want = Math.round(p * (set.count - 1));
        const i = imgs[want] ? want : nearest(want);
        if (i !== -1 && i !== drawn) draw(i);
        // главы: только opacity/transform, прямо в style — без React
        chapters.forEach((c, k) => {
          const el = caps.current[k]; if (!el) return;
          const t = Math.min(1, Math.max(0, Math.min((p - c.from) / 0.06, (c.to - p) / 0.06)));
          el.style.opacity = String(t);
          el.style.transform = `translate3d(0, ${(1 - t) * 16}px, 0)`;
        });
      }
      raf = requestAnimationFrame(tick);
    };
    const kick = () => { dirty = true; if (!raf && visible) raf = requestAnimationFrame(tick); };

    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; kick(); });
    io.observe(sec);
    addEventListener("scroll", kick, { passive: true });

    // загрузка после load: постер/шрифты важнее
    const start = () => {
      const order = loadOrder(set.count);
      let next = 0;
      const pump = (): void => {
        if (!alive || next >= order.length) return;
        const i = order[next++];
        const img = new Image();
        img.src = src(set, i);
        img.decode().then(() => { if (alive) { imgs[i] = img; kick(); } }, () => {}).finally(pump);
      };
      for (let k = 0; k < 6; k++) pump(); // ≤ 6 запросов одновременно
    };
    if (document.readyState === "complete") start(); else addEventListener("load", start, { once: true });

    return () => {
      alive = false; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect();
      removeEventListener("scroll", kick); removeEventListener("load", start);
    };
  }, [chapters]);

  return (
    <section ref={section} className="relative h-[300svh] max-md:h-[220svh] motion-reduce:h-svh">
      <div className="sticky top-0 h-svh overflow-hidden">
        <picture>
          <source media="(max-width: 767px)" srcSet={src(MOBILE, 0)} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src(DESKTOP, 0)} alt="" fetchPriority="high" decoding="async"
            className="absolute inset-0 h-full w-full object-cover" />
        </picture>
        <canvas ref={canvas} aria-hidden className="absolute inset-0 h-full w-full opacity-0 transition-opacity duration-300" />
        {chapters.map((c, k) => (
          <div key={c.title} ref={(el) => { caps.current[k] = el; }}
            className="absolute inset-x-0 bottom-[12svh] px-6 text-center opacity-0 will-change-transform motion-reduce:opacity-100 max-md:top-[10svh] max-md:bottom-auto">
            <h2 className="text-3xl md:text-6xl">{c.title}</h2>
          </div>
        ))}
      </div>
    </section>
  );
}
```

Замечания к коду:
- `chapters` передавать стабильным массивом (константа из `content/`), иначе эффект перезапустится.
- При `reduce` видна только первая глава как статичная вёрстка — сделайте в CSS `motion-reduce:` показ всех подписей
  списком или одной ключевой фразы.
- Если ролик «живой» в покое — первую секунду (кадры 0…12) крутить по таймеру до первого `scroll`, затем отключить.
- Доступность: canvas `aria-hidden`, смысл — в тексте глав (это настоящие `h2`), у постера `alt=""` (декорация).

## 5. Нарезка кадров (ffmpeg)

```bash
# компьютер: 16:9, 1600 px, 12 к/с
ffmpeg -i hero.mp4 -vf "fps=12,scale=1600:-2:flags=lanczos" -c:v libwebp -quality 68 -compression_level 6 public/hero/v1/d/%04d.webp
# телефон: вертикальный вырез по центру (или по траектории объекта — crop=x:y подбирать), 720×1280
ffmpeg -i hero.mp4 -vf "fps=10,crop=ih*9/16:ih,scale=720:1280:flags=lanczos" -c:v libwebp -quality 60 public/hero/v1/m/%04d.webp
# проверка веса
du -sh public/hero/v1/d public/hero/v1/m; ls public/hero/v1/d | wc -l
```
Генеративное видео часто «дышит» шумом — перед нарезкой `-vf hqdn3d=2:2:4:4` уменьшает вес на 10–20%.

## 6. Проверка
- Навык `no-jank-web`: `scroll.mjs` в WebKit на 390 и 1440 — p95 кадра ≤ 20 мс, кадров > 50 мс — 0–2.
- Сеть «Fast 3G»: постер виден < 2 с, прокрутка до загрузки всех кадров идёт по грубым кадрам без пустоты.
- iPhone (реальный): режим энергосбережения включён/выключен; поворот экрана (ресайз); возврат на страницу «Назад».
- reduced-motion: кадры не запрашиваются (вкладка «Сеть» пустая по `/hero/`).

Источники: [GSAP imageSequence](https://gsap.com/docs/v3/HelperFunctions/helpers/imageSequenceScrub),
[scrolly-video](https://github.com/dkaoster/scrolly-video), [canvas-scroll-clip](https://github.com/m5kr1pka/canvas-scroll-clip),
[Codrops/OPTIKKA](https://tympanus.net/codrops/2025/10/16/creating-smooth-scroll-synchronized-animation-for-optikka-from-html5-video-to-frame-sequences/),
[Lenis README](https://github.com/darkroomengineering/lenis), WebKit bug 290671 (scroll-driven animations).
