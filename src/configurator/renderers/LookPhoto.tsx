"use client";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { getField as t } from "@/content/registry";
import type { Gender } from "@/catalog/data";
import manifest from "../../../public/looks/manifest.json";
import type { Look } from "../look";
import { ACC, accLayers, BAREFOOT, itemAt, lookTarget, pickFrame, spinItemAt, spinOf, spinTint, type AccRect, type LookFrame, type View } from "../looks";
import { SpinPlayer } from "./spinPlayer";
import type { LookRendererHandle } from "./types";
import { SILHOUETTE } from "./silhouette";

/**
 * Примерочная на готовых фото образов. Кадр = пол + вид + цвет костюма + халат (см. looks.ts).
 * Смена кадра: новый файл декодируется заранее (img.decode()), затем проявляется поверх старого за 200 мс.
 * Старый слой убирается только после проявления нового, поэтому мерцания и пустого кадра нет.
 */
const FRAMES = manifest as LookFrame[];
const MAX_ZOOM = 3;
const STEP = 0.4;
const FADE_MS = 200;

/** Один размер на устройство: мобильный файл до 1024 px ширины экрана. */
const urlOf = (f: LookFrame) => (typeof window !== "undefined" && window.innerWidth < 1024 ? f.srcMobile : f.src);

/** Одна попытка: загрузка + decode(); Safari может отклонить decode() у загруженной картинки, это не ошибка. */
function loadOnce(url: string): Promise<boolean> {
  const img = new Image();
  img.decoding = "async";
  const loaded = new Promise<boolean>((res) => { img.onload = () => res(true); img.onerror = () => res(false); });
  img.src = url;
  return img.decode().then(() => true, () => loaded.then((ok) => ok || (img.complete && img.naturalWidth > 0)));
}

/** Кэш декодирования: повторная смена на уже виденный кадр мгновенная.
 * Хостинг изредка отвечает 502 на отдельный файл: две повторные попытки с паузой, чтобы не показать пустой кадр. */
const decoded = new Map<string, Promise<void>>();
function decode(url: string): Promise<void> {
  let p = decoded.get(url);
  if (!p) {
    p = (async () => {
      for (const wait of [0, 400, 1200]) {
        if (wait) await new Promise((r) => setTimeout(r, wait));
        if (await loadOnce(url)) return;
      }
      decoded.delete(url);
      throw new Error(`decode ${url}`);
    })();
    decoded.set(url, p);
  }
  return p;
}

/** Предзагрузка кадров пола и текущего вида после первого экрана, в простое браузера, по очереди. */
const warmed = new Set<string>();
function preloadGender(g: Gender, tee: string | null, view: View, top: string | null) {
  const id = `${g}:${tee ?? ""}:${view}:${top ?? ""}`;
  if (warmed.has(id)) return;
  warmed.add(id);
  // кадры с футболкой грузим только для выбранного цвета футболки, кадры «верх и брюки разных цветов» только
  // для текущего цвета верха: иначе слишком много лишнего
  const urls = FRAMES.filter((f) => f.gender === g && f.view === view && (f.tee ?? null) === tee && (!f.pants || f.suitColor === top)).map(urlOf);
  const idle = (cb: () => void) => ("requestIdleCallback" in window ? window.requestIdleCallback(cb, { timeout: 1500 }) : setTimeout(cb, 300));
  const next = () => {
    const u = urls.shift();
    if (u) idle(() => { decode(u).catch(() => {}).finally(next); });
  };
  next();
}

interface Acc extends AccRect { src: string; slug: string }
interface Layer { url: string; accs: Acc[]; sig: string; id: number; on: boolean }

