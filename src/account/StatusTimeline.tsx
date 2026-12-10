import { statusLabel } from "@/lib/order-status";

const STEPS = ["new", "confirmed", "shipped", "completed"] as const;
const STEP_OF: Record<string, number> = { new: 0, in_progress: 0, contacted: 0, awaiting_payment: 0, confirmed: 1, paid: 1, shipped: 2, completed: 3 };
const STEP_LABEL = ["Принята", "Подтверждена", "Отправлена", "Выполнена"];

export const fmtDate = (d: Date, time = false) =>
  new Intl.DateTimeFormat("ru-RU", time ? { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow" } : { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Moscow" }).format(d);

export function StatusPill({ status }: { status: string }) {
  const tone = status === "cancelled" || status === "refunded" ? "bg-red-50 text-red-800" : status === "completed" ? "bg-bg text-ink" : "bg-accent/10 text-accent";
  return <span data-status={status} className={`inline-flex shrink-0 items-center rounded-full px-3 py-1 text-xs font-semibold ${tone}`}>{statusLabel(status)}</span>;
}

/** Короткая шкала этапов заказа: принята, подтверждена, отправлена, выполнена. */
export function StatusSteps({ status }: { status: string }) {
  if (status === "cancelled" || status === "refunded") return null;
  const at = STEP_OF[status] ?? 0;
  return (
    <ol className="grid grid-cols-4 gap-1.5" aria-label="Этапы заказа">
      {STEPS.map((s, i) => (
        <li key={s} aria-current={i === at ? "step" : undefined} className="min-w-0">
          <span className={`block h-1.5 rounded-full ${i <= at ? "bg-accent" : "bg-line"}`} />
          <span className={`mt-1.5 block break-words text-[10.5px] leading-tight md:text-xs ${i === at ? "font-semibold text-ink" : "text-muted"}`}>{STEP_LABEL[i]}</span>
        </li>
      ))}
    </ol>
  );
}

/** История смены статусов из order_event. */
export function StatusHistory({ events }: { events: { id: number; status: string; at: Date }[] }) {
  if (!events.length) return null;
  return (
    <ol className="relative space-y-4 pl-6" data-timeline>
      <span className="absolute bottom-2 left-[7px] top-2 w-px bg-line" aria-hidden />
      {events.map((e, i) => {
        const last = i === events.length - 1;
        return (
          <li key={e.id} className="relative">
            <span className={`absolute -left-6 top-1 size-[15px] rounded-full border-[3px] ${last ? "border-accent bg-white" : "border-surface bg-line"}`} aria-hidden />
            <p className={`text-sm ${last ? "font-semibold" : ""}`}>{statusLabel(e.status)}</p>
            <p className="text-xs text-muted">{fmtDate(e.at, true)}</p>
          </li>
        );
      })}
    </ol>
  );
}
