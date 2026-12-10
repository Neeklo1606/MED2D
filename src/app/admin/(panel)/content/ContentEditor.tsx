"use client";
import { useActionState, useState } from "react";
import type { ActionState } from "../../_ui/ActionForm";
import { btn, input } from "../../_ui/ui";

type Act = (prev: ActionState, fd: FormData) => Promise<ActionState>;
type Rev = { id: number; after: string; by: string | null; at: string; restore: (prev: ActionState) => Promise<ActionState> };

const when = (iso: string) => new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow" }).format(new Date(iso));

function RevisionRow({ r, current }: { r: Rev; current: string }) {
  const [, act, pending] = useActionState(r.restore, null);
  return (
    <li className="flex items-start justify-between gap-3 py-2">
      <span className="min-w-0">
        <span className="block text-[12px] text-muted">{when(r.at)} · {r.by ?? "система"}</span>
        <span className="block whitespace-pre-line break-words">{r.after}</span>
      </span>
      {r.after !== current && (
        <form action={act}><button disabled={pending} className={`${btn.ghost} min-h-9 shrink-0 px-3 text-[13px]`}>{pending ? "..." : "Вернуть"}</button></form>
      )}
    </li>
  );
}

/** Редактор одного поля: правка, предпросмотр, счётчик, сброс к значению по умолчанию и история. */
export default function ContentEditor({ id, label, hint, maxLength, value, def, edited, revisions, save, reset }: {
  id: string; label: string; hint?: string; maxLength?: number; value: string; def: string;
  edited: { by: string | null; at: string } | null; revisions: Rev[]; save: Act; reset: (prev: ActionState) => Promise<ActionState>;
}) {
  const [text, setText] = useState(value);
  // значение с сервера сменилось (сохранение, сброс, возврат версии): показываем его
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value);
  }
  const [saved, saveAct, saving] = useActionState(save, null);
  const [resetState, resetAct, resetting] = useActionState(reset, null);
  const state = resetState ?? saved;
  const dirty = text.trim() !== value;
  const over = maxLength !== undefined && text.trim().length > maxLength;
  const long = (maxLength ?? 0) > 90 || def.length > 90 || def.includes("\n");

  return (
    <article className="rounded-[var(--radius-card)] border border-line bg-card p-4" data-field={id}>
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3">
        <label htmlFor={`f-${id}`} className="text-[14px] font-semibold">{label}</label>
        <code className="text-[11px] text-muted">{id}</code>
      </div>
      {hint && <p className="mb-1.5 text-[12px] text-muted">{hint}</p>}
      <form action={saveAct}>
        {long ? (
          <textarea id={`f-${id}`} name="value" rows={3} value={text} onChange={(e) => setText(e.target.value)} className={input} />
        ) : (
          <input id={`f-${id}`} name="value" value={text} onChange={(e) => setText(e.target.value)} className={input} />
        )}
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted">
          <span className={over ? "font-semibold text-[#9b2c2c]" : ""}>{text.trim().length}{maxLength ? ` из ${maxLength}` : ""}</span>
          {edited ? <span className="rounded-full bg-[#e8eefb] px-2 py-0.5 text-accent">изменено {when(edited.at)}{edited.by ? `, ${edited.by}` : ""}</span> : <span>по умолчанию</span>}
        </div>
        {dirty && (
          <div className="mt-2 rounded-[var(--radius-sm)] border border-dashed border-line bg-surface p-3" aria-label="Предпросмотр">
            <p className="mb-1 text-[11px] uppercase tracking-wide text-muted">Предпросмотр</p>
            <p className="whitespace-pre-line break-words text-[15px]">{text.trim() || <span className="text-muted">пусто</span>}</p>
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2 empty:hidden">
          {(dirty || saving) && <button disabled={saving || over} className={`${btn.primary} min-h-10 px-4 text-sm`}>{saving ? "Сохраняю..." : "Сохранить"}</button>}
          {dirty && <button type="button" className={`${btn.ghost} min-h-10 px-4 text-sm`} onClick={() => setText(value)}>Отменить</button>}
          {edited && <button type="submit" formAction={resetAct} disabled={resetting} className={`${btn.ghost} min-h-10 px-4 text-sm`}>По умолчанию</button>}
          <span aria-live="polite" className="text-sm">
            {state?.error && <span role="alert" className="font-medium text-[#9b2c2c]">{state.error}</span>}
            {state?.ok && !saving && !resetting && <span className="font-medium text-[#1d6b3d]" data-saved>{state.ok}</span>}
          </span>
        </div>
      </form>
      {(edited || revisions.length > 0) && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-[13px] text-muted">По умолчанию и история ({revisions.length})</summary>
          <p className="mt-2 rounded-[var(--radius-sm)] bg-bg px-3 py-2 whitespace-pre-line"><span className="block text-[12px] text-muted">По умолчанию</span>{def}</p>
          {revisions.length > 0 && <ol className="mt-1 divide-y divide-line">{revisions.map((r) => <RevisionRow key={r.id} r={r} current={value} />)}</ol>}
        </details>
      )}
    </article>
  );
}
