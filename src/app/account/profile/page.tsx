import type { Metadata } from "next";
import { redirect } from "next/navigation";
import AccountShell from "@/account/AccountShell";
import { Addresses, ProfileForm } from "@/account/ProfileForms";
import { getField as t } from "@/content/registry";
import { getCustomer } from "@/server/account/auth";
import { lastOrderContacts, listAddresses } from "@/server/account/data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: t("account.seo.title"), robots: { index: false, follow: false } };

export default async function ProfilePage() {
  const me = await getCustomer();
  if (!me) redirect("/account/login?next=/account/profile");
  const [addresses, last] = await Promise.all([listAddresses(me.id), me.name && me.phone ? null : lastOrderContacts(me.email)]);
  // пустой профиль подсказываем данными из последнего заказа
  const initial = { name: me.name ?? last?.customer.name ?? "", phone: me.phone ?? last?.customer.phone ?? "" };

  return (
    <AccountShell email={me.email} active="profile">
      <div className="grid gap-4 lg:grid-cols-2 lg:items-start lg:gap-6">
        <section className="rounded-[var(--radius-lg)] bg-surface p-5">
          <h2 className="font-display text-sm font-bold uppercase">{t("account.profile.title")}</h2>
          <p className="mb-4 mt-1 text-sm text-muted">{t("account.profile.lead")}</p>
          <ProfileForm initial={initial} />
        </section>
        <section className="rounded-[var(--radius-lg)] bg-surface p-5">
          <h2 className="mb-4 font-display text-sm font-bold uppercase">{t("account.addresses.title")}</h2>
          <Addresses items={addresses.map((a) => ({ id: a.id, label: a.label, city: a.city, address: a.address }))} />
        </section>
      </div>
    </AccountShell>
  );
}
