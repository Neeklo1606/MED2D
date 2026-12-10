import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { requireAdmin } from "@/server/admin/auth";
import { ACTION_LABELS, dt } from "@/server/admin/labels";
import { db, schema } from "@/server/db";
import { Empty, PageHead, Pager } from "../../_ui/ui";

export const metadata: Metadata = { title: "Журнал" };

const short = (v: unknown) => {
  if (v === null || v === undefined) return "";
  const s = JSON.stringify(v);
  return s.length > 240 ? `${s.slice(0, 240)}…` : s;
};

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ page?: string; actor?: string }> }) {
  await requireAdmin("audit");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const per = 50;
  const rows = await db.select().from(schema.auditLog).where(sp.actor ? eq(schema.auditLog.actor, sp.actor) : undefined)
    .orderBy(desc(schema.auditLog.at), desc(schema.auditLog.id)).limit(per + 1).offset((page - 1) * per);
  return (
    <>
      <PageHead title="Журнал действий" lead="Каждая запись из админки: кто, когда и что изменил." />
      {rows.length === 0 ? <Empty>Записей нет.</Empty> : (
        <ul className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-card text-sm" data-testid="audit">
          {rows.slice(0, per).map((r) => (
            <li key={r.id} className="grid gap-x-4 gap-y-0.5 border-b border-line px-4 py-2.5 last:border-b-0 md:grid-cols-[140px_200px_minmax(0,1fr)]">
              <span className="text-[13px] text-muted tabular-nums">{dt(r.at)}</span>
              <span className="truncate">{r.actor}</span>
              <span className="min-w-0">
                <span className="font-medium">{ACTION_LABELS[r.action] ?? r.action}</span>{r.target ? <span className="text-muted"> · {r.target}</span> : null}
                {r.data ? <code className="mt-0.5 block break-all text-[12px] text-muted">{short(r.data)}</code> : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      <Pager page={page} hasNext={rows.length > per} href={(p) => `/admin/audit?page=${p}`} />
    </>
  );
}
