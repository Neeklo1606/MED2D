import type { KeyboardEvent } from "react";

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/** Стрелки в группе role="radiogroup" из кнопок: выбор переходит к соседнему доступному варианту, как у обычных radio. */
export function radioKeys(e: KeyboardEvent<HTMLElement>) {
  const step = STEP[e.key];
  if (!step) return;
  const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)')];
  const i = all.indexOf(document.activeElement as HTMLButtonElement);
  if (i < 0) return;
  e.preventDefault();
  const next = all[(i + step + all.length) % all.length];
  next.focus();
  next.click();
}

/** В группе одна остановка Tab: выбранный вариант, а пока ничего не выбрано — первый доступный. */
export const radioTab = <T,>(value: T, selected: T | null | undefined, options: readonly T[]) =>
  value === (selected != null && options.includes(selected) ? selected : options[0]) ? 0 : -1;
