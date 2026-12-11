import Link from "next/link";
import Logo from "@/components/Logo";
import { requireAdmin } from "@/server/admin/auth";
import { can } from "@/server/admin/permissions";
import AdminNav from "../_ui/AdminNav";

export const dynamic = "force-dynamic";

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  const items = [
    { href: "/admin/dashboard", label: "Сводка" },
    { href: "/admin/orders", label: "Заказы" },
    { href: "/admin/leads", label: "Заявки" },
    { href: "/admin/catalog", label: "Каталог" },
    { href: "/admin/content", label: "Тексты" },
    ...(can(admin.role, "settings") ? [{ href: "/admin/settings", label: "Настройки" }] : []),
    ...(can(admin.role, "audit") ? [{ href: "/admin/audit", label: "Журнал" }] : []),
  ];
  return (
    <div className="lg:grid lg:min-h-svh lg:grid-cols-[232px_minmax(0,1fr)]">
      <aside className="border-b border-line bg-surface lg:sticky lg:top-0 lg:h-svh lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between gap-3 px-4 pt-3 lg:block lg:px-5 lg:pt-6">
          <Link href="/admin/orders" aria-label="Админка MEDFORM" className="flex min-h-11 items-center gap-2">
            <Logo className="h-[11px] w-auto" />
            <span className="rounded-full bg-bg px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted">админка</span>
          </Link>
          <form action="/api/admin/auth/logout" method="post" className="lg:hidden">
            <button className="min-h-11 text-sm text-muted underline-offset-2 hover:underline">Выйти</button>
          </form>
        </div>
        <AdminNav items={items} />
        <div className="hidden px-5 text-[13px] text-muted lg:absolute lg:bottom-5 lg:block">
          <p className="truncate" title={admin.email}>{admin.email}</p>
          <p>{admin.role === "owner" ? "Владелец" : "Менеджер"}</p>
          <div className="mt-2 flex gap-4">
            <Link href="/" className="underline-offset-2 hover:underline" target="_blank">Сайт</Link>
            <form action="/api/admin/auth/logout" method="post"><button className="underline-offset-2 hover:underline">Выйти</button></form>
          </div>
        </div>
      </aside>
      <main className="min-w-0 px-4 py-5 md:px-8 md:py-8">{children}</main>
    </div>
  );
}
