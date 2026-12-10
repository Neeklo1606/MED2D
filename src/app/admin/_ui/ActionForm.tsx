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
      <div className={`${inline ? "" : "mt-3"} flex flex-wrap items-center gap-3`}>
        <button type="submit" disabled={pending} className={submitClass}>{pending ? "Сохраняю..." : submit}</button>
        <span aria-live="polite" className="text-sm">
          {state?.error && <span className="font-medium text-[#9b2c2c]" role="alert">{state.error}</span>}
          {state?.ok && !pending && <span className="font-medium text-[#1d6b3d]" data-saved>{state.ok}</span>}
        </span>
      </div>
    </form>
  );
}
