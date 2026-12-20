import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, desc, eq, sql } from "drizzle-orm";
import { requireAdmin } from "@/server/admin/auth";
import { DELIVERY_LABELS, dt, kopToRubInput, MANAGER_STATUSES, rub, STATUS_LABELS } from "@/server/admin/labels";
import { db, schema } from "@/server/db";
import { saveOrderDelivery, saveOrderNote, setOrderStatus } from "../../../_actions/orders";
import ActionForm from "../../../_ui/ActionForm";
import { btn, Card, Field, input, PageHead, StatusBadge } from "../../../_ui/ui";

export const metadata: Metadata = { title: "Заказ" };

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin("orders");
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const [o] = await db.select().from(schema.order).where(eq(schema.order.id, id));
  if (!o) notFound();
  const [items, events, outbox] = await Promise.all([
    db.select().from(schema.orderItem).where(eq(schema.orderItem.orderId, id)).orderBy(asc(schema.orderItem.id)),
    db.select().from(schema.orderEvent).where(eq(schema.orderEvent.orderId, id)).orderBy(desc(schema.orderEvent.at), desc(schema.orderEvent.id)),
    // уведомления по заказу из очереди: видно, ушло ли письмо и сообщение в Telegram
    db.select().from(schema.notificationOutbox)
      .where(sql`(${schema.notificationOutbox.payload}->'order'->>'orderId') = ${String(id)}`)
      .orderBy(desc(schema.notificationOutbox.id)).limit(30),
  ]);
  const KIND: Record<string, string> = { "order.created": "новый заказ", "order.status": "статус" };
  const PAY_STATUS: Record<string, string> = { pending: "ожидает оплаты", succeeded: "оплачен", canceled: "отменён или не прошёл", refunded: "возврат", amount_mismatch: "сумма не совпала, проверьте в ЮKassa" };
  const statuses = MANAGER_STATUSES.includes(o.status) ? MANAGER_STATUSES : [o.status, ...MANAGER_STATUSES];
  const tel = o.customer.phone.replace(/[^\d+]/g, "");

  return (
    <>
      <Link href="/admin/orders" className="mb-3 inline-flex min-h-11 items-center text-sm text-muted hover:text-ink">Все заказы</Link>
      <PageHead title={`Заказ ${o.number}`} lead={<>от {dt(o.createdAt)} · <StatusBadge status={o.status} /></>}
        action={<a className={btn.ghost} href={`/order/${o.token}`} target="_blank" rel="noreferrer">Страница покупателя</a>} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          <Card title="Состав заказа">
            <ul className="divide-y divide-line">
              {items.map((it) => (
                <li key={it.id} className="flex items-start justify-between gap-4 py-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="font-medium">{it.titleSnapshot}</span>
                    <span className="block text-muted">{it.colorSnapshot}{it.sizeSnapshot ? `, размер ${it.sizeSnapshot}` : ""} · {it.qty} шт. × {rub(it.priceSnapshotKop)}</span>
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">{rub(it.priceSnapshotKop * it.qty)}</span>
                </li>
              ))}
            </ul>
            <dl className="mt-2 space-y-1 border-t border-line pt-3 text-sm">
              <div className="flex justify-between"><dt className="text-muted">Товары</dt><dd className="tabular-nums">{rub(o.itemsTotalKop)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Доставка</dt><dd className="tabular-nums">{o.deliveryKop === null ? "ещё не посчитана" : o.deliveryKop === 0 ? "бесплатно" : rub(o.deliveryKop)}</dd></div>
              <div className="flex justify-between text-base font-semibold"><dt>Итого{o.deliveryKop === null ? " без доставки" : ""}</dt><dd className="tabular-nums">{rub(o.totalKop)}</dd></div>
            </dl>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Card title="Покупатель">
              <dl className="space-y-1.5 text-sm">
                <div><dt className="text-muted">Имя</dt><dd className="font-medium">{o.customer.name}</dd></div>
                <div><dt className="text-muted">Телефон</dt><dd><a className={btn.link} href={`tel:${tel}`}>{o.customer.phone}</a></dd></div>
                <div><dt className="text-muted">Email</dt><dd><a className={`${btn.link} break-all`} href={`mailto:${o.customer.email}`}>{o.customer.email}</a></dd></div>
                {o.consentMarketingAt && <div className="text-muted">Согласен на рассылку</div>}
              </dl>
            </Card>
            <Card title="Доставка">
              <dl className="space-y-1.5 text-sm">
                <div><dt className="text-muted">Способ</dt><dd>{DELIVERY_LABELS[o.deliveryMethod] ?? o.deliveryMethod}</dd></div>
                <div><dt className="text-muted">Город</dt><dd>{o.city}</dd></div>
                <div><dt className="text-muted">Адрес</dt><dd className="whitespace-pre-line">{o.address}</dd></div>
                {o.trackingNumber && <div><dt className="text-muted">Трек-номер</dt><dd>{o.trackingNumber}</dd></div>}
              </dl>
            </Card>
          </div>
                      <Card title="Дополнительно">
              <dl className="space-y-1.5 text-sm">
                {o.comment && <div><dt className="text-muted">Комментарий покупателя</dt><dd className="whitespace-pre-line">{o.comment}</dd></div>}
                {o.look && <div><dt className="text-muted">Образ из примерочной</dt><dd><a className={`${btn.link} break-all`} href={`/catalog?${o.look}`} target="_blank" rel="noreferrer">открыть образ</a></dd></div>}
                {Object.keys(o.utm).length > 0 && <div><dt className="text-muted">UTM</dt><dd className="break-all">{Object.entries(o.utm).map(([k, v]) => `${k}=${v}`).join(", ")}</dd></div>}
                <div><dt className="text-muted">Оферта</dt><dd>{o.offerVersion}, согласие на ПДн {dt(o.consentPdAt)}</dd></div>
              </dl>
            </Card>
        </div>

        <div className="space-y-4">
          <Card title="Статус">
            <ActionForm key={`${o.status}:${events.length}`} action={setOrderStatus.bind(null, o.id)} submit="Сменить статус" testId="status-form">
              <div className="space-y-3">
                <Field label="Новый статус">
                  <select name="status" defaultValue={o.status} className={input}>
                    {statuses.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
                  </select>
                </Field>
                <Field label="Комментарий к смене (для сотрудников, покупатель не видит)">
                  <textarea name="comment" rows={2} maxLength={1000} className={input} placeholder="Например: подтвердили по телефону" />
                </Field>
              </div>
            </ActionForm>
          </Card>
          <Card title="Доставка и трек-номер">
            <ActionForm action={saveOrderDelivery.bind(null, o.id)} testId="delivery-form">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
                <Field label="Стоимость доставки, ₽" hint={o.paymentId ? "Заказ с онлайн-оплатой: сумма зафиксирована платежом" : "Пусто: ещё не посчитана. 0: бесплатно. Итог пересчитается сам"}>
                  <input name="delivery" inputMode="decimal" defaultValue={kopToRubInput(o.deliveryKop)} disabled={!!o.paymentId} className={`${input} disabled:opacity-60`} />
                </Field>
                <Field label="Трек-номер" hint="Покупатель увидит его на странице заказа. Впишите до статуса «Отправлен»: попадёт в письмо">
                  <input name="tracking" maxLength={40} defaultValue={o.trackingNumber ?? ""} className={input} />
                </Field>
              </div>
            </ActionForm>
          </Card>
          <Card title="Заметка менеджера">
            <p className="mb-2 text-[13px] text-muted">Видна только в админке.</p>
            <ActionForm action={saveOrderNote.bind(null, o.id)}>
              <textarea name="note" rows={3} maxLength={2000} defaultValue={o.managerNote ?? ""} className={input} aria-label="Заметка менеджера" />
            </ActionForm>
          </Card>
          {o.paymentId && (
            <Card title="Оплата">
              <dl className="space-y-1.5 text-sm" data-testid="payment">
                <div><dt className="text-muted">Статус платежа</dt><dd className="font-medium">{PAY_STATUS[o.paymentStatus ?? ""] ?? o.paymentStatus ?? "нет"}</dd></div>
                <div><dt className="text-muted">ID платежа</dt><dd className="break-all text-[13px]">{o.paymentId}</dd></div>
              </dl>
            </Card>
          )}
          <Card title="Уведомления">
            {outbox.length === 0 ? <p className="text-sm text-muted">Нет</p> : (
              <ul className="space-y-2 text-sm" data-testid="outbox">
                {outbox.map((n) => {
                  const p = n.payload as { kind?: string; to?: string; order?: { status?: string } };
                  const who = n.channel === "telegram" ? "Telegram" : p.to === "manager" ? "письмо менеджеру" : "письмо покупателю";
                  const state = n.status === "sent" ? "отправлено" : n.status === "pending" ? `в очереди${n.attempts ? `, попыток ${n.attempts}` : ""}` : (n.lastError ?? "").startsWith("skipped") ? "канал не подключён" : "ошибка";
                  return (
                    <li key={n.id} data-outbox={`${n.channel}:${p.to ?? "chat"}:${p.order?.status ?? p.kind}`} data-outbox-status={n.status}>
                      <span className="font-medium">{who}</span> <span className="text-muted">· {KIND[p.kind ?? ""] ?? p.kind}{p.order?.status ? ` «${STATUS_LABELS[p.order.status as keyof typeof STATUS_LABELS] ?? p.order.status}»` : ""} · {state}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
          <Card title="История">
            <ol className="space-y-3 text-sm" data-testid="history">
              {events.map((e) => (
                <li key={e.id} className="border-l-2 border-line pl-3">
                  <p><span className="font-medium">{STATUS_LABELS[e.status]}</span> <span className="text-muted">· {dt(e.at)}</span></p>
                  <p className="text-[13px] text-muted">{e.actor === "customer" ? "покупатель" : e.actor}</p>
                  {e.comment && <p className="mt-0.5 whitespace-pre-line">{e.comment}</p>}
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </>
  );
}
