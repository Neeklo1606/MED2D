import type { Metadata } from "next";
import { asc } from "drizzle-orm";
import { requireAdmin } from "@/server/admin/auth";
import { dt, kopToRubInput } from "@/server/admin/labels";
import { INDEXING_ENABLED } from "@/lib/env";
import { mailConfigured, notifyTargets, telegramConfigured } from "@/server/notify/channels";
import { deliveryProvider } from "@/server/providers/delivery";
import { paymentProvider } from "@/server/providers/payment";
import { db, schema } from "@/server/db";
import { getSettings } from "@/server/settings";
import { addAdmin, removeAdmin, saveSettings, sendTestNotification } from "../../_actions/settings";
import ActionForm from "../../_ui/ActionForm";
import { btn, Card, Field, input, PageHead } from "../../_ui/ui";

export const metadata: Metadata = { title: "Настройки" };

export default async function SettingsPage() {
  const me = await requireAdmin("settings");
  const [st, admins] = await Promise.all([getSettings(), db.select().from(schema.adminUser).orderBy(asc(schema.adminUser.id))]);
  const c = st.contacts, so = st.socials, r = st["seller.requisites"], ds = st["delivery.self"], dc = st["delivery.city"];
  const targets = await notifyTargets();
  const PAY: Record<string, string> = { yookassa: "ЮKassa (карты и СБП)", test: "тестовая оплата (деньги не списываются)", mock: "заглушка", none: "после звонка менеджера" };
  const DELIV: Record<string, string> = { cdek: "СДЭК (расчёт и пункты выдачи)", mock: "тестовый расчёт", none: "вручную: самовывоз, курьер по городу, с менеджером" };
  const integrations: [string, string, boolean][] = [
    ["Оплата", PAY[paymentProvider().name] ?? paymentProvider().name, paymentProvider().name === "yookassa"],
    ["Доставка", DELIV[deliveryProvider().name] ?? deliveryProvider().name, deliveryProvider().name === "cdek"],
    ["Telegram", telegramConfigured(targets.chatId) ? "подключён" : "не подключён", telegramConfigured(targets.chatId)],
    ["Почта (SMTP)", mailConfigured() ? `подключена${targets.managerEmails.length ? `, менеджерам: ${targets.managerEmails.join(", ")}` : ""}` : "не подключена", mailConfigured()],
    ["Индексация поисковиками", INDEXING_ENABLED ? "открыта" : "закрыта (тестовый сайт)", INDEXING_ENABLED],
  ];

  return (
    <>
      <PageHead title="Настройки" lead="Контакты, соцсети, реквизиты продавца, доставка и получатели уведомлений." />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Подключения" className="xl:col-span-2">
          <dl className="grid gap-x-6 gap-y-2 text-sm md:grid-cols-2" data-testid="integrations">
            {integrations.map(([k, v, on]) => (
              <div key={k} className="flex flex-wrap gap-x-2">
                <dt className="text-muted">{k}:</dt>
                <dd className={on ? "font-medium text-[#1d6b3d]" : "font-medium"}>{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-[13px] text-muted">Ключи ЮKassa, СДЭК, Telegram и почты задаются на сервере (переменные окружения) и здесь не показываются.</p>
        </Card>

        <Card title="Контакты">
          <ActionForm action={saveSettings.bind(null, "contacts")} testId="settings-contacts">
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Телефоны, по одному в строке" className="md:col-span-2"><textarea name="phones" rows={2} defaultValue={c.phones.join("\n")} className={input} placeholder="+7 900 000-00-00" /></Field>
              <Field label="Email"><input name="email" type="email" defaultValue={c.email} className={input} /></Field>
              <Field label="Часы работы"><input name="hours" defaultValue={c.hours} className={input} placeholder="Пн-пт, 10:00-19:00 мск" /></Field>
              <Field label="Адрес" className="md:col-span-2"><input name="address" defaultValue={c.address} className={input} /></Field>
            </div>
          </ActionForm>
        </Card>

        <Card title="Соцсети и мессенджеры">
          <ActionForm action={saveSettings.bind(null, "socials")}>
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Telegram"><input name="telegram" defaultValue={so.telegram} className={input} placeholder="https://t.me/..." /></Field>
              <Field label="WhatsApp"><input name="whatsapp" defaultValue={so.whatsapp} className={input} placeholder="https://wa.me/..." /></Field>
              <Field label="ВКонтакте"><input name="vk" defaultValue={so.vk} className={input} placeholder="https://vk.com/..." /></Field>
              <Field label="MAX"><input name="max" defaultValue={so.max} className={input} /></Field>
              <Field label="Instagram" className="md:col-span-2"><input name="instagram" defaultValue={so.instagram} className={input} /></Field>
            </div>
          </ActionForm>
        </Card>

        <Card title="Реквизиты продавца" className="xl:col-span-2">
          <p className="mb-3 text-[13px] text-muted">Используются в подвале, оферте, политике и на странице «Реквизиты».</p>
          <ActionForm action={saveSettings.bind(null, "requisites")}>
            <div className="grid gap-3 md:grid-cols-3">
              <Field label="Наименование (ООО или ИП)" className="md:col-span-2"><input name="name" defaultValue={r.name} className={input} /></Field>
              <Field label="ИНН"><input name="inn" defaultValue={r.inn} inputMode="numeric" maxLength={30} className={input} /></Field>
              <Field label="ОГРН / ОГРНИП"><input name="ogrn" defaultValue={r.ogrn} inputMode="numeric" maxLength={30} className={input} /></Field>
              <Field label="КПП"><input name="kpp" defaultValue={r.kpp} inputMode="numeric" maxLength={30} className={input} /></Field>
              <Field label="Банк"><input name="bank" defaultValue={r.bank} className={input} /></Field>
              <Field label="Юридический адрес" className="md:col-span-3"><input name="legalAddress" defaultValue={r.legalAddress} className={input} /></Field>
              <Field label="БИК"><input name="bik" defaultValue={r.bik} inputMode="numeric" maxLength={30} className={input} /></Field>
              <Field label="Расчётный счёт"><input name="account" defaultValue={r.account} inputMode="numeric" maxLength={30} className={input} /></Field>
              <Field label="Корр. счёт"><input name="corrAccount" defaultValue={r.corrAccount} inputMode="numeric" maxLength={30} className={input} /></Field>
              <label className="flex min-h-11 items-center gap-2 text-sm md:col-span-3"><input type="checkbox" name="pending" defaultChecked={r.pending} className="size-5 accent-[var(--color-accent)]" /> Реквизиты ещё не подтверждены (на сайте пишем «будут добавлены»)</label>
            </div>
          </ActionForm>
        </Card>

        <Card title="Уведомления о заказах">
          <ActionForm action={saveSettings.bind(null, "notify")}>
            <div className="grid gap-3">
              <Field label="Email менеджеров, по одному в строке"><textarea name="emails" rows={2} defaultValue={st["notify.emails"].join("\n")} className={input} /></Field>
              <Field label="Telegram chat id" hint="Чат, куда бот присылает заявки"><input name="chatId" defaultValue={st["telegram.chatId"]} className={input} placeholder="-1001234567890" /></Field>
              <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name="sendContacts" defaultChecked={st["telegram.sendContacts"]} className="size-5 accent-[var(--color-accent)]" /> Присылать телефон и email покупателя в Telegram</label>
            </div>
          </ActionForm>
          <div className="mt-4 border-t border-line pt-4">
            <p className="text-[13px] text-muted">Проверка: сообщение в Telegram и письмо менеджерам через очередь уведомлений.</p>
            <ActionForm action={sendTestNotification} submit="Отправить проверку" testId="notify-test" />
          </div>
        </Card>

        <Card title="Самовывоз и курьер по городу">
          <ActionForm action={saveSettings.bind(null, "delivery")} testId="settings-delivery">
            <div className="grid gap-3 md:grid-cols-2">
              <label className="flex min-h-11 items-center gap-2 text-sm font-medium md:col-span-2"><input type="checkbox" name="selfEnabled" defaultChecked={ds.enabled} className="size-5 accent-[var(--color-accent)]" /> Самовывоз</label>
              <Field label="Адрес самовывоза" hint="Пусто: адрес из контактов" className="md:col-span-2"><input name="selfAddress" defaultValue={ds.address} className={input} /></Field>
              <Field label="Цена, ₽" hint="0: бесплатно"><input name="selfPrice" inputMode="decimal" defaultValue={kopToRubInput(ds.priceKop)} className={input} /></Field>
              <Field label="Пояснение"><input name="selfNote" defaultValue={ds.note} maxLength={200} className={input} /></Field>
              <label className="mt-2 flex min-h-11 items-center gap-2 text-sm font-medium md:col-span-2"><input type="checkbox" name="cityEnabled" defaultChecked={dc.enabled} className="size-5 accent-[var(--color-accent)]" /> Курьер по городу</label>
              <Field label="Город" hint="Курьер показывается покупателям из этого города"><input name="cityCity" defaultValue={dc.city} className={input} /></Field>
              <Field label="Цена, ₽"><input name="cityPrice" inputMode="decimal" defaultValue={kopToRubInput(dc.priceKop)} className={input} /></Field>
              <Field label="Пояснение" className="md:col-span-2"><input name="cityNote" defaultValue={dc.note} maxLength={200} className={input} /></Field>
            </div>
          </ActionForm>
        </Card>

        <Card title="Админы">
          <ul className="mb-4 divide-y divide-line text-sm">
            {admins.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <span className="block break-all font-medium">{a.email}{a.id === me.id ? " (вы)" : ""}</span>
                  <span className="text-[13px] text-muted">{a.role === "owner" ? "Владелец" : "Менеджер"}{a.name ? ` · ${a.name}` : ""} · с {dt(a.createdAt)}</span>
                </span>
                {a.id !== me.id && <ActionForm action={removeAdmin.bind(null, a.id)} inline submit="Удалить" confirm={`Удалить доступ ${a.email}?`} submitClass={`${btn.danger} min-h-9 px-3 text-sm`} />}
              </li>
            ))}
          </ul>
          <ActionForm action={addAdmin} submit="Добавить">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_140px]">
              <Field label="Email"><input name="email" type="email" required className={input} /></Field>
              <Field label="Роль">
                <select name="role" className={input} defaultValue="manager"><option value="manager">Менеджер</option><option value="owner">Владелец</option></select>
              </Field>
              <Field label="Имя (необязательно)" className="sm:col-span-2"><input name="name" maxLength={80} className={input} /></Field>
            </div>
            <p className="mt-2 text-[13px] text-muted">Менеджер видит заказы, заявки, каталог и тексты. Владелец ещё настройки, админов и журнал.</p>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
