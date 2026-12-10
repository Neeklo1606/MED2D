import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { rub } from "@/lib/checkout";
import { getOrderByToken } from "@/server/orders";
import { paymentProvider } from "@/server/providers/payment";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Тестовая оплата", robots: { index: false, follow: false } };

/** Страница тестовой оплаты (PAYMENTS_PROVIDER=test). Деньги не списываются. */
export default async function TestPayPage({ params }: { params: Promise<{ token: string }> }) {
  if (paymentProvider().name !== "test") notFound();
  const o = await getOrderByToken((await params).token);
  if (!o) notFound();
  return (
    <main className="mx-auto max-w-[520px] px-5 pb-16 pt-6">
      <div className="rounded-[var(--radius-lg)] bg-surface p-6">
        <p className="inline-flex rounded-full bg-bg px-3 py-1 text-xs font-semibold">Тестовый режим, деньги не списываются</p>
        <h1 className="mt-4 font-display text-2xl font-black uppercase">Оплата заказа</h1>
        <p className="mt-2 text-sm text-muted">Заказ {o.number}</p>
        <p className="mt-4 font-display text-3xl font-black tabular-nums" data-pay-amount>{rub(o.totalKop)}</p>
        <form action="/api/payments/test" method="post" className="mt-6 space-y-2">
          <input type="hidden" name="token" value={o.token} />
          <button type="submit" name="action" value="pay" className="press flex min-h-12 w-full items-center justify-center rounded-full bg-accent font-semibold text-white">Оплатить</button>
          <button type="submit" name="action" value="cancel" className="press flex min-h-12 w-full items-center justify-center rounded-full border border-line font-semibold">Отменить оплату</button>
        </form>
      </div>
    </main>
  );
}