/** Кадр обзора 360. */
const spinUrl = (key: string, i: number, v: number) => `/looks/spin/${key}/${String(i).padStart(2, "0")}.webp?v=${v}`;
/** Размер кадров 360 (см. tools/looks/build-extra.mjs). */
const SPIN_W = 900, SPIN_H = 1200;
/**
 * Подложка под моделью цвета фона: фирменный знак не просвечивает сквозь белую одежду (фото кладётся multiply).
 * Идёт по контуру модели, чтобы знак подходил к ней вплотную, как в макете.
 */
const backdropClip = (key: string) => {
  const [left, right] = SILHOUETTE[key] ?? SILHOUETTE.f_front;
  const side = (rows: number[], dir: 1 | -1) => rows.map((w, i) => `${50 + dir * Math.max(0, w - 0.5)}% ${i * 2 + 1}%`);
  return `polygon(${[...side(left, -1), ...side(right, 1).reverse()].join(",")})`;
};
/** Один автоповорот за визит: показать, что модель вращается. */
let spunOnce = false;

export interface LookPhotoProps {
  look: Look;
  label: string;
  /** "360": обзор по кругу (перетаскивание вбок вращает модель). */
  view: View | "360";
  /** Горизонтальный свайп без приближения: перевернуть вид. */
  onFlip?: () => void;
  /** Нажатие на вещь на модели (slug). Ступни ведут к сабо, даже если обувь не надета. */
  onPick?: (slug: string) => void;
}

