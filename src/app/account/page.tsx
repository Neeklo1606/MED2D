import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import AccountShell from "@/account/AccountShell";
import RepeatOrderButton from "@/account/RepeatOrderButton";
import { fmtDate, StatusPill, StatusSteps } from "@/account/StatusTimeline";
import { getField as t } from "@/content/registry";
import { rub } from "@/lib/checkout";
import { getCustomer } from "@/server/account/auth";
import { listOrders } from "@/server/account/data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: t("account.seo.title"), robots: { index: false, follow: false } };

export default async function AccountPage() {
  const me = await getCustomer();
  if (!me) redirect("/account/login");
  const orders = await listOrders(me.email);

  return (
    <AccountShell email={me.email} active="orders">
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-6">
        {orders.length === 0 ? (
          <div className="rounded-[var(--radius-lg)] bg-surface p-8 text-center">
            <p className="mx-auto max-w-md text-[15px]">{t("account.orders.empty")}</p>
            <Link href="/catalog" className="press mt-5 inline-flex min-h-12 items-center rounded-full bg-ink px-6 font-semibold text-white">{t("account.orders.emptyCta")}</Link>
          </div>
        ) : (
          <ul className="space-y-3" aria-label={t("account.nav.orders")}>
            {orders.map((o) => {
              const count = o.items.reduce((n, i) => n + i.qty, 0);
              return (
                <li key={o.id} data-order={o.number} className="rounded-[var(--radius-lg)] bg-surface p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="font-display text-base font-bold uppercase">{o.number}</h2>
                      <p className="mt-0.5 text-xs text-muted">{fmtDate(o.createdAt)} · {count} шт. · <span className="tabular-nums">{rub(o.totalKop)}</span></p>
                    </div>
                    <StatusPill status={o.status} />
                  </div>
                  <p className="mt-3 line-clamp-2 text-sm">{o.items.map((i) => `${i.titleSnapshot} (${i.colorSnapshot}${i.sizeSnapshot ? `, ${i.sizeSnapshot}` : ""})`).join(", ")}</p>
                  <div className="mt-4"><StatusSteps status={o.status} /></div>
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <Link href={`/account/orders/${o.number}`} className="press inline-flex min-h-11 items-center rounded-full border border-ink px-5 text-sm font-semibold">{t("account.orders.details")}</Link>
                    <RepeatOrderButton number={o.number} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <aside className="mt-4 rounded-[var(--radius-lg)] bg-accent p-5 text-white lg:mt-0">
          <h2 className="font-display text-base font-bold uppercase">{t("account.team.title")}</h2>
          <p className="mt-2 text-sm opacity-90">{t("account.team.text")}</p>
          <Link href="/team-order" className="press mt-4 inline-flex min-h-11 items-center rounded-full bg-white px-5 text-sm font-semibold text-ink">{t("team.page.title")}</Link>
        </aside>
      </div>
    </AccountShell>
  );
}
