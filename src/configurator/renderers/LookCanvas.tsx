"use client";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { getField as t } from "@/content/registry";
import type { Look } from "../look";
import { ALL_LAYER_URLS, BASE_SRC, BASE_SRCSET, layerStack } from "../looks";
import { frameUrl, spinFor } from "../spin";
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

/** Кадры 360° образа: декодируются заранее; progress 0..1, loaded — какие кадры готовы. */
function useSpinFrames(spin: { key: string; frames: number; v: number } | null, start: boolean) {
  const [state, setState] = useState<{ key: string; ready: Set<number> }>({ key: "", ready: new Set() });
  const key = spin?.key ?? "";
  useEffect(() => {
    if (!spin || !start) return;
    let alive = true;
    // кадры по порядку от фронтального в обе стороны: первые повороты готовы раньше
    const order = Array.from({ length: spin.frames }, (_, i) => i).sort((a, b) => Math.min(a, spin.frames - a) - Math.min(b, spin.frames - b));
    for (const i of order) {
      void decode(frameUrl(spin.key, i, spin.v)).then(() => {
        if (alive) setState((st) => ({ key: spin.key, ready: new Set(st.key === spin.key ? st.ready : []).add(i) }));
      });
    }
    return () => { alive = false; };
  }, [spin, start]);
  const ready = state.key === key ? state.ready : new Set<number>();
  return { ready, progress: spin ? ready.size / spin.frames : 0 };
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

export interface LookCanvasProps { look: Look; label: string }

const LookCanvas = forwardRef<LookRendererHandle, LookCanvasProps>(function LookCanvas({ look, label }, ref) {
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

  /* ---------- 360°: кадры видео поворота (если есть для образа) ---------- */
  const spinDef = spinFor(look);
  const spinKeyStr = spinDef?.key ?? "";
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const spin = useMemo(() => spinDef, [spinKeyStr]);
  const [want, setWant] = useState(false);
  const { ready, progress } = useSpinFrames(spin, want);
  const [frame, setFrameRaw] = useState(0);
  const frameRef = useRef(0);
  const setFrame = (f: number) => { frameRef.current = f; setFrameRaw(f); };
  // новый образ — снова спереди (на фото видно смену вещи)
  const [shownKey, setShownKey] = useState(spinKeyStr);
  if (shownKey !== spinKeyStr) { setShownKey(spinKeyStr); setFrameRaw(0); }
  useEffect(() => { frameRef.current = frame; }, [frame]);
  useEffect(() => {
    if (!spin) return;
    // кадры качаем в простое после слоёв, а при касании модели — сразу
    const id = setTimeout(() => setWant(true), 1500);
    return () => clearTimeout(id);
  }, [spin]);
  // показываем ближайший готовый кадр (пока догружаются остальные)
  const shownFrame = (() => {
    if (!spin || frame === 0) return 0;
    if (ready.has(frame)) return frame;
    for (let d = 1; d < spin.frames; d++) {
      const a = (frame - d + spin.frames) % spin.frames, b = (frame + d) % spin.frames;
      if (ready.has(a)) return a;
      if (ready.has(b)) return b;
    }
    return 0;
  })();
  const playing = useRef(0);
  const play = () => {
    if (!spin) return;
    setWant(true);
    cancelAnimationFrame(playing.current);
    const t0 = performance.now(), from = frameRef.current, dur = 2600;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / dur);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      setFrame(Math.round(from + e * spin.frames) % spin.frames);
      if (k < 1) playing.current = requestAnimationFrame(step);
    };
    playing.current = requestAnimationFrame(step);
  };
  useEffect(() => () => cancelAnimationFrame(playing.current), []);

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
  const reset = () => { setZoomRaw(1); setPan({ x: 0, y: 0 }); setFrame(0); };

  useImperativeHandle(ref, () => ({
    zoomIn: () => setZoom(zoomRef.current + STEP),
    zoomOut: () => setZoom(zoomRef.current - STEP),
    reset,
    focus: () => reset(),
    rotate: (deg: number) => { if (spin) setFrame((((frameRef.current + Math.round((deg / 360) * spin.frames)) % spin.frames) + spin.frames) % spin.frames); },
  }));

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const g = useRef<{ dist: number; zoom: number; pan: { x: number; y: number }; start: { x: number; y: number }; moved: boolean; frame: number } | null>(null);
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);
  const begin = () => {
    const ps = [...pointers.current.values()];
    g.current = ps.length
      ? { dist: ps.length > 1 ? Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) : 0, zoom: zoomRef.current, pan: panRef.current, start: ps[0], moved: g.current?.moved ?? false, frame: frameRef.current }
      : null;
  };
  const onDown = (e: React.PointerEvent) => {
    // без приближения не перехватываем касание: страница прокручивается пальцем как обычно
    if (spin) { setWant(true); cancelAnimationFrame(playing.current); }
    if (zoomRef.current === 1 && e.pointerType !== "touch" && pointers.current.size === 0 && !spin) { lastTapCheck(e); return; }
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
    } else if (spin && zoomRef.current === 1) {
      // 360°: ширина сцены перетаскиванием = пол-оборота
      const step = (box.current?.clientWidth ?? 300) / (spin.frames / 2);
      const n = spin.frames;
      setFrame((((s.frame - Math.round((ps[0].x - s.start.x) / step)) % n) + n) % n);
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
  const note = stack.genderFallback ? t("catalog.looks.maleSoon") : stack.missing.length ? t("catalog.looks.colorSoon") : null;
  return (
    <div ref={box} data-look-canvas data-zoom={zoom.toFixed(2)} data-spin={spinKeyStr} data-frame={shownFrame}
      data-bottom={layers.bottom.on ? layers.bottom.srcs.at(-1) : ""} data-top={layers.top.on ? layers.top.srcs.at(-1) : ""} data-coat={layers.coat.on ? layers.coat.srcs.at(-1) : ""}
      className={`relative mx-auto aspect-[3/4] h-[min(100cqh,calc(100cqw*4/3))] select-none overflow-hidden rounded-[16px] bg-[#e9e9e7] ${zoom > 1 ? `touch-none ${dragging ? "cursor-grabbing" : "cursor-grab"}` : `touch-pan-y ${spin ? (dragging ? "cursor-grabbing" : "cursor-grab") : ""}`}`}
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
        {spin && shownFrame > 0 && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={frameUrl(spin.key, shownFrame, spin.v)} alt="" aria-hidden draggable={false} width={spin.w} height={spin.h} data-spin-frame className={`${img} bg-[#e9e9e7]`} />
        )}
      </div>
      {spin && (
        <button type="button" data-spin-play onClick={play} onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); setWant(true); setFrame((frameRef.current + (e.key === "ArrowRight" ? 1 : -1) + spin.frames) % spin.frames); } }}
          aria-label={t("catalog.spin.play")}
          className="absolute left-1/2 top-3 flex h-8 -translate-x-1/2 items-center gap-1.5 rounded-full bg-white/92 pl-2 pr-3 text-[12px] font-semibold text-ink shadow-[0_1px_3px_rgb(0_0_0/0.1)]">
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
            <path d="M20 12c0 2.2-3.6 4-8 4s-8-1.8-8-4 3.6-4 8-4c1.6 0 3 .2 4.2.6" /><path d="M14 6.5l2.6 2.1-2.1 2.6" />
          </svg>
          360°
          {want && progress < 1 && <span className="ml-0.5 tabular-nums text-muted">{Math.round(progress * 100)}%</span>}
        </button>
      )}
      {note && (
        <p role="status" data-look-soon
          className="pointer-events-none absolute inset-x-0 bottom-3 mx-auto w-fit max-w-[calc(100%-24px)] rounded-full bg-white/92 px-3 py-1.5 text-center text-[11.5px] leading-tight text-[#5c5c5c] shadow-[0_1px_3px_rgb(0_0_0/0.08)]">
          {note}
        </p>
      )}
    </div>
  );
});

export default LookCanvas;
