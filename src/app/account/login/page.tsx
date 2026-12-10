import type { Metadata } from "next";
import { redirect } from "next/navigation";
import LoginForm from "@/account/LoginForm";
import { getField as t } from "@/content/registry";
import { getCustomer } from "@/server/account/auth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: t("account.seo.title"), robots: { index: false, follow: false } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const safeNext = next && /^\/account(\/[\w\-/]*)?$/.test(next) ? next : "/account";
  if (await getCustomer()) redirect(safeNext);
  return (
    <main className="mx-auto max-w-[480px] px-5 pb-16 pt-5 md:pt-12">
      <div className="rounded-[var(--radius-lg)] bg-surface p-6 md:p-8">
        <h1 className="font-display text-[26px] font-black uppercase leading-[1.05] md:text-4xl">{t("account.login.title")}</h1>
        <p className="mb-6 mt-3 text-[15px] leading-snug text-muted">{t("account.login.lead")}</p>
        <LoginForm next={safeNext} />
      </div>
    </main>
  );
}