const LookPhoto = forwardRef<LookRendererHandle, LookPhotoProps>(function LookPhoto({ look, label, view, onFlip, onPick }, ref) {
  const spinMode = view === "360";
  const still: View = spinMode ? "front" : view;
  const target = lookTarget(look, still);
  const { frame, exact } = pickFrame(FRAMES, target);
  const url = frame ? urlOf(frame) : null;
  const accs: Acc[] = frame ? accLayers(look, frame) : [];
  /** Вещи образа среди слоёв: слой «без обуви» вещью не считается. */
  const wornAccs = accs.filter((a) => a.slug !== BAREFOOT);
  const feet = frame ? ACC.frames[`${frame.gender}_${frame.view}_${frame.coat ? "coat" : "nocoat"}`]?.sabo : undefined;
  const sig = url ? [url, ...accs.map((a) => a.src)].join("|") : "";

  /* ---------- смена кадра ---------- */
  const [layers, setLayers] = useState<Layer[]>([]);
  const seq = useRef(0);
  const [ready, setReady] = useState(false);
  const accsRef = useRef(accs);
  accsRef.current = accs;
  useEffect(() => {
    if (!url) return;
    const id = ++seq.current;
    let alive = true;
    const layerAccs = accsRef.current;
    // кадр и слои аксессуаров декодируются вместе и проявляются одним слоем
    Promise.all([url, ...layerAccs.map((a) => a.src)].map((u) => decode(u).catch(() => {}))) // не декодировался: браузер дорисует
      .then(() => {
        if (!alive || id !== seq.current) return;
        setLayers((ls) => (ls.at(-1)?.sig === sig ? ls : [...ls.filter((l) => l.on).slice(-1), { url, accs: layerAccs, sig, id, on: false }]));
        // два кадра: новый слой сначала отрисован прозрачным, затем проявляется (transition срабатывает)
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (!alive) return;
          setLayers((ls) => ls.map((l) => (l.id === id ? { ...l, on: true } : l)));
          // после проявления нижние слои больше не нужны (таймер, а не transitionend: работает и при reduced motion)
          setTimeout(() => {
            setLayers((ls) => ls.filter((l) => l.id >= id));
            setReady(true);
          }, FADE_MS + 40);
        }));
      });
    return () => { alive = false; };
  }, [url, sig]);
  // предзагрузка остальных кадров этого пола: после того как первый кадр на экране
  useEffect(() => { if (ready) preloadGender(look.gender, target.tee, still, target.tee ? null : target.suitColor); }, [ready, look.gender, target.tee, still, target.suitColor]);

  /* ---------- обзор 360 ---------- */
  const spin = spinOf(look);
  const spinOn = spinMode && spin.frames > 0;
  // обзор снят в белых сабо: пока обувь не выбрана, говорим об этом, а не показываем чужое молча
  const [spinTouched, setSpinTouched] = useState(false);
  const spinNote = !look.slots.feet && !spinTouched ? t("catalog.looks.spinFeet") : null; // на телефоне лежит поверх ступней: уходит с первым поворотом
  const [spinIdx, setSpinIdx] = useState(0);
  const [spinLoaded, setSpinLoaded] = useState(0);
  const spinRef = useRef({ n: 0 });
  spinRef.current = { n: spinOn ? spin.frames : 0 };
  const canvas = useRef<HTMLCanvasElement>(null);
  const under = useRef<HTMLCanvasElement>(null);
  const player = useRef<SpinPlayer | null>(null);
  if (!player.current && typeof window !== "undefined") {
    player.current = new SpinPlayer(spinUrl, {
      onActive: () => {},
      onFrame: (i) => setSpinIdx(i),
      onProgress: (ready, total, coarse) => {
        setSpinLoaded(ready === total ? total : Math.min(ready, total - 1));
        // один плавный оборот за визит, когда уже есть каждый второй кадр
        if (coarse && !spunOnce && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          spunOnce = true;
          player.current?.play(1, 2600);
        }
      },
    });
  }
  useEffect(() => () => player.current?.destroy(), []);
  useEffect(() => {
    const p = player.current;
    if (!p) return;
    if (!spinOn) { p.setSpin(null); return; }
    p.setSpin({ key: spin.key, frames: spin.frames, v: spin.frames, w: SPIN_W, h: SPIN_H, mask: `/looks/spin-mask/${spin.tint?.sheet ?? spin.key}.webp`, tint: spin.tint && spinTint(spin.tint, spin.acc) });
    p.attach(canvas.current, under.current);
    p.load();
    // ключ обзора однозначно задаёт набор и цвета
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spinOn, spin.key, spin.frames]);
  /** Стрелки и кнопка поворота: шаг 15 градусов с плавным доворотом. */
  const turn = (by: number) => { const n = spinRef.current.n; if (n) { player.current?.nudge(by * Math.max(1, Math.round(n / 24))); setSpinTouched(true); } };

  /* ---------- приближение и перетаскивание ---------- */
  const box = useRef<HTMLDivElement>(null);
  const [zoom, setZoomRaw] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  /** Сдвиг (в px до масштаба) ограничен так, чтобы край фото не уходил внутрь окна. */
  const clamp = (p: { x: number; y: number }, z: number) => {
    const el = box.current;
    if (!el || z <= 1) return { x: 0, y: 0 };
    const mx = (el.clientWidth * (z - 1)) / (2 * z), my = (el.clientHeight * (z - 1)) / (2 * z);
    return { x: Math.max(-mx, Math.min(mx, p.x)), y: Math.max(-my, Math.min(my, p.y)) };
  };
  const setZoom = (z: number, p = pan) => {
    const nz = Math.max(1, Math.min(MAX_ZOOM, z));
    setZoomRaw(nz);
    setPan(clamp(p, nz));
  };
  const reset = () => { setZoomRaw(1); setPan({ x: 0, y: 0 }); };
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  useImperativeHandle(ref, () => ({
    zoomIn: () => setZoom(zoomRef.current + STEP),
    zoomOut: () => setZoom(zoomRef.current - STEP),
    reset,
    focus: () => reset(),
    rotate: () => (spinMode ? turn(1) : onFlip?.()),
  }));

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const g = useRef<{ dist: number; zoom: number; pan: { x: number; y: number }; start: { x: number; y: number }; t: number; moved: boolean; spin: number } | null>(null);
  const spinFpp = () => spinRef.current.n / (box.current?.clientWidth || 400);
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);

  const begin = () => {
    const ps = [...pointers.current.values()];
    g.current = ps.length
      ? { dist: ps.length > 1 ? Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) : 0, zoom: zoomRef.current, pan, start: ps[0], t: performance.now(), moved: g.current?.moved ?? false, spin: player.current?.targetPos ?? 0 }
      : null;
  };
  const onDown = (e: React.PointerEvent) => {
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (spinRef.current.n && pointers.current.size === 1 && zoomRef.current === 1) player.current?.dragStart(e.clientX);
    begin();
    if (g.current && pointers.current.size === 1) g.current.moved = false;
    setDragging(true);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId) || !g.current) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const ps = [...pointers.current.values()];
    const s = g.current;
    if (Math.hypot(ps[0].x - s.start.x, ps[0].y - s.start.y) > 8) s.moved = true;
    if (ps.length > 1 && s.dist > 0) {
      s.moved = true;
      setZoom((s.zoom * Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y)) / s.dist, s.pan);
    } else if (spinRef.current.n && zoomRef.current === 1) {
      // 360: вбок вращает, ширина окна = один оборот; модель плавно догоняет палец
      player.current?.dragTo(ps[0].x, s.start.x, s.spin, spinFpp());
      if (Math.abs(ps[0].x - s.start.x) > 4) setSpinTouched(true);
    } else if (zoomRef.current > 1) {
      setPan(clamp({ x: s.pan.x + (ps[0].x - s.start.x) / zoomRef.current, y: s.pan.y + (ps[0].y - s.start.y) / zoomRef.current }, zoomRef.current));
    }
  };
  const onUp = (e: React.PointerEvent) => {
    const s = g.current;
    const p = pointers.current.get(e.pointerId);
    pointers.current.delete(e.pointerId);
    if (s && p && pointers.current.size === 0 && spinRef.current.n) player.current?.dragEnd(spinFpp());
    if (s && p && pointers.current.size === 0) {
      const dx = p.x - s.start.x, dy = p.y - s.start.y;
      // свайп вбок без приближения: вид спереди / сзади
      if (e.type === "pointerup" && !spinMode && zoomRef.current === 1 && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) onFlip?.();
      // двойной тап (и двойной клик): сброс приближения
      if (!s.moved && e.type === "pointerup") {
        const now = performance.now(), lt = lastTap.current;
        if (lt && now - lt.t < 320 && Math.hypot(p.x - lt.x, p.y - lt.y) < 30) { reset(); lastTap.current = null; }
        else {
          lastTap.current = { t: now, x: p.x, y: p.y };
          // одиночное нажатие на вещь (без приближения): к её карточке; в обзоре 360 так же, на любом ракурсе
          const r = box.current?.getBoundingClientRect();
          if (r && frame && (!spinMode || spinOn) && zoomRef.current === 1) {
            const fw = (r.height * 3) / 4;
            const fx = (p.x - r.left - (r.width - fw) / 2) / fw, fy = (p.y - r.top) / r.height, pl = player.current;
            const slug = spinMode && pl ? spinItemAt(look, pl.hit(fx, fy), pl.frame / pl.n, fx, fy) : itemAt(look, frame, fx, fy);
            if (slug) onPick?.(slug);
          }
        }
      }
    }
    begin();
    if (!pointers.current.size) setDragging(false);
  };

  // щипок на тачпаде (ctrl + колесо) и колесо с ctrl на десктопе
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const z = Math.max(1, Math.min(MAX_ZOOM, zoomRef.current * Math.exp(-e.deltaY / 200)));
      setZoomRaw(z);
      setPan((p) => clamp(p, z));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div ref={box} data-look-photo data-frame={frame?.key ?? ""} data-exact={exact ? "1" : "0"} data-zoom={zoom.toFixed(2)}
      data-acc={wornAccs.map((a) => a.slug).join(" ")} data-spin={spinMode ? `${spin.key}:${spinIdx}` : undefined}
      className={`relative h-full w-full select-none overflow-hidden ${zoom > 1 ? "touch-none" : "touch-pan-y"} ${zoom > 1 ? (dragging ? "cursor-grabbing" : "cursor-grab") : spinOn ? "cursor-ew-resize" : ""}`}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      {/* подложка цвета фона по контуру модели: фирменный знак не просвечивает сквозь белую одежду (multiply),
          но подходит к модели вплотную; в 360 контур свой у каждого кадра; масштаб и сдвиг как у фото */}
      <div aria-hidden data-look-backdrop
        className={`pointer-events-none absolute inset-0 ${dragging ? "" : "transition-transform duration-200 ease-out motion-reduce:transition-none"}`}
        style={{ transform: `scale(${zoom}) translate(${pan.x}px, ${pan.y}px)` }}>
        {spinOn
          ? <canvas ref={under} data-spin-under className="absolute left-1/2 top-0 h-full w-auto max-w-none -translate-x-1/2 text-bg" style={{ aspectRatio: "3 / 4" }} />
          : <div className="absolute left-1/2 top-0 h-full -translate-x-1/2 bg-bg"
              style={{ aspectRatio: "3 / 4", clipPath: backdropClip(frame ? `${frame.gender}_${frame.view}${frame.coat ? "_coat" : ""}${frame.tee ? "_tee" : ""}` : "f_front") }} />}
      </div>
      <div
        role="img"
        tabIndex={spinOn ? 0 : undefined}
        onKeyDown={spinOn ? (e) => { if (e.key === "ArrowLeft") { e.preventDefault(); turn(-1); } else if (e.key === "ArrowRight") { e.preventDefault(); turn(1); } } : undefined}
        aria-label={`${label.replace(/\.$/, "")}. ${spinOn ? t("catalog.looks.spin") : still === "front" ? t("catalog.looks.front") : t("catalog.looks.back")}`}
        // фото на белом: multiply убирает белый фон, за моделью виден фон страницы и фирменный знак
        className={`absolute inset-0 mix-blend-multiply outline-none ${dragging ? "" : "transition-transform duration-200 ease-out motion-reduce:transition-none"}`}
        style={{ transform: `scale(${zoom}) translate(${pan.x}px, ${pan.y}px)` }}
      >
        {spinOn ? (
          // 360: соседние кадры смешиваются на холсте, поворот непрерывный
          <canvas ref={canvas} aria-hidden data-spin-frame
            className="absolute left-1/2 top-0 h-full w-auto max-w-none -translate-x-1/2" style={{ aspectRatio: "3 / 4" }} />
        ) : (
          <>
            {/* LQIP всегда под кадром: пока фото не нарисовано (первый показ, возврат из 360, Safari выгрузил
                раскодированный кадр из памяти), место модели не пустое и слои уборов/обуви не висят в воздухе */}
            {frame && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={frame.lqip ?? FRAMES.find((f) => f.lqip && f.gender === frame.gender && f.view === frame.view && f.coat === frame.coat && f.suitColor === frame.suitColor && !f.tee)?.lqip} alt="" aria-hidden draggable={false}
                className="absolute left-1/2 top-0 h-full w-auto max-w-none -translate-x-1/2 blur-md" style={{ aspectRatio: "3 / 4" }} />
            )}
            {layers.map((l) => (
              <div key={l.id} className="absolute left-1/2 top-0 h-full -translate-x-1/2 transition-opacity ease-linear motion-reduce:transition-none"
                style={{ opacity: l.on ? 1 : 0, transitionDuration: `${FADE_MS}ms`, aspectRatio: "3 / 4" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={l.url} alt="" aria-hidden draggable={false} decoding="async" className="absolute inset-0 h-full w-full"
                  // хостинг изредка отвечает ошибкой на отдельный файл: одна повторная попытка
                  onError={(e) => { const im = e.currentTarget; if (!im.dataset.retry) { im.dataset.retry = "1"; im.src = `${l.url}${l.url.includes("?") ? "&" : "?"}r=1`; } }} />
                {l.accs.map((a) => (
                  // слой вещи в долях кадра: совпадает с фото при любом масштабе
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={a.src} src={a.src} alt="" aria-hidden draggable={false} decoding="async" data-acc-layer={a.slug}
                    className="absolute max-w-none" style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%`, width: `${a.w * 100}%`, height: `${a.h * 100}%` }} />
                ))}
              </div>
            ))}
          </>
        )}
      </div>
      {/* точка на обуви: сабо выбираются прямо с модели (в том числе когда обувь ещё не надета) */}
      {onPick && frame && zoom === 1 && feet && (
        <div className="pointer-events-none absolute left-1/2 top-0 h-full -translate-x-1/2" style={{ aspectRatio: "3 / 4" }}>
          <button type="button" data-sabo-pin aria-label={t("catalog.looks.saboPin")} title={t("catalog.looks.saboPin")}
            onPointerDown={(e) => e.stopPropagation()} onClick={() => onPick("sabo")}
            className="press pointer-events-auto absolute grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center"
            style={{ left: `${(feet.x + feet.w) * 100 + 2}%`, top: `${(feet.y + feet.h * 0.45) * 100}%` }}>
            <span className="pin-dot" />
          </button>
        </div>
      )}
      {spinMode && spinOn && spinLoaded < spin.frames && (
        <div aria-hidden className="pointer-events-none absolute inset-x-[25%] bottom-3 max-md:inset-x-[32%] h-[3px] overflow-hidden rounded-full bg-ink/10 lg:bottom-6">
          <div className="h-full w-full origin-left bg-ink/45 transition-transform duration-150" style={{ transform: `scaleX(${spinLoaded / spin.frames})` }} />
        </div>
      )}
      {spinMode && spinOn && (spinNote ? (
        <p role="status" data-spin-note
          className="pointer-events-none absolute inset-x-0 bottom-2 mx-auto w-fit max-md:bottom-[108px] max-w-[calc(100%-24px)] rounded-full bg-surface/92 px-3 py-1.5 text-center text-[11.5px] leading-tight text-muted shadow-[0_1px_3px_rgb(0_0_0/0.08)] lg:bottom-[104px]">
          {spinNote}
        </p>
      ) : spinLoaded === spin.frames && !spinTouched && (
        // сбоку от модели, чтобы не закрывать ни лицо, ни обувь
        <p aria-hidden data-spin-hint className="pointer-events-none absolute right-0 top-[76px] w-[104px] text-right text-[11.5px] leading-tight text-muted lg:top-[66px]">
          {t("catalog.looks.spinHint")}
        </p>
      ))}
      {spinMode && !spinOn && (
        <p role="status" data-spin-soon
          className="pointer-events-none absolute inset-x-0 bottom-2 mx-auto w-fit max-md:bottom-[108px] max-w-[calc(100%-24px)] rounded-full bg-surface/92 px-3 py-1.5 text-center text-[11.5px] leading-tight text-muted shadow-[0_1px_3px_rgb(0_0_0/0.08)] lg:bottom-[104px]">
          {t("catalog.looks.spinSoon")}
        </p>
      )}
      {!spinMode && !exact && frame && (target.suitColor !== null || target.tee !== null) && (
        <p role="status" data-look-soon
          className="pointer-events-none absolute inset-x-0 bottom-2 mx-auto w-fit max-md:bottom-[108px] max-w-[calc(100%-24px)] rounded-full bg-surface/92 px-3 py-1.5 text-center text-[11.5px] leading-tight text-muted shadow-[0_1px_3px_rgb(0_0_0/0.08)] lg:bottom-auto lg:top-[66px]">
          {t("catalog.looks.soon")}
        </p>
      )}
    </div>
  );
});

export default LookPhoto;
