import type { Metadata } from "next";
import { asc } from "drizzle-orm";
import { requireAdmin } from "@/server/admin/auth";
import { dt } from "@/server/admin/labels";
import { db, schema } from "@/server/db";
import { getSettings } from "@/server/settings";
import { addAdmin, removeAdmin, saveSettings } from "../../_actions/settings";
import ActionForm from "../../_ui/ActionForm";
import { btn, Card, Field, input, PageHead } from "../../_ui/ui";

export const metadata: Metadata = { title: "Настройки" };

export default async function SettingsPage() {
  const me = await requireAdmin("settings");
  const [st, admins] = await Promise.all([getSettings(), db.select().from(schema.adminUser).orderBy(asc(schema.adminUser.id))]);
  const c = st.contacts, so = st.socials, r = st["seller.requisites"];

  return (
    <>
      <PageHead title="Настройки" lead="Контакты, соцсети, реквизиты продавца и получатели уведомлений." />
      <div className="grid gap-4 xl:grid-cols-2">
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
              <Field label="ИНН"><input name="inn" defaultValue={r.inn} inputMode="numeric" maxLength={12} className={input} /></Field>
              <Field label="ОГРН / ОГРНИП"><input name="ogrn" defaultValue={r.ogrn} inputMode="numeric" maxLength={15} className={input} /></Field>
              <Field label="КПП"><input name="kpp" defaultValue={r.kpp} inputMode="numeric" maxLength={9} className={input} /></Field>
              <Field label="Банк"><input name="bank" defaultValue={r.bank} className={input} /></Field>
              <Field label="Юридический адрес" className="md:col-span-3"><input name="legalAddress" defaultValue={r.legalAddress} className={input} /></Field>
              <Field label="БИК"><input name="bik" defaultValue={r.bik} inputMode="numeric" maxLength={9} className={input} /></Field>
              <Field label="Расчётный счёт"><input name="account" defaultValue={r.account} inputMode="numeric" maxLength={20} className={input} /></Field>
              <Field label="Корр. счёт"><input name="corrAccount" defaultValue={r.corrAccount} inputMode="numeric" maxLength={20} className={input} /></Field>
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
