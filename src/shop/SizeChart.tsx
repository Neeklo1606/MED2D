"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { CLOTH_CHART, recommend, SHOE_CHART, SIZE_CHART_NOTE, type SizeAdvice } from "@/catalog/sizes";
import { getField as t } from "@/content/registry";

const KEY = "medform-body";
interface Form { gender: "f" | "m"; height: string; weight: string; chest: string; waist: string; hips: string; foot: string }
const EMPTY: Form = { gender: "f", height: "", weight: "", chest: "", waist: "", hips: "", foot: "" };

function loadForm(): Form {
  try { return { ...EMPTY, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return EMPTY; }
}
const num = (v: string) => { const n = Number(v.replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : undefined; };

/** Рекомендация по форме или null, пока рост и вес не введены (или явно неправдоподобны). */
export function adviceFor(f: Form): SizeAdvice | null {
  const h = num(f.height), w = num(f.weight);
  if (!h || !w || h < 130 || h > 215 || w < 35 || w > 200) return null;
  return recommend({ gender: f.gender, height: h, weight: w, chest: num(f.chest), waist: num(f.waist), hips: num(f.hips), foot: num(f.foot) });
}

export interface SizeGuideProps {
  onClose: () => void;
  /** Выбрать рекомендованный размер (одежда и, если введена стопа, сабо). */
  onPick?: (a: SizeAdvice) => void;
  /** Подпись кнопки выбора (на странице товара — «Выбрать размер», в конфигураторе — «для всех вещей»). */
  pickLabel?: string;
  /** Показывать поле стопы и таблицу сабо. */
  shoes?: boolean;
  /** Открыть сразу таблицу сабо (страница сабо). */
  shoesOnly?: boolean;
}

/**
 * Подбор размера и таблица размеров: модальный dialog (фокус внутри, Esc и тап по фону закрывают).
 * Сетка примерная (src/catalog/sizes.ts), введённые рост и вес запоминаются только в этом браузере.
 */
export default function SizeChart({ onClose, onPick, pickLabel, shoes = true, shoesOnly = false }: SizeGuideProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [form, setForm] = useState<Form>(EMPTY);
  const [more, setMore] = useState(false);
  const [tab, setTab] = useState<"cloth" | "shoe">(shoesOnly ? "shoe" : "cloth");
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    const saved = loadForm();
    // форма из прошлого визита (только в этом браузере)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setForm(saved);
    if (saved.chest || saved.waist || saved.hips) setMore(true);
  }, []);
  const set = (k: keyof Form, v: string) => setForm((f) => {
    const next = { ...f, [k]: v };
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* приватный режим */ }
    return next;
  });
  const advice = useMemo(() => adviceFor(form), [form]);
  const close = () => ref.current?.close();
  const field = (k: keyof Form, label: string, max = 3) => (
    <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">
      {label}
      <input inputMode="decimal" autoComplete="off" maxLength={max + 2} value={form[k]} onChange={(e) => set(k, e.target.value.replace(/[^\d.,]/g, ""))}
        data-size-field={k}
        className="min-h-11 w-full rounded-[12px] border border-line bg-bg px-3 text-base text-ink tabular-nums outline-none focus:border-ink/40" />
    </label>
  );
  const seg = "min-h-10 flex-1 rounded-full text-sm font-medium transition-colors";
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby={`${id}-t`} data-size-guide
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}
      className="fade-up m-auto max-h-[calc(100dvh-24px)] w-[min(calc(100vw-24px),480px)] overflow-y-auto rounded-[var(--radius-lg)] bg-surface p-0 text-ink backdrop:bg-black/45">
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 id={`${id}-t`} className="pt-2 font-display text-base uppercase leading-tight">{t("catalog.size.title")}</h2>
          <button type="button" onClick={close} aria-label={t("catalog.sizeChart.close")} className="-mr-2 -mt-1 grid size-11 shrink-0 place-items-center rounded-full hover:bg-bg">
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <p className="mt-1 text-sm leading-snug text-muted">{t("catalog.size.lead")}</p>

        {!shoesOnly && (
          <>
            <div role="radiogroup" aria-label="Крой" className="mt-4 flex gap-1 rounded-full bg-bg p-1">
              {(["f", "m"] as const).map((g) => (
                <button key={g} type="button" role="radio" aria-checked={form.gender === g} onClick={() => set("gender", g)}
                  className={`${seg} ${form.gender === g ? "bg-ink text-white" : "text-ink"}`}>{t(g === "f" ? "catalog.size.female" : "catalog.size.male")}</button>
              ))}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              {field("height", t("catalog.size.height"))}
              {field("weight", t("catalog.size.weight"))}
            </div>
            <button type="button" aria-expanded={more} onClick={() => setMore((v) => !v)} className="mt-2 flex min-h-11 items-center gap-1.5 text-sm underline decoration-line underline-offset-[3px]">
              {t("catalog.size.more")}
              <svg viewBox="0 0 24 24" className={`size-4 transition-transform ${more ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
            </button>
            {more && (
              <div className="grid grid-cols-3 gap-2.5">
                {field("chest", t("catalog.sizeChart.colChest"))}
                {field("waist", t("catalog.size.colWaist"))}
                {field("hips", t("catalog.sizeChart.colHips"))}
              </div>
            )}
          </>
        )}
        {shoes && <div className={shoesOnly ? "mt-4" : "mt-2.5"}>{field("foot", t("catalog.size.foot"), 4)}</div>}

        <div role="status" aria-live="polite" data-size-result={advice?.size ?? ""} className="mt-4 rounded-[16px] bg-bg p-4">
          {shoesOnly ? <ShoeResult foot={form.foot} /> : advice ? (
            <>
              <p className="text-xs text-muted">{t("catalog.size.result")}</p>
              <p className="mt-0.5 flex items-baseline gap-2">
                <span className="font-display text-[28px] leading-none">{advice.size}</span>
                <span className="text-sm text-muted">{advice.ru}</span>
                {advice.shoe && <span className="ml-auto text-sm">{t("catalog.size.shoe")}: <b className="tabular-nums">{advice.shoe}</b></span>}
              </p>
              <p className="mt-2 text-xs leading-snug text-muted">
                {t(advice.by === "measures" ? "catalog.size.measured" : "catalog.size.estimate")}
                {advice.between ? ` ${t("catalog.size.between")}` : ""}
              </p>
            </>
          ) : <p className="text-sm text-muted">{t("catalog.size.empty")}</p>}
        </div>
        {onPick && (
          <button type="button" disabled={!(shoesOnly ? shoeOnlyAdvice(form) : advice)}
            onClick={() => { const a = shoesOnly ? shoeOnlyAdvice(form) : advice; if (a) { onPick(a); close(); } }}
            className="press mt-3 min-h-12 w-full rounded-full bg-accent text-sm font-semibold text-white disabled:opacity-40">
            {pickLabel ?? t("catalog.size.apply")}
          </button>
        )}

        <div className="mt-6 flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold">{t("catalog.sizeChart.title")}</h3>
          {shoes && !shoesOnly && (
            <div role="tablist" className="flex gap-1 rounded-full bg-bg p-1">
              {(["cloth", "shoe"] as const).map((k) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                  className={`min-h-8 rounded-full px-3 text-xs font-medium ${tab === k ? "bg-ink text-white" : ""}`}>{t(k === "cloth" ? "catalog.size.tabCloth" : "catalog.size.shoe")}</button>
              ))}
            </div>
          )}
        </div>
        {tab === "cloth" ? (
          <table className="mt-2 w-full text-sm tabular-nums">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th scope="col" className="pb-2 font-medium">{t("catalog.sizeChart.colSize")}</th>
                <th scope="col" className="pb-2 font-medium">{t("catalog.size.colRu")}</th>
                <th scope="col" className="pb-2 font-medium">{t("catalog.sizeChart.colChest")}</th>
                <th scope="col" className="pb-2 font-medium">{t("catalog.size.colWaist")}</th>
                <th scope="col" className="pb-2 font-medium">{t("catalog.sizeChart.colHips")}</th>
              </tr>
            </thead>
            <tbody>
              {CLOTH_CHART.map((r) => (
                <tr key={r.size} className={`border-t border-line ${advice?.size === r.size && !shoesOnly ? "bg-accent/[0.07]" : ""}`}>
                  <th scope="row" className="py-2.5 pl-1 text-left font-semibold">{r.size}</th>
                  <td>{r.ru}</td><td>{r.chest.join("–")}</td><td>{r.waist.join("–")}</td><td>{r.hips.join("–")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="mt-2 w-full text-sm tabular-nums">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th scope="col" className="pb-2 font-medium">{t("catalog.sizeChart.colSize")}</th>
                <th scope="col" className="pb-2 font-medium">{t("catalog.size.colFoot")}</th>
              </tr>
            </thead>
            <tbody>
              {SHOE_CHART.map((r) => (
                <tr key={r.size} className={`border-t border-line ${advice?.shoe === r.size ? "bg-accent/[0.07]" : ""}`}>
                  <th scope="row" className="py-2 pl-1 text-left font-semibold">{r.size}</th><td>{r.foot[0].toFixed(1)}–{r.foot[1].toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-3 text-xs leading-snug text-muted">{t("catalog.sizeChart.hint")} {SIZE_CHART_NOTE}</p>
      </div>
    </dialog>
  );
}

/** Только сабо: размер по стопе без роста и веса. */
function shoeOnlyAdvice(f: Form): SizeAdvice | null {
  const a = recommend({ gender: f.gender, height: 170, weight: 65, foot: num(f.foot) });
  return a.shoe ? a : null;
}

function ShoeResult({ foot }: { foot: string }) {
  const a = shoeOnlyAdvice({ ...EMPTY, foot });
  return a ? (
    <p className="flex items-baseline gap-2"><span className="text-xs text-muted">{t("catalog.size.shoe")}</span><span className="font-display text-[28px] leading-none">{a.shoe}</span></p>
  ) : <p className="text-sm text-muted">{t("catalog.size.foot")}</p>;
}
