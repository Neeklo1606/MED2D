"use client";
import { useEffect, useRef, useState } from "react";
import { getField as t } from "@/content/registry";
import { SpinPlayer } from "@/configurator/renderers/spinPlayer";

/**
 * Обзор 360 в галерее карточки: сначала только первый кадр (lazy), остальные кадры грузятся,
 * когда слайд на экране (вне первого экрана страницы не тянет ничего). Тянуть вбок вращает вещь.
 * src(i) — адрес i-го кадра; w×h — размер кадра; aspect — пропорция показа.
 */
export default function Spin360({ id, frames, src, w, h, label, blend = false, hintClassName = "top-3" }: {
  id: string; frames: number; src: (i: number) => string; w: number; h: number; label: string; blend?: boolean;
  /** Место подсказки «360° · потяните»: по умолчанию над кадром сверху. */
  hintClassName?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const player = useRef<SpinPlayer | null>(null);
  const srcRef = useRef(src);
  useEffect(() => { srcRef.current = src; });
  const [visible, setVisible] = useState(false);
  const [loaded, setLoaded] = useState(0);
  const [idx, setIdx] = useState(0);
  const [touched, setTouched] = useState(false);
  const drag = useRef<{ x: number; target: number } | null>(null);

  // слайд на экране: начинаем грузить кадры (наблюдаем сам слайд, корень — прокрутка галереи)
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting && e.intersectionRatio > 0.5) setVisible(true); }, { threshold: [0, 0.5, 0.75] });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const p = new SpinPlayer((_k, i) => srcRef.current(i), {
      onActive: () => {},
      onFrame: (i) => setIdx(i),
      onProgress: (ready, total) => setLoaded(ready === total ? total : Math.min(ready, total - 1)),
    });
    player.current = p;
    p.setSpin({ key: id, frames, v: frames, w, h });
    p.attach(canvas.current);
    p.load();
    return () => { p.destroy(); player.current = null; };
  }, [visible, id, frames, w, h]);

  const fpp = () => frames / (box.current?.clientWidth || 400);
  const live = loaded > 0;
  return (
    <div ref={box} data-spin360={id} data-spin-frame-idx={idx} data-spin-loaded={loaded}
      role="img" aria-label={`${label}. ${t("catalog.looks.spin")}`} tabIndex={0}
      onKeyDown={(e) => {
        const step = Math.max(1, Math.round(frames / 24));
        if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); player.current?.nudge(-step); setTouched(true); }
        if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); player.current?.nudge(step); setTouched(true); }
      }}
      // вертикальная прокрутка страницы остаётся, горизонталь вращает
      className="absolute inset-0 cursor-ew-resize touch-pan-y select-none outline-none"
      onPointerDown={(e) => {
        if (!player.current) return;
        e.stopPropagation();
        (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
        drag.current = { x: e.clientX, target: player.current.targetPos };
        player.current.dragStart(e.clientX);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || !player.current) return;
        player.current.dragTo(e.clientX, d.x, d.target, fpp());
        if (Math.abs(e.clientX - d.x) > 4) setTouched(true);
      }}
      onPointerUp={() => { if (drag.current) player.current?.dragEnd(fpp()); drag.current = null; }}
      onPointerCancel={() => { if (drag.current) player.current?.dragEnd(fpp()); drag.current = null; }}>
      {/* первый кадр, пока холст не готов: место не пустое и без сдвига */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src(0)} alt="" aria-hidden loading="lazy" decoding="async" draggable={false}
        className={`absolute inset-0 size-full object-contain transition-opacity duration-200 ${blend ? "mix-blend-multiply" : ""} ${live ? "opacity-0" : "opacity-100"}`} />
      <canvas ref={canvas} aria-hidden
        className={`absolute left-1/2 top-1/2 max-h-full max-w-full -translate-x-1/2 -translate-y-1/2 ${blend ? "mix-blend-multiply" : ""}`}
        style={{ aspectRatio: `${w} / ${h}`, height: "100%" }} />
      {visible && loaded < frames && (
        <div aria-hidden className="pointer-events-none absolute inset-x-[25%] bottom-14 h-[3px] overflow-hidden rounded-full bg-ink/10">
          <div className="h-full w-full origin-left bg-ink/45 transition-transform duration-150" style={{ transform: `scaleX(${loaded / frames})` }} />
        </div>
      )}
      <span aria-hidden className={`pointer-events-none absolute left-1/2 ${hintClassName} -translate-x-1/2 whitespace-nowrap rounded-full bg-white/90 px-3 py-1 text-[12px] text-muted shadow-sm transition-opacity duration-200 ${touched ? "opacity-0" : "opacity-100"}`}>
        360° · {t("catalog.looks.spinHint")}
      </span>
    </div>
  );
}
