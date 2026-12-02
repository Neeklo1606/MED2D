"use client";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { getField as t } from "@/content/registry";
import { bySlug } from "@/catalog/data";
import type { Look } from "../look";
import { ALL_LAYER_URLS, BASE_SRC, BASE_SRCSET, layerStack } from "../looks";
import type { LookRendererHandle } from "./types";

/**
 * Фото-примерочная из прозрачных слоёв: база, брюки, верх, халат (все 896x1200, inset:0).
 * Слой меняет картинку только после того, как новый файл декодирован, поэтому пустых кадров нет.
 * Появление и уход вещи: opacity 0.2 с (без анимации при prefers-reduced-motion).
 */
const FADE_MS = 200;
const MAX_ZOOM = 3;
const STEP = 0.4;
const SLOTS = ["bottom", "top", "coat"] as const;
type LayerSlot = (typeof SLOTS)[number];

const decoded = new Map<string, Promise<void>>();
function decode(src: string): Promise<void> {
  let p = decoded.get(src);
  if (!p) {
    const img = new Image();
    img.decoding = "async";
    img.src = src;
    p = img.decode().catch(() => { decoded.delete(src); });
    decoded.set(src, p);
  }
  return p;
}

let warmed = false;
function preloadAll() {
  if (warmed) return;
  warmed = true;
  const idle = (cb: () => void) => ("requestIdleCallback" in window ? window.requestIdleCallback(cb, { timeout: 1200 }) : setTimeout(cb, 200));
  idle(() => { for (const u of ALL_LAYER_URLS) void decode(u); });
}

/**
 * Что показывает слой. srcs: старый и новый файл; новый лежит поверх старого, старый убирается,
 * когда новый загрузился в свой <img> (так между ними нет ни одного пустого кадра). on: виден ли слой.
 */
interface Shown { srcs: string[]; on: boolean; loaded: (src: string) => void }

function useLayer(target: string | null, delay: number): Shown {
  const [srcs, setSrcs] = useState<string[]>(target ? [target] : []);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (target) {
      decode(target).then(() => {
        if (!alive) return;
        const apply = () => setSrcs((l) => (l.at(-1) === target ? l : [...l.filter((x) => x !== target).slice(-1), target]));
        if (delay) timer = setTimeout(apply, delay); else apply();
      });
    }
    return () => { alive = false; clearTimeout(timer); };
  }, [target, delay]);
  const loaded = useCallback((src: string) => setSrcs((l) => (l.length > 1 && l.at(-1) === src ? [src] : l)), []);
  // уход вещи: картинка остаётся на месте, пока гаснет
  return { srcs, on: !!target, loaded };
}

export interface LookCanvasProps {
  look: Look;
  label: string;
  /** Переключить в 3D (кнопка на плашке, когда надето то, чего нет в фото). Нет: 3D недоступно. */
  onShow3d?: () => void;
}

