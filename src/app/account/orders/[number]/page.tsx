import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import AccountShell from "@/account/AccountShell";
import RepeatOrderButton from "@/account/RepeatOrderButton";
import { fmtDate, StatusHistory, StatusPill, StatusSteps } from "@/account/StatusTimeline";
import { getField as t } from "@/content/registry";
import { DELIVERY_LABELS, rub } from "@/lib/checkout";
import { getCustomer } from "@/server/account/auth";
import { getOrder } from "@/server/account/data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: t("account.seo.title"), robots: { index: false, follow: false } };

export default async function AccountOrderPage({ params }: { params: Promise<{ number: string }> }) {
  const { number } = await params;
  const me = await getCustomer();
  if (!me) redirect(`/account/login?next=/account/orders/${encodeURIComponent(number)}`);
  const o = await getOrder(me.email, number);
  if (!o) notFound();

  return (
    <AccountShell email={me.email} active="orders">
      <Link href="/account" className="press inline-flex min-h-11 items-center gap-1 text-sm text-muted">
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M15 6l-6 6 6 6" /></svg>
        {t("account.orders.back")}
      </Link>
      <div className="mt-2 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-6">
        <div className="space-y-4">
          <section className="rounded-[var(--radius-lg)] bg-surface p-5" data-order-detail={o.number}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-black uppercase">{o.number}</h2>
                <p className="mt-0.5 text-xs text-muted">{fmtDate(o.createdAt, true)}</p>
              </div>
              <StatusPill status={o.status} />
            </div>
            <div className="mt-4"><StatusSteps status={o.status} /></div>
            {o.status === "awaiting_payment" && (
              <Link href={`/order/${o.token}`} data-pay-link className="press mt-4 inline-flex min-h-12 items-center rounded-full bg-accent px-6 font-semibold text-white">{t("order.pay.button")} · {rub(o.totalKop)}</Link>
            )}
          </section>

          <section className="rounded-[var(--radius-lg)] bg-surface p-5">
            <ul className="space-y-3 text-sm">
              {o.items.map((i) => (
                <li key={i.id} className="flex justify-between gap-3">
                  <span className="min-w-0">{i.titleSnapshot}<span className="block text-xs text-muted">{i.colorSnapshot}{i.sizeSnapshot ? `, ${i.sizeSnapshot}` : ""} · {i.qty} шт.</span></span>
                  <span className="shrink-0 tabular-nums">{rub(i.priceSnapshotKop * i.qty)}</span>
                </li>
              ))}
            </ul>
            <dl className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
              <div className="flex justify-between"><dt>Товары</dt><dd className="tabular-nums">{rub(o.itemsTotalKop)}</dd></div>
              <div className="flex justify-between"><dt>Доставка</dt><dd className="text-muted">{o.deliveryKop === null ? "сообщит менеджер" : o.deliveryKop === 0 ? "бесплатно" : rub(o.deliveryKop)}</dd></div>
              <div className="flex justify-between pt-1 font-semibold"><dt>Итого{o.deliveryKop === null ? " без доставки" : ""}</dt><dd className="tabular-nums">{rub(o.totalKop)}</dd></div>
            </dl>
            <p className="mt-3 text-xs text-muted" data-delivery={o.deliveryMethod}>{DELIVERY_LABELS[o.deliveryMethod as keyof typeof DELIVERY_LABELS] ?? o.deliveryMethod}: {o.city}{o.address ? `, ${o.address}` : ""}</p>
            {o.trackingNumber && <p className="mt-1 text-xs">Трек-номер: <strong>{o.trackingNumber}</strong></p>}
            <div className="mt-4"><RepeatOrderButton number={o.number} /></div>
          </section>
        </div>

        <section className="mt-4 rounded-[var(--radius-lg)] bg-surface p-5 lg:mt-0">
          <h2 className="mb-4 font-display text-sm font-bold uppercase">{t("account.orders.history")}</h2>
          <StatusHistory events={o.events} />
        </section>
      </div>
    </AccountShell>
  );
}
