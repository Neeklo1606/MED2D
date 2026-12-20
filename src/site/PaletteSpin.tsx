"use client";
import Link from "next/link";
import { useState } from "react";
import { COLORS } from "@/catalog/data";
import { getField as t } from "@/content/registry";
import { SPIN } from "@/configurator/looks";
import { emptyLook, toQuery, wear } from "@/configurator/look";
import Spin360 from "@/shop/Spin360";

const SUIT = ["navy", "blue", "emerald", "lightblue", "pink", "white"].filter((c) => SPIN[`f_nocoat_${c}`]);
const pad2 = (i: number) => String(i).padStart(2, "0");

/** Палитра на главной: цвет и модель выбираются нажатием, образ сразу крутится в 360 (обзоры примерочной). */
export default function PaletteSpin() {
  const [color, setColor] = useState(SUIT[0] ?? "navy");
  const [g, setG] = useState<"f" | "m">("f");
  const key = `${g}_nocoat_${color}`;
  const frames = SPIN[key] ?? 0;
  const look = wear(wear(emptyLook(g), { slug: "anorak", color, size: null }), { slug: "joggers", color, size: null });
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-center lg:gap-10">
      <div className="order-2 lg:order-1">
        <h2 id="palette-title" className="font-display text-2xl font-black uppercase leading-tight md:text-4xl">{t("home.palette.title")}</h2>
        <p className="mt-3 max-w-md text-base text-ink/70 md:text-lg">{t("home.palette.lead")}</p>
        <div className="mt-5 flex items-center gap-4">
          <div role="radiogroup" aria-label={t("catalog.card.color")} className="-mx-1 flex flex-wrap">
            {SUIT.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={COLORS[c]?.name ?? c} onClick={() => setColor(c)}
                className="press grid size-12 place-items-center rounded-full">
                <span className={`size-9 rounded-full ${c === "white" ? "border border-line" : ""} ${color === c ? "ring-2 ring-ink ring-offset-2 ring-offset-bg" : ""}`} style={{ background: COLORS[c]?.hex }} />
              </button>
            ))}
          </div>
        </div>
        <p className="mt-2 text-sm text-muted">{t("catalog.card.color")}: <span className="font-semibold text-ink">{COLORS[color]?.name}</span></p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <div role="radiogroup" aria-label={t("home.preview.gender")} className="flex rounded-full bg-surface p-1">
            {(["f", "m"] as const).map((x) => (
              <button key={x} type="button" role="radio" aria-checked={g === x} onClick={() => setG(x)}
                className={`press min-h-10 min-w-12 rounded-full px-4 text-sm font-semibold ${g === x ? "bg-ink text-white" : "text-ink"}`}>{x === "f" ? "Ж" : "М"}</button>
            ))}
          </div>
          <Link href={`/catalog?${toQuery(look)}`} className="press inline-flex min-h-12 items-center rounded-full bg-accent px-6 font-semibold text-white">{t("product.buy.tryOn")}</Link>
        </div>
      </div>
      <div className="relative order-1 aspect-[4/5] max-h-[78svh] w-full lg:aspect-[6/5] overflow-hidden rounded-[var(--radius-lg)] bg-surface lg:order-2">
        {frames > 0 && (
          // модель целиком: сверху место под подсказку, снизу запас, чтобы обувь не упиралась в край окна
          <div className="absolute inset-x-0 bottom-5 top-14">
            <Spin360 key={key} id={key} frames={frames} w={900} h={1200} label={`${COLORS[color]?.name ?? color}, ${g === "f" ? "женская модель" : "мужская модель"}`}
              src={(i) => `/looks/spin/${key}/${pad2(i)}.webp?v=${frames}`} blend hintClassName="-top-10" />
            {/* модель в белых сабо: точка ведёт в их карточку */}
            <div className="pointer-events-none absolute left-1/2 top-0 h-full -translate-x-1/2" style={{ aspectRatio: "3 / 4" }}>
              <Link href="/product/sabo" data-palette-sabo aria-label={t("catalog.looks.saboPin")} className="pointer-events-auto absolute left-[68%] top-[94%] grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center">
                <span className="pin-dot" />
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
