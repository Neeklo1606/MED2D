/** CSV для Excel в русской локали: разделитель «;», UTF-8 с BOM, CRLF. */
export function toCsv(rows: (string | number | boolean | null | undefined)[][]) {
  const cell = (v: string | number | boolean | null | undefined) => {
    let s = v === null || v === undefined ? "" : String(v);
    // защита от формул при открытии в Excel
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + rows.map((r) => r.map(cell).join(";")).join("\r\n") + "\r\n";
}

/** Разбор CSV из Excel: BOM, разделитель «;» или «,» (по заголовку), кавычки с удвоением, CRLF. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  // снимаем защиту от формул, которую ставит toCsv
  return rows.map((r) => r.map((c) => c.replace(/^'(?=[=+\-@])/, "")));
}

export interface VariantUpdate { sku: string; priceKop?: number | null; stock?: number; available?: boolean; trackStock?: boolean }

/**
 * Импорт цен и остатков из CSV (тот же формат, что экспорт каталога). Ключ: «Артикул».
 * Необязательные колонки: «Цена, ₽» (пусто = цена уточняется), «Остаток», «В наличии», «Учёт остатка» (да/нет).
 */
export function planCatalogImport(rows: string[][]): { updates: VariantUpdate[]; errors: string[] } {
  const errors: string[] = [];
  if (!rows.length) return { updates: [], errors: ["Файл пустой"] };
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names: string[]) => head.findIndex((h) => names.some((n) => h === n || h.startsWith(n)));
  const iSku = col("артикул", "sku");
  if (iSku < 0) return { updates: [], errors: ["Нет колонки «Артикул»"] };
  const iPrice = col("цена"), iStock = col("остаток"), iAvail = col("в наличии"), iTrack = col("учёт остатка", "учет остатка");
  if ([iPrice, iStock, iAvail, iTrack].every((i) => i < 0)) return { updates: [], errors: ["Нет колонок для обновления: «Цена, ₽», «Остаток», «В наличии» или «Учёт остатка»"] };
  const yesNo = (v: string) => { const s = v.trim().toLowerCase(); return ["да", "yes", "1", "true", "+"].includes(s) ? true : ["нет", "no", "0", "false", "-", ""].includes(s) ? false : null; };
  const updates: VariantUpdate[] = [];
  const seen = new Set<string>();
  rows.slice(1).forEach((r, n) => {
    const line = n + 2;
    const sku = (r[iSku] ?? "").trim();
    if (!sku) return;
    if (seen.has(sku)) { errors.push(`Строка ${line}: артикул ${sku} повторяется`); return; }
    seen.add(sku);
    const u: VariantUpdate = { sku };
    if (iPrice >= 0) {
      const raw = (r[iPrice] ?? "").replace(/[\s  ₽]/g, "").replace(",", ".");
      if (!raw) u.priceKop = null;
      else if (!/^\d+(\.\d{1,2})?$/.test(raw) || Number(raw) > 10_000_000) { errors.push(`Строка ${line}: цена «${r[iPrice]}»`); return; }
      else u.priceKop = Math.round(Number(raw) * 100);
    }
    if (iStock >= 0) {
      const raw = (r[iStock] ?? "").trim();
      if (raw) {
        if (!/^\d{1,7}$/.test(raw)) { errors.push(`Строка ${line}: остаток «${raw}»`); return; }
        u.stock = Number(raw);
      }
    }
    for (const [i, key] of [[iAvail, "available"], [iTrack, "trackStock"]] as const) {
      if (i < 0) continue;
      const v = yesNo(r[i] ?? "");
      if (v === null) { errors.push(`Строка ${line}: «${r[i]}», нужно «да» или «нет»`); return; }
      u[key] = v;
    }
    updates.push(u);
  });
  return { updates, errors };
}