const LookCanvas = forwardRef<LookRendererHandle, LookCanvasProps>(function LookCanvas({ look, label, onShow3d }, ref) {
  const stack = layerStack(look);
  // Халат надевается: обрезанный верх меняем, когда халат уже проявился, иначе на миг виден срез.
  const [coatOn, setCoatOn] = useState(!!stack.coat);
  const coatTurningOn = !!stack.coat && !coatOn;
  useEffect(() => { const id = setTimeout(() => setCoatOn(!!stack.coat), FADE_MS); return () => clearTimeout(id); }, [stack.coat]);
  const layers: Record<LayerSlot, Shown> = {
    bottom: useLayer(stack.bottom, 0),
    top: useLayer(stack.top, coatTurningOn ? FADE_MS : 0),
    coat: useLayer(stack.coat, 0),
  };

  useEffect(() => { preloadAll(); }, []);

  /* ---------- приближение и перетаскивание ---------- */
  const box = useRef<HTMLDivElement>(null);
  const [zoom, setZoomRaw] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const clamp = (p: { x: number; y: number }, z: number) => {
    const el = box.current;
    if (!el || z <= 1) return { x: 0, y: 0 };
    const mx = (el.clientWidth * (z - 1)) / (2 * z), my = (el.clientHeight * (z - 1)) / (2 * z);
    return { x: Math.max(-mx, Math.min(mx, p.x)), y: Math.max(-my, Math.min(my, p.y)) };
  };
  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);
  useEffect(() => { zoomRef.current = zoom; panRef.current = pan; }, [zoom, pan]);
  const setZoom = (z: number, p = panRef.current) => {
    const nz = Math.max(1, Math.min(MAX_ZOOM, z));
    setZoomRaw(nz);
    setPan(clamp(p, nz));
  };
  const reset = () => { setZoomRaw(1); setPan({ x: 0, y: 0 }); };

  useImperativeHandle(ref, () => ({
    zoomIn: () => setZoom(zoomRef.current + STEP),
    zoomOut: () => setZoom(zoomRef.current - STEP),
    reset,
    focus: () => reset(),
    rotate: () => {},
  }));

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const g = useRef<{ dist: number; zoom: number; pan: { x: number; y: number }; start: { x: number; y: number }; moved: boolean } | null>(null);
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);
  const begin = () => {
    const ps = [...pointers.current.values()];
    g.current = ps.length
      ? { dist: ps.length > 1 ? Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) : 0, zoom: zoomRef.current, pan: panRef.current, start: ps[0], moved: g.current?.moved ?? false }
      : null;
  };
  const onDown = (e: React.PointerEvent) => {
    // кнопки на модели (плашка «→ 3D») не перехватываем, иначе захват указателя съест нажатие
    if ((e.target as Element).closest("button")) return;
    // без приближения не перехватываем касание: страница прокручивается пальцем как обычно
    if (zoomRef.current === 1 && e.pointerType !== "touch" && pointers.current.size === 0) { lastTapCheck(e); return; }
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    begin();
    if (g.current && pointers.current.size === 1) g.current.moved = false;
    setDragging(true);
  };
  const lastTapCheck = (e: React.PointerEvent) => {
    const now = performance.now(), lt = lastTap.current;
    if (lt && now - lt.t < 320 && Math.hypot(e.clientX - lt.x, e.clientY - lt.y) < 30) { reset(); lastTap.current = null; }
    else lastTap.current = { t: now, x: e.clientX, y: e.clientY };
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
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.delete(e.pointerId);
    if (s && !s.moved && e.type === "pointerup" && pointers.current.size === 0) lastTapCheck(e);
    begin();
    if (!pointers.current.size) setDragging(false);
  };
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

  const img = "absolute inset-0 h-full w-full object-contain";
  // плашка: что надето, но не видно на фото (и кнопка в 3D, если оно доступно)
  const hiddenNote = stack.hidden.length === 1
    ? `${bySlug.get(stack.hidden[0])?.title}: ${t("catalog.looks.hidden")}`
    : `${t("catalog.looks.hiddenMany")}: ${stack.hidden.length}`;
  const note = stack.hidden.length && onShow3d
    ? hiddenNote
    : stack.genderFallback ? (onShow3d ? t("catalog.looks.maleIn3d") : t("catalog.looks.maleSoon"))
      : stack.missing.length ? t("catalog.looks.colorSoon") : null;
  const noteAction = !!onShow3d && (stack.hidden.length > 0 || stack.genderFallback);
  return (
    <div ref={box} data-look-canvas data-zoom={zoom.toFixed(2)}
      data-bottom={layers.bottom.on ? layers.bottom.srcs.at(-1) : ""} data-top={layers.top.on ? layers.top.srcs.at(-1) : ""} data-coat={layers.coat.on ? layers.coat.srcs.at(-1) : ""}
      className={`relative mx-auto aspect-[3/4] h-[min(100cqh,calc(100cqw*4/3))] select-none overflow-hidden rounded-[16px] bg-[#e9e9e7] ${zoom > 1 ? `touch-none ${dragging ? "cursor-grabbing" : "cursor-grab"}` : "touch-pan-y"}`}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div role="img" aria-label={label}
        className={`absolute inset-0 ${dragging ? "" : "transition-transform duration-200 ease-out motion-reduce:transition-none"}`}
        style={{ transform: `scale(${zoom}) translate(${pan.x}px, ${pan.y}px)` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={BASE_SRC} srcSet={BASE_SRCSET} sizes="(min-width: 1024px) 448px, 260px" alt="" aria-hidden draggable={false} fetchPriority="high" width={896} height={1200} className={img} />
        {SLOTS.map((slot) => {
          const l = layers[slot];
          return (
            <div key={slot} data-layer={slot} className="absolute inset-0 transition-opacity ease-linear motion-reduce:transition-none"
              style={{ opacity: l.on ? 1 : 0, transitionDuration: `${FADE_MS}ms` }}>
              {l.srcs.map((src) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={src} src={src} alt="" aria-hidden draggable={false} loading="lazy" decoding="async" width={896} height={1200}
                  className={img} onLoad={() => l.loaded(src)} ref={(el) => { if (el?.complete && el.naturalWidth) l.loaded(src); }} />
              ))}
            </div>
          );
        })}
      </div>
      {note && (noteAction ? (
        <button type="button" data-look-soon data-to3d onClick={onShow3d}
          className="absolute inset-x-0 bottom-3 mx-auto flex w-fit max-w-[calc(100%-24px)] items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-center text-[11.5px] font-medium leading-tight text-ink shadow-[0_1px_3px_rgb(0_0_0/0.1)] after:absolute after:-inset-1">
          {note}<span aria-hidden className="shrink-0 text-accent">→ 3D</span>
        </button>
      ) : (
        <p role="status" data-look-soon
          className="pointer-events-none absolute inset-x-0 bottom-3 mx-auto w-fit max-w-[calc(100%-24px)] rounded-full bg-white/92 px-3 py-1.5 text-center text-[11.5px] leading-tight text-[#5c5c5c] shadow-[0_1px_3px_rgb(0_0_0/0.08)]">
          {note}
        </p>
      ))}
    </div>
  );
});

export default LookCanvas;
