"use client";
import { useEffect, useState } from "react";
import { BASE_SRC, BASE_SRCSET, layerStack } from "@/configurator/looks";
import type { Look } from "@/configurator/look";

/** Образы витрины: верх и брюки (цвета слоёв примерочной). */
const LOOKS: [string, string][] = [
  ["navy", "pink"],
  ["green", "green"],
  ["pink", "navy"],
  ["lightblue", "navy"],
  ["emerald", "emerald"],
  ["blue", "blue"],
];
const layers = ([top, bottom]: [string, string]) => {
  const look: Look = { gender: "f", slots: { top: { slug: "anorak", color: top, size: null }, bottom: { slug: "joggers", color: bottom, size: null } } };
  const s = layerStack(look);
  return [s.bottom, s.top].filter((x): x is string => !!x);
};
const SETS = LOOKS.map(layers);
const STEP_MS = 3000;
const FADE_MS = 450;

function ready(srcs: string[]) {
  return Promise.all(srcs.map((src) => { const i = new Image(); i.src = src; return i.decode().catch(() => undefined); }));
}

/**
 * Витрина на главной: та же модель и слои, что в примерочной, на фоне страницы. Каждые 3 с вещи
 * меняются цветом: новый комплект проявляется поверх старого (база не мигает). Без анимации при reduced motion.
 */
export default function HeroModel() {
  const [cur, setCur] = useState(0);
  const [prev, setPrev] = useState<number | null>(null);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let alive = true, n = 0;
    const id = setInterval(() => {
      const next = (n + 1) % SETS.length;
      void ready(SETS[next]).then(() => {
        if (!alive) return;
        n = next;
        setCur((c) => { setPrev(c); return next; });
      });
    }, STEP_MS);
    return () => { alive = false; clearInterval(id); };
  }, []);
  useEffect(() => { if (prev === null) return; const id = setTimeout(() => setPrev(null), FADE_MS + 50); return () => clearTimeout(id); }, [prev]);
  const img = "absolute inset-0 h-full w-full object-contain";
  return (
    <div role="img" aria-label="Модель в комплекте MEDFORM: медицинский верх и брюки" className="relative mx-auto aspect-[3/4] h-full max-w-full">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={BASE_SRC} srcSet={BASE_SRCSET} sizes="(min-width: 1024px) 540px, 80vw" alt="" fetchPriority="high" width={896} height={1200} className={img} />
      {[prev, cur].map((k, i) => k === null ? null : (
        <div key={k} className={i === 1 && prev !== null ? "absolute inset-0 animate-[page-fade_450ms_ease-out_backwards]" : "absolute inset-0"}>
          {SETS[k].map((src) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={src} src={src} alt="" width={896} height={1200} decoding="async" className={img} />
          ))}
        </div>
      ))}
    </div>
  );
}
