"use client";
import { useActionState } from "react";
import { btn } from "./ui";

export type ActionState = { ok?: string; error?: string; fields?: Record<string, string> } | null;
type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;

/** Форма с server action: кнопка блокируется на время запроса, результат показывается рядом. */
export default function ActionForm({
  action, children, submit = "Сохранить", submitClass = btn.primary, className = "", confirm, inline = false, testId,
}: {
  action: Action; children?: React.ReactNode; submit?: string; submitClass?: string; className?: string; confirm?: string; inline?: boolean; testId?: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form action={formAction} className={className} data-testid={testId}
      onSubmit={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}>
      {children}
      <div className={inline ? "relative" : "mt-3 flex flex-wrap items-center gap-3"}>
        <button type="submit" disabled={pending} className={submitClass}>
          {/* ширина кнопки не меняется: подпись остаётся на месте, поверх неё крутится индикатор */}
          <span className="grid place-items-center">
            <span className={`col-start-1 row-start-1 ${pending ? "invisible" : ""}`}>{submit}</span>
            {pending && <span className="col-start-1 row-start-1 size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-label="Сохраняю" />}
          </span>
        </button>
        {/* в строке результат висит под кнопкой и не участвует в раскладке: иначе ряд переносится и кнопка прыгает */}
        <span aria-live="polite" className={inline ? "absolute left-0 top-full w-max max-w-[220px] pt-0.5 text-[12px] leading-tight" : "text-sm"}>
          {state?.error && !pending && <span className="font-medium text-[#9b2c2c]" role="alert">{state.error}</span>}
          {state?.ok && !pending && <span className="font-medium text-[#1d6b3d]" data-saved>{state.ok}</span>}
        </span>
      </div>
    </form>
  );
}
