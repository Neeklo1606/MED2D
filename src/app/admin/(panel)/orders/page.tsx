import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/server/admin/auth";
import { ALL_STATUSES, dt, rub, STATUS_LABELS } from "@/server/admin/labels";
import { listOrders, statusCounts, type OrderFilters } from "@/server/admin/queries";
import { btn, Empty, input, Notice, PageHead, Pager, StatusBadge } from "../../_ui/ui";

export const metadata: Metadata = { title: "Заказы" };

type SP = OrderFilters & { page?: string; denied?: string };

export default async function OrdersPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdmin("orders");
  const sp = await searchParams;
  const f: OrderFilters = { status: sp.status, from: sp.from, to: sp.to, q: sp.q };
  const page = Math.max(1, Number(sp.page) || 1);
  const [{ rows, hasNext }, counts] = await Promise.all([listOrders(f, page), statusCounts()]);
  const qs = (extra: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...f, ...extra })) if (v !== undefined && v !== "") p.set(k, String(v));
    return p.toString();
  };
  const filtered = Boolean(f.status || f.from || f.to || f.q);

  return (
    <>
      <PageHead title="Заказы" lead="Новые сверху. Поиск по номеру, имени, телефону или email."
        action={<a className={btn.ghost} href={`/api/admin/export/orders?${qs({})}`}>Скачать CSV</a>} />
      {sp.denied && <div className="mb-4"><Notice tone="error">Этот раздел доступен только владельцу.</Notice></div>}

      <nav aria-label="Статусы" className="no-scrollbar -mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
        <Link href="/admin/orders" className={`shrink-0 rounded-full px-3.5 py-2 text-[13px] font-medium ${!f.status ? "bg-ink text-white" : "border border-line bg-surface"}`}>Все</Link>
        {ALL_STATUSES.filter((s) => counts[s] || ["new", "confirmed", "paid", "shipped", "completed", "cancelled"].includes(s)).map((s) => (
          <Link key={s} href={`/admin/orders?${qs({ status: s, page: undefined })}`}
            className={`shrink-0 rounded-full px-3.5 py-2 text-[13px] font-medium ${f.status === s ? "bg-ink text-white" : "border border-line bg-surface"}`}>
            {STATUS_LABELS[s]} <span className="tabular-nums opacity-60">{counts[s] ?? 0}</span>
          </Link>
        ))}
      </nav>

      <form method="get" className="mb-5 grid grid-cols-2 gap-2 rounded-[var(--radius-card)] border border-line bg-card p-3 md:grid-cols-[minmax(0,1fr)_160px_160px_auto]">
        {f.status && <input type="hidden" name="status" value={f.status} />}
        <input className={`${input} col-span-2 md:col-span-1`} type="search" name="q" defaultValue={f.q} placeholder="MF-00012, Анна, 999 123" aria-label="Поиск" />
        <input className={input} type="date" name="from" defaultValue={f.from} aria-label="С даты" />
        <input className={input} type="date" name="to" defaultValue={f.to} aria-label="По дату" />
        <div className="col-span-2 flex gap-2 md:col-span-1">
          <button className={`${btn.dark} flex-1`}>Найти</button>
          {filtered && <Link className={btn.ghost} href="/admin/orders">Сброс</Link>}
        </div>
      </form>

      {rows.length === 0 ? (
        <Empty>{filtered ? "Ничего не найдено. Измените фильтры." : "Заказов пока нет."}</Empty>
      ) : (
        <ul className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-card" data-testid="orders">
          {rows.map((o) => (
            <li key={o.id} className="border-b border-line last:border-b-0">
              <Link href={`/admin/orders/${o.id}`} data-order={o.number}
                className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 px-4 py-3 hover:bg-bg md:grid-cols-[110px_150px_minmax(0,1fr)_110px_130px] md:items-center">
                <span className="font-semibold tabular-nums">{o.number}</span>
                <span className="justify-self-end md:order-last md:justify-self-start"><StatusBadge status={o.status} /></span>
                <span className="text-[13px] text-muted tabular-nums md:order-none">{dt(o.createdAt)}</span>
                <span className="col-span-2 min-w-0 truncate text-sm md:col-span-1">{o.customer.name} · <span className="tabular-nums">{o.customer.phone}</span> <span className="text-muted">· {o.city}</span></span>
                <span className="text-sm font-semibold tabular-nums md:text-right">{rub(o.totalKop)} <span className="font-normal text-muted">· {o.items} шт.</span></span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Pager page={page} hasNext={hasNext} href={(p) => `/admin/orders?${qs({ page: p })}`} />
    </>
  );
}
