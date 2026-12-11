/** Счётчик количества 1-20 (корзина, карточка товара). */
export function Stepper({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <div className="inline-flex items-center rounded-full border border-line" role="group" aria-label={label}>
      <button type="button" className="press grid size-11 place-items-center text-lg" aria-label="Меньше" disabled={value <= 1} onClick={() => onChange(value - 1)}>−</button>
      <span className="min-w-6 text-center text-sm font-semibold tabular-nums" aria-live="polite">{value}</span>
      <button type="button" className="press grid size-11 place-items-center text-lg" aria-label="Больше" disabled={value >= 20} onClick={() => onChange(value + 1)}>+</button>
    </div>
  );
}
