import type { Metadata } from "next";
import Link from "next/link";
import { getField as t } from "@/content/registry";
import { DELIVERY_LABELS, rub } from "@/lib/checkout";
import { statusLabel } from "@/lib/order-status";
import { getOrderByToken } from "@/server/orders";
import { syncPayment } from "@/server/payments/store";

export const dynamic = "force-dynamic";
export const generateMetadata = (): Metadata => ({ title: t("order.seo.title"), robots: { index: false, follow: false } });

/** Заголовок и вид шапки заявки по статусу: отменённая не должна поздравлять зелёной галочкой. */
const HEAD: Record<string, { title: string; tone: "ok" | "wait" | "stop" }> = {
  new: { title: "order.page.title", tone: "ok" },
  in_progress: { title: "order.page.titleWork", tone: "ok" },
  contacted: { title: "order.page.titleWork", tone: "ok" },
  confirmed: { title: "order.page.titleConfirmed", tone: "ok" },
  awaiting_payment: { title: "order.pay.title", tone: "wait" },
  paid: { title: "order.paid.title", tone: "ok" },
  shipped: { title: "order.page.titleShipped", tone: "ok" },
  completed: { title: "order.page.titleCompleted", tone: "ok" },
  cancelled: { title: "order.page.titleCancelled", tone: "stop" },
  refunded: { title: "order.page.titleRefunded", tone: "stop" },
};
const ICON = { ok: "M5 12.5l4.5 4.5L19 7.5", wait: "M12 7v5l3 2", stop: "M7 7l10 10M17 7L7 17" };
/** Шаги «Что дальше» имеют смысл, только пока менеджер ещё не подтвердил заявку. */
const BEFORE_CONFIRM = ["new", "in_progress", "contacted", "awaiting_payment"];

export default async function OrderPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ payment?: string }> }) {
  const { token } = await params;
  const { payment } = await searchParams;
  let o = await getOrderByToken(token);
  // вернулись со страницы оплаты раньше уведомления: сверяем статус с провайдером
  if (o && payment === "return" && o.status === "awaiting_payment" && (await syncPayment(o))) o = await getOrderByToken(token);
  if (!o) {
    return <main className="mx-auto max-w-xl px-4 py-16 text-center"><p>{t("order.page.notFound")}</p><Link href="/" className="press mt-6 inline-flex min-h-12 items-center rounded-full bg-ink px-6 text-white">На главную</Link></main>;
  }
  const paid = o.status === "paid";
  const head = HEAD[o.status] ?? HEAD.new;
  const awaiting = o.status === "awaiting_payment";
  const date = new Intl.DateTimeFormat("ru-RU", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Moscow" }).format(o.createdAt);
  return (
    <main className="mx-auto max-w-[720px] px-4 pb-16 pt-2 md:px-10">
      <div className={`rounded-[var(--radius-lg)] p-6 text-white ${head.tone === "ok" ? "bg-accent" : "bg-ink"}`} data-order-status={o.status}>
        <div className="flex size-12 items-center justify-center rounded-full bg-white/20" aria-hidden>
          <svg viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth="2.5"><path d={ICON[head.tone]} /></svg>
        </div>
        <h1 className="mt-4 font-display text-2xl font-black uppercase">{t(head.title)}</h1>
        <p className="mt-1 text-sm opacity-90">{t("order.page.number")}: <strong className="font-display text-base">{o.number}</strong></p>
        <p className="text-sm opacity-90">{date}</p>
        <p className="mt-3 inline-flex rounded-full bg-white/20 px-3 py-1 text-xs font-semibold">{statusLabel(o.status)}</p>
      </div>

      {payment === "error" && !paid && <p role="alert" className="mt-4 rounded-[var(--radius-md)] border border-red-600 bg-red-50 p-4 text-sm text-red-800">{t("order.pay.error")}</p>}
      {paid && <p className="mt-4 rounded-[var(--radius-md)] bg-surface p-4 text-sm font-semibold">{t("order.pay.paid")}</p>}
      {awaiting && (
        <form action="/api/payments/retry" method="post" className="mt-4 rounded-[var(--radius-lg)] bg-surface p-5">
          <input type="hidden" name="token" value={o.token} />
          <p className="text-sm text-muted">{o.paymentStatus === "canceled" ? "Оплата не прошла или была отменена. Можно попробовать ещё раз." : "Если окно оплаты закрылось, оплатите заказ по кнопке."}</p>
          <button type="submit" className="press mt-3 inline-flex min-h-12 items-center rounded-full bg-accent px-6 font-semibold text-white">{t("order.pay.button")} · {rub(o.totalKop)}</button>
        </form>
      )}

      {head.tone === "stop" && <p className="mt-4 rounded-[var(--radius-md)] bg-surface p-4 text-sm">{t("order.page.cancelledNote")}</p>}
      {o.trackingNumber && head.tone !== "stop" && (
        <p className="mt-4 rounded-[var(--radius-md)] bg-surface p-4 text-sm" data-tracking>{t("order.page.tracking")}: <strong className="select-all">{o.trackingNumber}</strong></p>
      )}

      {BEFORE_CONFIRM.includes(o.status) && <section className="mt-4 rounded-[var(--radius-lg)] bg-surface p-5">
          <h2 className="font-display text-sm font-bold uppercase">{t("order.next.title")}</h2>
          <ol className="mt-3 space-y-2 text-sm">
            {[t("order.next.step1"), t("order.next.step2"), t("order.next.step3")].map((s, i) => (
              <li key={i} className="flex gap-3"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-ink text-xs font-semibold text-white">{i + 1}</span><span>{s}</span></li>
            ))}
          </ol>
        </section>}

      <section className="mt-4 rounded-[var(--radius-lg)] bg-surface p-5">
        <ul className="space-y-2 text-sm">
          {o.items.map((i) => (
            <li key={i.id} className="flex justify-between gap-3">
              <span>{i.titleSnapshot}<span className="block text-xs text-muted">{i.colorSnapshot}{i.sizeSnapshot ? `, ${i.sizeSnapshot}` : ""} · {i.qty} шт.</span></span>
              <span className="tabular-nums">{rub(i.priceSnapshotKop * i.qty)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
          <div className="flex justify-between"><dt>Товары</dt><dd className="tabular-nums">{rub(o.itemsTotalKop)}</dd></div>
          <div className="flex justify-between"><dt>Доставка</dt><dd className="text-muted">{o.deliveryKop === null ? "сообщит менеджер" : o.deliveryKop === 0 ? "бесплатно" : rub(o.deliveryKop)}</dd></div>
          <div className="flex justify-between pt-1 font-semibold"><dt>Итого{o.deliveryKop === null ? " без доставки" : ""}</dt><dd className="tabular-nums">{rub(o.totalKop)}</dd></div>
        </dl>
        <p className="mt-3 text-xs text-muted">{DELIVERY_LABELS[o.deliveryMethod as keyof typeof DELIVERY_LABELS] ?? o.deliveryMethod}: {o.city}, {o.address}</p>
      </section>

      <p className="mt-4 text-sm text-muted">{t("order.page.saveLink")}</p>
      <Link href="/catalog" className="press mt-4 inline-flex min-h-12 items-center rounded-full bg-ink px-6 font-semibold text-white">{t("order.page.continue")}</Link>
    </main>
  );
}
