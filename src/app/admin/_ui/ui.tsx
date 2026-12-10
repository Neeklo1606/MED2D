import Link from "next/link";
import { STATUS_LABELS, STATUS_TONE, type OrderStatus } from "@/server/admin/labels";

/** Небольшой набор элементов админки на токенах витрины (docs/design-tokens.md). */

export const input =
  "block w-full min-h-11 rounded-[var(--radius-sm)] border border-line bg-surface px-3 py-2 text-[15px] text-ink outline-none transition-colors focus:border-accent";
export const btn = {
  primary: "press inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-accent px-5 text-[15px] font-semibold text-white disabled:opacity-50",
  dark: "press inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-ink px-5 text-[15px] font-semibold text-white disabled:opacity-50",
  ghost: "press inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-line bg-surface px-5 text-[15px] font-medium text-ink hover:border-ink/40 disabled:opacity-50",
  danger: "press inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-[#e3b5b5] bg-surface px-5 text-[15px] font-medium text-[#9b2c2c] hover:bg-[#fbeeee]",
  link: "text-accent underline-offset-2 hover:underline",
};

export function PageHead({ title, lead, action }: { title: string; lead?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="font-display text-[22px] font-bold uppercase leading-tight tracking-[-0.03em] md:text-[28px]">{title}</h1>
        {lead && <p className="mt-1 text-sm text-muted">{lead}</p>}
      </div>
      {action}
    </div>
  );
}

export function Card({ title, children, className = "", action }: { title?: string; children: React.ReactNode; className?: string; action?: React.ReactNode }) {
  return (
    <section className={`rounded-[var(--radius-card)] border border-line bg-card p-4 md:p-5 ${className}`}>
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-3">
          {title && <h2 className="text-[15px] font-semibold">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Field({ label, hint, children, className = "" }: { label: string; hint?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-[13px] text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[12px] text-muted">{hint}</span>}
    </label>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const s = status as OrderStatus;
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-semibold ${STATUS_TONE[s] ?? "bg-bg text-ink"}`}>{STATUS_LABELS[s] ?? status}</span>;
}

export function Notice({ tone = "info", children }: { tone?: "info" | "ok" | "error"; children: React.ReactNode }) {
  const cls = { info: "bg-[#e8eefb] text-accent", ok: "bg-[#e3f4ea] text-[#1d6b3d]", error: "bg-[#f6e3e3] text-[#9b2c2c]" }[tone];
  return <p role={tone === "error" ? "alert" : "status"} className={`rounded-[var(--radius-sm)] px-3 py-2 text-sm ${cls}`}>{children}</p>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-[var(--radius-card)] border border-dashed border-line px-4 py-10 text-center text-sm text-muted">{children}</p>;
}

export function Pager({ page, hasNext, href }: { page: number; hasNext: boolean; href: (p: number) => string }) {
  if (page <= 1 && !hasNext) return null;
  return (
    <nav aria-label="Страницы" className="mt-4 flex items-center justify-center gap-2 text-sm">
      {page > 1 && <Link className={btn.ghost} href={href(page - 1)}>Назад</Link>}
      <span className="px-2 text-muted">Страница {page}</span>
      {hasNext && <Link className={btn.ghost} href={href(page + 1)}>Дальше</Link>}
    </nav>
  );
}
