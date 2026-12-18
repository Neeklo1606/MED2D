"use client";
import { applyCatalog, PRODUCTS, type CatalogSnapshot } from "@/catalog/data";
import { setContentOverrides } from "@/content/registry";
import { useLook } from "@/configurator/store";

/** В браузере выбор цвета по умолчанию выравнивается по живому каталогу один раз, до первой отрисовки. */
let syncedPicks = false;

/**
 * Передаёт в браузер правки из админки (тексты и каталог) до рендера дочерних компонентов:
 * клиентские компоненты читают getField / PRODUCTS синхронно. На сервере данные уже в памяти (src/server/live.ts).
 */
export default function LiveData({ content, catalog, children }: { content: Record<string, string>; catalog: CatalogSnapshot | null; children: React.ReactNode }) {
  if (typeof window !== "undefined") {
    setContentOverrides(content);
    applyCatalog(catalog);
  }
  // Цвет по умолчанию у каждой вещи = первый цвет живого каталога. Стор создаётся по статическому каталогу,
  // а порядок цветов в админке может отличаться (у сабо первым стоит серый): без выравнивания сервер отрисовывал
  // один цвет выбранным, браузер другой, и в карточке примерочной оставались выбранными два кружка.
  const picks = useLook.getState().picks;
  const fresh = typeof window === "undefined" || !syncedPicks;
  for (const p of PRODUCTS) {
    if (!p.colors.length) continue;
    const cur = picks[p.slug];
    if (fresh || !cur || !p.colors.includes(cur.color)) picks[p.slug] = { color: p.colors[0], size: null };
  }
  if (typeof window !== "undefined") syncedPicks = true;
  return children;
}
