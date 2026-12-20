"use client";
import { useState } from "react";
import { COLORS, PRODUCTS, type Product } from "@/catalog/data";
import { getField as t } from "@/content/registry";
import CatalogCard from "./CatalogCard";

const FILTERS: { id: string; label: string; match: (p: Product) => boolean }[] = [
  { id: "all", label: "Все", match: () => true },
  { id: "clothes", label: "Одежда", match: (p) => ["top", "bottom", "coat"].includes(p.category) },
  { id: "head", label: "Головные уборы", match: (p) => p.category === "head" },
  { id: "feet", label: "Обувь", match: (p) => p.category === "feet" },
  { id: "accessory", label: "Аксессуары", match: (p) => p.category === "accessory" },
];

export default function CatalogGrid() {
  const [f, setF] = useState("all");
  const [col, setCol] = useState<string | null>(null);
  // нажатый фильтр остаётся на месте, даже если список стал короче (no-jank-web, п. 13)
  const pick = (id: string, btn: HTMLElement, color = false) => {
    const top = btn.getBoundingClientRect().top;
    if (color) setCol((c) => (c === id ? null : id)); else setF(id);
    requestAnimationFrame(() => { const d = btn.getBoundingClientRect().top - top; if (Math.abs(d) > 1) window.scrollBy(0, d); });
  };
  const list = PRODUCTS.filter(FILTERS.find((x) => x.id === f)!.match).filter((p) => !col || p.colors.includes(col));
  // цвета для фильтра: те, что есть хотя бы у двух вещей (костюмные и уборы), в порядке палитры
  const colors = Object.keys(COLORS).filter((c) => PRODUCTS.filter((p) => p.colors.includes(c)).length >= 2);
  return (
    <section aria-labelledby="all-products" className="mx-auto max-w-[1440px] scroll-mt-4 px-5 pb-12 pt-8 md:px-10 lg:pb-16">
      <h2 id="all-products" className="font-display text-[22px] font-black uppercase md:text-3xl">{t("catalog.grid.title")}</h2>
      <div role="group" aria-label={t("catalog.grid.filters")} className="no-scrollbar -mx-5 mt-3 flex gap-2 overflow-x-auto px-5 pb-1 md:mx-0 md:px-0">
        {FILTERS.map((x) => (
          <button key={x.id} type="button" aria-pressed={f === x.id} onClick={(e) => pick(x.id, e.currentTarget)}
            className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-medium ${f === x.id ? "bg-ink text-white" : "border border-line bg-surface hover:border-ink/30"}`}>{x.label}</button>
        ))}
      </div>
      <div role="group" aria-label={t("catalog.grid.colorFilter")} className="no-scrollbar -mx-5 mt-2 flex items-center gap-1 overflow-x-auto px-5 pb-1 md:mx-0 md:px-0">
        <span className="mr-1 shrink-0 text-sm text-muted">{t("catalog.card.color")}:</span>
        {colors.map((c) => (
          <button key={c} type="button" aria-pressed={col === c} aria-label={COLORS[c].name} title={COLORS[c].name} onClick={(e) => pick(c, e.currentTarget, true)}
            className="grid size-11 shrink-0 place-items-center rounded-full">
            <span className={`size-7 rounded-full ${c === "white" || c === "silver" ? "border border-ink/20" : ""} ${col === c ? "ring-2 ring-ink ring-offset-2 ring-offset-bg" : ""}`} style={{ background: COLORS[c].hex }} />
          </button>
        ))}
        {col && <button type="button" onClick={(e) => pick(col, e.currentTarget, true)} className="ml-1 min-h-11 shrink-0 px-2 text-sm underline underline-offset-2">{t("catalog.grid.colorReset")}</button>}
      </div>
      <ul className="mt-4 grid grid-cols-2 gap-2.5 sm:gap-3 md:grid-cols-3 lg:grid-cols-4">
        {list.map((p) => <li key={`${p.slug}:${col ?? ""}`}><CatalogCard p={p} tryOn="store" color={col && p.colors.includes(col) ? col : undefined} /></li>)}
        {!list.length && <li className="col-span-full rounded-[var(--radius-lg)] bg-surface p-6 text-center text-muted">{t("catalog.grid.empty")}</li>}
      </ul>
    </section>
  );
}
