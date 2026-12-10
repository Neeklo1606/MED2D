"use client";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { getField as t } from "@/content/registry";
import type { Gender } from "@/catalog/data";
import manifest from "../../../public/looks/manifest.json";
import type { Look } from "../look";
import { lookTarget, pickFrame, type LookFrame, type View } from "../looks";
import type { LookRendererHandle } from "./types";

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

/** Кэш декодирования: повторная смена на уже виденный кадр мгновенная. */
const decoded = new Map<string, Promise<void>>();
function decode(url: string): Promise<void> {
  let p = decoded.get(url);
  if (!p) {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    p = img.decode().catch(() => { decoded.delete(url); throw new Error(`decode ${url}`); });
    decoded.set(url, p);
  }
  return p;
}

/** Предзагрузка всех кадров пола после первого экрана, в простое браузера, по очереди. */
const warmed = new Set<Gender>();
function preloadGender(g: Gender) {
  if (warmed.has(g)) return;
  warmed.add(g);
  const urls = FRAMES.filter((f) => f.gender === g).map(urlOf);
  const idle = (cb: () => void) => ("requestIdleCallback" in window ? window.requestIdleCallback(cb, { timeout: 1500 }) : setTimeout(cb, 300));
  const next = () => {
    const u = urls.shift();
    if (u) idle(() => { decode(u).catch(() => {}).finally(next); });
  };
  next();
}

interface Layer { url: string; id: number; on: boolean }

export interface LookPhotoProps {
  look: Look;
  label: string;
  view: View;
  /** Горизонтальный свайп без приближения: перевернуть вид. */
  onFlip?: () => void;
}

const LookPhoto = forwardRef<LookRendererHandle, LookPhotoProps>(function LookPhoto({ look, label, view, onFlip }, ref) {
  const target = lookTarget(look, view);
  const { frame, exact } = pickFrame(FRAMES, target);
  const url = frame ? urlOf(frame) : null;

  /* ---------- смена кадра ---------- */
  const [layers, setLayers] = useState<Layer[]>([]);
  const seq = useRef(0);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!url) return;
    const id = ++seq.current;
    let alive = true;
    decode(url)
      .catch(() => {}) // файл не декодировался: всё равно показываем, браузер дорисует
      .then(() => {
        if (!alive || id !== seq.current) return;
        setLayers((ls) => (ls.at(-1)?.url === url ? ls : [...ls.filter((l) => l.on).slice(-1), { url, id, on: false }]));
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
  }, [url]);
  // предзагрузка остальных кадров этого пола: после того как первый кадр на экране
  useEffect(() => { if (ready) preloadGender(look.gender); }, [ready, look.gender]);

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
    rotate: () => onFlip?.(),
  }));

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const g = useRef<{ dist: number; zoom: number; pan: { x: number; y: number }; start: { x: number; y: number }; t: number; moved: boolean } | null>(null);
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);

  const begin = () => {
    const ps = [...pointers.current.values()];
    g.current = ps.length
      ? { dist: ps.length > 1 ? Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) : 0, zoom: zoomRef.current, pan, start: ps[0], t: performance.now(), moved: g.current?.moved ?? false }
      : null;
  };
  const onDown = (e: React.PointerEvent) => {
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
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
    } else if (zoomRef.current > 1) {
      setPan(clamp({ x: s.pan.x + (ps[0].x - s.start.x) / zoomRef.current, y: s.pan.y + (ps[0].y - s.start.y) / zoomRef.current }, zoomRef.current));
    }
  };
  const onUp = (e: React.PointerEvent) => {
    const s = g.current;
    const p = pointers.current.get(e.pointerId);
    pointers.current.delete(e.pointerId);
    if (s && p && pointers.current.size === 0) {
      const dx = p.x - s.start.x, dy = p.y - s.start.y;
      // свайп вбок без приближения: вид спереди / сзади
      if (zoomRef.current === 1 && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) onFlip?.();
      // двойной тап (и двойной клик): сброс приближения
      if (!s.moved && e.type === "pointerup") {
        const now = performance.now(), lt = lastTap.current;
        if (lt && now - lt.t < 320 && Math.hypot(p.x - lt.x, p.y - lt.y) < 30) { reset(); lastTap.current = null; }
        else lastTap.current = { t: now, x: p.x, y: p.y };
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
      className={`relative h-full w-full touch-none select-none overflow-hidden ${zoom > 1 ? (dragging ? "cursor-grabbing" : "cursor-grab") : ""}`}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div
        role="img"
        aria-label={`${label}. ${view === "front" ? t("catalog.looks.front") : t("catalog.looks.back")}`}
        // фото на белом: multiply убирает белый фон, за моделью виден фон страницы и фирменный знак
        className={`absolute inset-0 mix-blend-multiply ${dragging ? "" : "transition-transform duration-200 ease-out motion-reduce:transition-none"}`}
        style={{ transform: `scale(${zoom}) translate(${pan.x}px, ${pan.y}px)` }}
      >
        {/* LQIP до первого кадра: место модели не пустое */}
        {frame && !ready && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={frame.lqip} alt="" aria-hidden draggable={false}
            className="absolute left-1/2 top-0 h-full w-auto max-w-none -translate-x-1/2 blur-md" style={{ aspectRatio: "3 / 4" }} />
        )}
        {layers.map((l) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={l.id} src={l.url} alt="" aria-hidden draggable={false} decoding="async"
            className="absolute left-1/2 top-0 h-full w-auto max-w-none -translate-x-1/2 transition-opacity ease-linear motion-reduce:transition-none"
            style={{ opacity: l.on ? 1 : 0, transitionDuration: `${FADE_MS}ms`, aspectRatio: "3 / 4" }} />
        ))}
      </div>
      {!exact && frame && target.suitColor !== null && (
        <p role="status" data-look-soon
          className="pointer-events-none absolute inset-x-0 bottom-[42px] mx-auto w-fit max-w-[calc(100%-24px)] rounded-full bg-surface/92 px-3 py-1.5 text-center text-[11.5px] leading-tight text-muted shadow-[0_1px_3px_rgb(0_0_0/0.08)] lg:bottom-auto lg:top-[66px]">
          {t("catalog.looks.soon")}
        </p>
      )}
    </div>
  );
});

export default LookPhoto;
