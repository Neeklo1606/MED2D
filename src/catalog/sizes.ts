/**
 * Размерная сетка. ПРИМЕРНАЯ: значения типовые для медодежды свободного кроя, уточняются у заказчика.
 * Единственный источник для таблицы размеров, подбора и сидов БД (size_chart); дальше правится в админке.
 */
export interface ClothRow {
  size: string;
  /** Российский размер. */
  ru: string;
  /** Обхваты, см: [от, до]. */
  chest: [number, number];
  waist: [number, number];
  hips: [number, number];
}

export const CLOTH_CHART: ClothRow[] = [
  { size: "XS", ru: "40–42", chest: [80, 86], waist: [62, 68], hips: [86, 92] },
  { size: "S", ru: "44–46", chest: [86, 92], waist: [68, 74], hips: [92, 98] },
  { size: "M", ru: "46–48", chest: [92, 100], waist: [74, 82], hips: [98, 104] },
  { size: "L", ru: "50–52", chest: [100, 108], waist: [82, 90], hips: [104, 110] },
  { size: "XL", ru: "54–56", chest: [108, 116], waist: [90, 98], hips: [110, 116] },
];

/** Сабо: длина стопы, см (от пятки до большого пальца). */
export const SHOE_CHART: { size: string; foot: [number, number] }[] = [
  { size: "36", foot: [22.6, 23.0] }, { size: "37", foot: [23.1, 23.7] }, { size: "38", foot: [23.8, 24.4] },
  { size: "39", foot: [24.5, 25.0] }, { size: "40", foot: [25.1, 25.7] }, { size: "41", foot: [25.8, 26.4] },
  { size: "42", foot: [26.5, 27.0] }, { size: "43", foot: [27.1, 27.7] }, { size: "44", foot: [27.8, 28.4] },
  { size: "45", foot: [28.5, 29.0] },
];

export const SIZE_CHART_NOTE = "Сетка предварительная, уточняется у фабрики.";

export interface Body {
  gender: "f" | "m";
  height: number;
  weight: number;
  chest?: number;
  waist?: number;
  hips?: number;
  /** Длина стопы, см, или привычный размер обуви (36–45). */
  foot?: number;
}

export interface SizeAdvice {
  size: string;
  ru: string;
  /** По меркам (точнее) или по росту и весу (оценка). */
  by: "measures" | "estimate";
  /** Между размерами: советуем больший (крой свободный). */
  between: boolean;
  shoe: string | null;
}

/** Обхваты по росту и весу: грубая оценка для тех, кто не мерил. */
export function estimateMeasures(gender: "f" | "m", height: number, weight: number) {
  // поправка на рост: при том же весе высокий человек стройнее
  const w = weight * Math.pow(170 / Math.max(140, Math.min(210, height)), 0.6);
  return gender === "f"
    ? { chest: 55 + 0.6 * w, waist: 33 + 0.65 * w, hips: 59 + 0.62 * w }
    : { chest: 58 + 0.52 * w, waist: 30 + 0.68 * w, hips: 60 + 0.48 * w };
}

/** Строка сетки по одной мерке и где внутри диапазона (0 — нижняя граница, 1 — верхняя). */
function rowBy(value: number, key: "chest" | "waist" | "hips"): { i: number; f: number } {
  const rows = CLOTH_CHART;
  for (let i = 0; i < rows.length; i++) {
    const [lo, hi] = rows[i][key];
    if (value <= hi) return { i, f: Math.max(0, (value - lo) / (hi - lo)) };
  }
  return { i: rows.length - 1, f: 1 };
}

export function shoeSize(foot: number | undefined): string | null {
  if (!foot || !Number.isFinite(foot)) return null;
  if (foot >= 34 && foot <= 47) { // ввели размер обуви, а не длину стопы
    const s = String(Math.round(foot));
    return SHOE_CHART.some((r) => r.size === s) ? s : null;
  }
  const row = SHOE_CHART.find((r) => foot <= r.foot[1]) ?? null;
  return foot < SHOE_CHART[0].foot[0] - 0.6 || foot > SHOE_CHART.at(-1)!.foot[1] + 0.6 ? null : (row ?? SHOE_CHART.at(-1)!).size;
}

/** Рекомендация размера: по самой крупной из мерок, при пограничном значении — больший. */
export function recommend(b: Body): SizeAdvice {
  const measured = !!(b.chest || b.waist || b.hips);
  const est = estimateMeasures(b.gender, b.height, b.weight);
  const m = { chest: b.chest ?? (measured ? undefined : est.chest), waist: b.waist ?? (measured ? undefined : est.waist), hips: b.hips ?? (measured ? undefined : est.hips) };
  const hits = (["chest", "waist", "hips"] as const).flatMap((k) => (m[k] ? [rowBy(m[k]!, k)] : []));
  // у верхней границы диапазона — следующий размер: крой свободный, в меньшем будет тесно
  const EDGE = 0.85;
  const i = Math.min(CLOTH_CHART.length - 1, Math.max(...hits.map((h) => h.i + (h.f > EDGE ? 1 : 0))));
  const row = CLOTH_CHART[i];
  return { size: row.size, ru: row.ru, by: measured ? "measures" : "estimate", between: hits.some((h) => h.f > EDGE), shoe: shoeSize(b.foot) };
}

/** Таблица для БД (size_chart.table) и для показа. */
export function chartTable(): string[][] {
  return [["Размер", "Рос. размер", "Грудь, см", "Талия, см", "Бёдра, см"],
    ...CLOTH_CHART.map((r) => [r.size, r.ru, r.chest.join("–"), r.waist.join("–"), r.hips.join("–")])];
}
