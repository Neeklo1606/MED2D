import Link from "next/link";
import { getField as t } from "@/content/registry";
import { LogoutButton } from "./ProfileForms";

export default function AccountShell({ email, active, children }: { email: string; active: "orders" | "profile"; children: React.ReactNode }) {
  const tabs = [
    { id: "orders", href: "/account", label: t("account.nav.orders") },
    { id: "profile", href: "/account/profile", label: t("account.nav.profile") },
  ] as const;
  return (
    <main className="mx-auto max-w-[1100px] px-5 pb-16 pt-5 md:px-10 md:pt-8">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="min-w-0">
          <h1 className="font-display text-[26px] font-black uppercase leading-[1.05] min-[390px]:text-[28px] md:text-5xl">{t("account.page.title")}</h1>
          <p className="mt-2 truncate text-sm text-muted" data-account-email>{email}</p>
        </div>
        <LogoutButton className="min-h-11 text-sm text-muted underline underline-offset-4" />
      </div>
      <nav aria-label="Разделы кабинета" className="no-scrollbar -mx-5 mt-5 overflow-x-auto px-5 md:mx-0 md:px-0">
        <ul className="flex gap-2">
          {tabs.map((tab) => (
            <li key={tab.id}>
              <Link href={tab.href} aria-current={active === tab.id ? "page" : undefined}
                className={`press inline-flex min-h-11 items-center whitespace-nowrap rounded-full px-5 text-sm font-semibold ${active === tab.id ? "bg-ink text-white" : "bg-surface text-ink"}`}>
                {tab.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="mt-5">{children}</div>
    </main>
  );
}
