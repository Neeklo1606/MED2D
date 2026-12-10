"use client";
import { applyCatalog, PRODUCTS, type CatalogSnapshot } from "@/catalog/data";
import { setContentOverrides } from "@/content/registry";
import { useLook } from "@/configurator/store";

/**
 * Передаёт в браузер правки из админки (тексты и каталог) до рендера дочерних компонентов:
 * клиентские компоненты читают getField / PRODUCTS синхронно. На сервере данные уже в памяти (src/server/live.ts).
 */
export default function LiveData({ content, catalog, children }: { content: Record<string, string>; catalog: CatalogSnapshot | null; children: React.ReactNode }) {
  if (typeof window !== "undefined") {
    setContentOverrides(content);
    applyCatalog(catalog);
  }
  // у новых товаров нет выбранного цвета в сторе примерочной: дополняем на месте
  const picks = useLook.getState().picks;
  for (const p of PRODUCTS) {
    if (!p.colors.length) continue;
    const cur = picks[p.slug];
    if (!cur || !p.colors.includes(cur.color)) picks[p.slug] = { color: p.colors[0], size: null };
  }
  return children;
}
