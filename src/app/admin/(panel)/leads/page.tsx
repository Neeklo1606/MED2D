import type { Metadata } from "next";
import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { requireAdmin } from "@/server/admin/auth";
import { dt, LEAD_KINDS, LEAD_STATUSES } from "@/server/admin/labels";
import { db, schema } from "@/server/db";
import { setLeadStatus } from "../../_actions/orders";
import ActionForm from "../../_ui/ActionForm";
import { btn, Empty, input, PageHead, Pager } from "../../_ui/ui";

export const metadata: Metadata = { title: "Заявки" };

export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ status?: string; page?: string }> }) {
  await requireAdmin("leads");
  const sp = await searchParams;
  const status = sp.status && sp.status in LEAD_STATUSES ? sp.status : undefined;
  const page = Math.max(1, Number(sp.page) || 1);
  const per = 30;
  const rows = await db.select().from(schema.lead).where(status ? eq(schema.lead.status, status) : undefined)
    .orderBy(desc(schema.lead.createdAt)).limit(per + 1).offset((page - 1) * per);

  return (
    <>
      <PageHead title="Заявки" lead="Вопросы с сайта и запросы по размерам." />
      <nav aria-label="Статусы" className="mb-4 flex flex-wrap gap-1.5">
        <Link href="/admin/leads" className={`rounded-full px-3.5 py-2 text-[13px] font-medium ${!status ? "bg-ink text-white" : "border border-line bg-surface"}`}>Все</Link>
        {Object.entries(LEAD_STATUSES).map(([k, v]) => (
          <Link key={k} href={`/admin/leads?status=${k}`} className={`rounded-full px-3.5 py-2 text-[13px] font-medium ${status === k ? "bg-ink text-white" : "border border-line bg-surface"}`}>{v}</Link>
        ))}
      </nav>
      {rows.length === 0 ? <Empty>Заявок нет.</Empty> : (
        <ul className="space-y-3">
          {rows.slice(0, per).map((l) => {
            const contact = l.data.contact ?? l.data.phone ?? l.data.email ?? "";
            const href = contact.includes("@") ? `mailto:${contact}` : `tel:${contact.replace(/[^\d+]/g, "")}`;
            return (
              <li key={l.id} className="rounded-[var(--radius-card)] border border-line bg-card p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-semibold">{l.data.name ?? "Без имени"} <span className="font-normal text-muted">· {LEAD_KINDS[l.kind] ?? l.kind}</span></p>
                  <p className="text-[13px] text-muted tabular-nums">{dt(l.createdAt)}</p>
                </div>
                {contact && <a className={`${btn.link} text-sm`} href={href}>{contact}</a>}
                {l.data.message && <p className="mt-2 whitespace-pre-line text-sm">{l.data.message}</p>}
                <ActionForm action={setLeadStatus.bind(null, l.id)} inline submitClass={btn.ghost} className="mt-3 flex flex-wrap items-center gap-2">
                  <select name="status" defaultValue={l.status} className={`${input} w-auto`} aria-label="Статус заявки">
                    {Object.entries(LEAD_STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </ActionForm>
              </li>
            );
          })}
        </ul>
      )}
      <Pager page={page} hasNext={rows.length > per} href={(p) => `/admin/leads?${new URLSearchParams({ ...(status ? { status } : {}), page: String(p) })}`} />
    </>
  );
}
