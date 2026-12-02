"use client";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getField as t } from "@/content/texts";
import type { Look } from "../look";
import { ALL_LAYER_URLS, BASE_SRC, BASE_SRCSET, layerStack } from "../looks";
import { cleanPhoto } from "../clean";
import { frameUrl, SPIN_LOOKS, spinFor } from "../spin";
import { IconSpin } from "./IconSpin";
import type { LookRendererHandle } from "./types";

/**
 * Фото-примерочная из прозрачных слоёв: база, брюки, верх, халат (все 896x1200, inset:0).
 * Образ меняется целым кадром: новый собирается поверх старого и проявляется за 0.2 с (без анимации при
 * prefers-reduced-motion), поэтому нет пустых кадров и просвечивающих друг через друга вещей.
 */
const FADE_MS = 200;
const OUT_MS = 180;
const MAX_ZOOM = 3;
const STEP = 0.4;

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

/** Кадр образа: база и вещи снизу вверх. Каждый образ собирается целиком и проявляется поверх прошлого. */
interface Comp { key: string; srcs: string[]; srcSet: string; ready: boolean }

/**
 * Смена образа без «полупрозрачных» промежутков и пустых кадров: новый кадр (база + все вещи) кладётся
 * поверх старого, ждёт, пока все его картинки декодированы в своих <img>, проявляется за FADE_MS и
 * только потом убирает старый. Быстрые клики: в очереди не больше двух кадров (текущий и последний).
 */
function useComposite(srcs: string[], srcSet: string) {
  const key = srcs.join("|");
  const [comps, setComps] = useState<Comp[]>([{ key, srcs, srcSet, ready: true }]);
  const [prevKey, setPrevKey] = useState(key);
  if (prevKey !== key) {
    setPrevKey(key);
    setComps((c) => {
      // готовые кадры (до двух: проявляющийся и тот, что под ним) остаются, недоделанный заменяем новым
      const ready = c.filter((x) => x.ready).slice(-2);
      return ready.at(-1)?.key === key ? ready : [...ready, { key, srcs, srcSet, ready: false }];
    });
  }
  const markReady = useCallback((k: string) => setComps((c) => c.map((x) => (x.key === k ? { ...x, ready: true } : x))), []);
  const settle = useCallback((k: string) => setComps((c) => (c.at(-1)?.key === k && c.at(-1)?.ready ? [c.at(-1)!] : c)), []);
  return { comps, markReady, settle };
}

function CompFrame({ comp, top, fading, onReady, onShown, imgClass }: { comp: Comp; top: boolean; fading: boolean; onReady: (k: string) => void; onShown: (k: string) => void; imgClass: string }) {
  const els = useRef(new Map<string, HTMLImageElement>());
  useEffect(() => {
    if (comp.ready) return;
    let alive = true;
    // ждём декодирования именно этих <img> (не только кеша) и пару кадров отрисовки
    Promise.all([...els.current.values()].map((el) => el.decode().catch(() => undefined))).then(() => {
      requestAnimationFrame(() => requestAnimationFrame(() => { if (alive) onReady(comp.key); }));
    });
    return () => { alive = false; };
  }, [comp.key, comp.ready, onReady]);
  const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  useEffect(() => {
    if (!comp.ready || !top) return;
    const id = setTimeout(() => onShown(comp.key), reduce ? 0 : FADE_MS + OUT_MS + 30);
    return () => clearTimeout(id);
  }, [comp.ready, comp.key, top, onShown, reduce]);
  return (
    <div data-comp={comp.key} className="absolute inset-0 transition-opacity ease-out motion-reduce:transition-none"
      // новый кадр проявляется поверх старого; затем старый растворяется (виден только там, где у нового пусто:
      // снятый халат, пустой фон), так контур снятой вещи уходит плавно
      style={fading ? { opacity: 0, transitionDuration: `${OUT_MS}ms`, transitionDelay: `${FADE_MS}ms` } : { opacity: comp.ready ? 1 : 0, transitionDuration: `${FADE_MS}ms` }}>
      {comp.srcs.map((src, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={src} src={src} srcSet={i === 0 ? comp.srcSet : undefined} sizes={i === 0 ? "(min-width: 1024px) 448px, 260px" : undefined}
          alt="" aria-hidden draggable={false} decoding="async" fetchPriority={i === 0 ? "high" : undefined} width={896} height={1200}
          className={imgClass} ref={(el) => { if (el) els.current.set(src, el); else els.current.delete(src); }} />
      ))}
    </div>
  );
}

/**
 * look, label — образ и подпись для экранного диктора.
 * spinSlot — элемент, куда ставится кнопка «360°» (рядом с «Снять всё», вне кадра модели).
 */
export interface LookCanvasProps { look: Look; label: string; spinSlot?: HTMLElement | null }

/** Один показ поворота за сессию: модель сама делает оборот, когда кадры готовы (видно, что её можно крутить). */
const INTRO_KEY = "medform:spin-intro";
const introDone = () => { try { return sessionStorage.getItem(INTRO_KEY) === "1"; } catch { return true; } };
const markIntro = () => { try { sessionStorage.setItem(INTRO_KEY, "1"); } catch { /* приватный режим */ } };

