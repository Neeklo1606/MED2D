import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Logo from "@/components/Logo";
import { getAdmin } from "@/server/admin/auth";
import { safeNext } from "@/server/admin/permissions";
import LoginForm from "./LoginForm";

export const metadata: Metadata = { title: "Вход" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  if (await getAdmin()) redirect(next);
  return (
    <main className="mx-auto flex min-h-svh max-w-[420px] flex-col justify-center px-4 py-10">
      <Logo className="mb-8 h-[13px] w-auto self-start" />
      <div className="rounded-[var(--radius-card)] border border-line bg-card p-5 md:p-6">
        <h1 className="font-display text-[22px] font-bold uppercase tracking-[-0.03em]">Вход в админку</h1>
        <p className="mt-1 text-sm text-muted">Пришлём одноразовый код на рабочую почту. Код действует 10 минут.</p>
        <LoginForm next={next} />
      </div>
    </main>
  );
}
