"use client";
import { useEffect, useState } from "react";

/** Кадры примерочной (public/looks): модели Ж и М в разных цветах, с халатом и без. */
const FRAMES = [
  "f_front_emerald_nocoat",
  "m_front_navy_nocoat",
  "f_front_pink_nocoat",
  "m_front_lightblue_coat",
  "f_front_blue_nocoat",
  "m_front_emerald_nocoat",
];

/** Витрина на главной: кадры сменяются раз в 2,8 с плавным проявлением (без смены при reduced motion). */
export default function HeroModel() {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => setI((x) => (x + 1) % FRAMES.length), 2800);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="relative h-full w-full" role="img" aria-label="Модели в медицинской одежде MEDFORM: верх, брюки, халат и сабо">
      {FRAMES.map((k, n) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={k}
          src={`/looks/${k}-m.webp`}
          srcSet={`/looks/${k}-m.webp 800w, /looks/${k}.webp 1600w`}
          sizes="(min-width: 768px) 50vw, 100vw"
          alt=""
          loading={n === 0 ? "eager" : "lazy"}
          fetchPriority={n === 0 ? "high" : undefined}
          decoding="async"
          draggable={false}
          className="absolute inset-0 h-full w-full object-contain object-bottom mix-blend-multiply transition-opacity duration-500 motion-reduce:transition-none"
          style={{ opacity: n === i ? 1 : 0 }}
        />
      ))}
    </div>
  );
}