const SPIN_PILL = "relative inline-flex h-[31px] items-center gap-1.5 rounded-full border border-[#e2e2e2] bg-surface pl-3 pr-4 text-[13px] font-medium leading-none shadow-[0_1px_2px_rgb(0_0_0/0.04)] after:absolute after:-inset-y-[7px] after:inset-x-0";

const LookCanvas = forwardRef<LookRendererHandle, LookCanvasProps>(function LookCanvas({ look, label, spinSlot }, ref) {
  const stack = layerStack(look);
  // чистое фото образа (если есть) вместо стопки слоёв: без стыков и просвечивающих леггинсов
  const clean = cleanPhoto(look);
  const { comps, markReady, settle } = useComposite(
    clean ? [clean.src] : [BASE_SRC, stack.bottom, stack.top, stack.coat].filter((x): x is string => !!x),
    clean ? clean.srcSet : BASE_SRCSET,
  );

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
  const touched = useRef(false);
  const playRef = useRef(play);
  useEffect(() => { playRef.current = play; });
  useEffect(() => {
    if (!spin || progress < 1 || touched.current || introDone()) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const el = box.current;
    if (!el || document.visibilityState !== "visible") return;
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) return;
    markIntro();
    const id = setTimeout(() => { if (!touched.current) playRef.current(); }, 400);
    return () => clearTimeout(id);
  }, [spin, progress]);
  // нет 360° у образа: по нажатию на тусклую кнопку коротко объясняем
  const [soon, setSoon] = useState(false);
  useEffect(() => { if (!soon) return; const id = setTimeout(() => setSoon(false), 2400); return () => clearTimeout(id); }, [soon]);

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
    touched.current = true;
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
      data-bottom={stack.bottom ?? ""} data-top={stack.top ?? ""} data-coat={stack.coat ?? ""} data-clean={clean?.src ?? ""} data-busy={comps.length > 1 ? "" : undefined}
      className={`relative mx-auto aspect-[3/4] h-[min(100cqh,calc(100cqw*4/3))] select-none overflow-hidden ${zoom > 1 ? `touch-none ${dragging ? "cursor-grabbing" : "cursor-grab"}` : `touch-pan-y ${spin ? (dragging ? "cursor-grabbing" : "cursor-grab") : ""}`}`}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div role="img" aria-label={label}
        className={`absolute inset-0 ${dragging ? "" : "transition-transform duration-200 ease-out motion-reduce:transition-none"}`}
        style={{ transform: `scale(${zoom}) translate(${pan.x}px, ${pan.y}px)` }}>
        {/* фон прозрачный: пока виден кадр поворота, фото под ним скрыто */}
        <div className="absolute inset-0" style={{ visibility: spin && shownFrame > 0 ? "hidden" : undefined }}>
          {comps.map((c, i) => <CompFrame key={c.key} comp={c} top={i === comps.length - 1} fading={i < comps.length - 1 && !!comps.at(-1)?.ready} onReady={markReady} onShown={settle} imgClass={img} />)}
        </div>
        {spin && shownFrame > 0 && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={frameUrl(spin.key, shownFrame, spin.v)} alt="" aria-hidden draggable={false} width={spin.w} height={spin.h} data-spin-frame className={img} />
        )}
      </div>
      {spinSlot && !note && SPIN_LOOKS.length > 0 && createPortal(
        spin ? (
          <button type="button" data-spin-play onClick={() => { touched.current = true; play(); }}
            onKeyDown={(e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); touched.current = true; setWant(true); setFrame((frameRef.current + (e.key === "ArrowRight" ? 1 : -1) + spin.frames) % spin.frames); } }}
            aria-label={t("catalog.spin.play")} className={`${SPIN_PILL} text-ink`}>
            <IconSpin />360°
            {want && progress < 1 && <span className="tabular-nums text-muted-soft">{Math.round(progress * 100)}%</span>}
          </button>
        ) : (
          <button type="button" data-spin-none onClick={() => setSoon(true)}
            aria-label={t("catalog.spin.noneLabel")} className={`${SPIN_PILL} text-[#b9b9b9]`}>
            <IconSpin />360°
          </button>
        ),
        spinSlot,
      )}
      {soon && !spin && (
        <p role="status" className="fade-up pointer-events-none absolute inset-x-0 bottom-3 z-10 mx-auto w-fit max-w-[calc(100%-24px)] rounded-full bg-ink/85 px-3 py-1.5 text-center text-[12px] leading-tight text-white">
          {t("catalog.spin.soon")}
        </p>
      )}
      {note && (
        <p role="status" data-look-soon
          className={`pointer-events-none absolute inset-x-0 bottom-3 mx-auto w-fit max-w-[calc(100%-24px)] rounded-full bg-white/92 px-3 py-1.5 text-center text-[11.5px] leading-tight text-[#5c5c5c] shadow-[0_1px_3px_rgb(0_0_0/0.08)]`}>
          {note}
        </p>
      )}
    </div>
  );
});

export default LookCanvas;
