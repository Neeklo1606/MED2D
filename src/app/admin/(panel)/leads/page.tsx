import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { requireAdmin } from "@/server/admin/auth";
import { dt, LEAD_KINDS, LEAD_STATUSES } from "@/server/admin/labels";
import { db, schema } from "@/server/db";
import { leadLines } from "@/server/notify/templates";
import { setLeadStatus } from "../../_actions/orders";
import ActionForm from "../../_ui/ActionForm";
import { btn, Empty, input, PageHead, Pager } from "../../_ui/ui";

export const metadata: Metadata = { title: "Заявки" };

export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ status?: string; kind?: string; page?: string }> }) {
  await requireAdmin("leads");
  const sp = await searchParams;
  const status = sp.status && sp.status in LEAD_STATUSES ? sp.status : undefined;
  const kind = sp.kind && sp.kind in LEAD_KINDS ? sp.kind : undefined;
  const page = Math.max(1, Number(sp.page) || 1);
  const per = 30;
  const rows = await db.select().from(schema.lead).where(and(status ? eq(schema.lead.status, status) : undefined, kind ? eq(schema.lead.kind, kind) : undefined))
    .orderBy(desc(schema.lead.createdAt)).limit(per + 1).offset((page - 1) * per);

  const href = (st?: string, kd?: string) => { const q = new URLSearchParams({ ...(st ? { status: st } : {}), ...(kd ? { kind: kd } : {}) }).toString(); return `/admin/leads${q ? `?${q}` : ""}`; };
  const pill = (on: boolean) => `inline-flex min-h-10 items-center rounded-full px-3.5 text-[13px] font-medium ${on ? "border border-ink bg-ink text-white" : "border border-line bg-surface"}`;

  return (
    <>
      <PageHead title="Заявки" lead="Вопросы с сайта, запросы цены из карточек товаров и заказы на отделение." />
      <nav aria-label="Статусы" className="mb-2 flex flex-wrap gap-1.5">
        {([[undefined, "Все"], ...Object.entries(LEAD_STATUSES)] as [string | undefined, string][]).map(([k, v]) => <Link key={v} href={href(k, kind)} aria-current={status === k ? "true" : undefined} className={pill(status === k)}>{v}</Link>)}
      </nav>
      <nav aria-label="Вид заявки" className="mb-4 flex flex-wrap gap-1.5">
        {([[undefined, "Любые"], ["question", "Вопросы"], ["team", "Заказы на отделение"]] as [string | undefined, string][]).map(([k, v]) => <Link key={v} href={href(status, k)} aria-current={kind === k ? "true" : undefined} className={pill(kind === k)}>{v}</Link>)}
      </nav>
      {rows.length === 0 ? <Empty>Заявок нет.</Empty> : (
        <ul className="space-y-3">
          {rows.slice(0, per).map((l) => {
            const contact = l.data.contact ?? l.data.phone ?? l.data.email ?? "";
            const to = contact.includes("@") ? `mailto:${contact}` : `tel:${contact.replace(/[^\d+]/g, "")}`;
            return (
              <li key={l.id} className="rounded-[var(--radius-card)] border border-line bg-card p-4 pb-7">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-semibold">{l.data.name ?? "Без имени"} <span className="font-normal text-muted">· {LEAD_KINDS[l.kind] ?? l.kind}</span></p>
                  <p className="text-[13px] text-muted tabular-nums">{dt(l.createdAt)}</p>
                </div>
                {contact && <a className={`${btn.link} inline-flex min-h-9 items-center text-sm`} href={to}>{contact}</a>}
                {l.kind === "team" ? (
                  <dl className="mt-1 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[140px_minmax(0,1fr)]" data-lead-team>
                    {leadLines({ kind: l.kind, data: { ...l.data, name: "" } }).filter(([, v]) => v !== contact).map(([k, v]) => (
                      <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="whitespace-pre-line break-words">{v}</dd></div>
                    ))}
                  </dl>
                ) : l.data.message && <p className="mt-1 whitespace-pre-line break-words text-sm">{l.data.message}</p>}
                <ActionForm action={setLeadStatus.bind(null, l.id)} inline submitClass={btn.ghost} className="mt-3 flex flex-wrap items-center gap-2">
                  <div className="w-44"><select name="status" defaultValue={l.status} className={input} aria-label="Статус заявки">
                    {Object.entries(LEAD_STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select></div>
                </ActionForm>
              </li>
            );
          })}
        </ul>
      )}
      <Pager page={page} hasNext={rows.length > per} href={(p) => `/admin/leads?${new URLSearchParams({ ...(status ? { status } : {}), ...(kind ? { kind } : {}), page: String(p) })}`} />
    </>
  );
}
