import type { Metadata } from "next";
import TeamOrderForm from "@/account/TeamOrderForm";
import { getField as t } from "@/content/registry";
import { pageMeta } from "@/lib/seo";

export const generateMetadata = (): Metadata => pageMeta({ title: t("team.seo.title"), description: t("team.seo.description"), path: "/team-order" });

export default function TeamOrderPage() {
  const benefits = [
    [t("team.benefits.b1t"), t("team.benefits.b1d")],
    [t("team.benefits.b2t"), t("team.benefits.b2d")],
    [t("team.benefits.b3t"), t("team.benefits.b3d")],
  ];
  return (
    <main className="mx-auto max-w-[1100px] px-5 pb-16 pt-5 md:px-10 md:pt-8">
      <h1 className="font-display text-[26px] font-black uppercase leading-[1.05] min-[390px]:text-[28px] md:text-5xl">{t("team.page.title")}</h1>
      <p className="mt-3 max-w-2xl text-[15px] leading-snug text-muted md:text-lg">{t("team.page.lead")}</p>
      <div className="mt-6 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] lg:items-start lg:gap-6">
        <ol className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1">
          {benefits.map(([title, text], i) => (
            <li key={i} className="rounded-[var(--radius-lg)] bg-surface p-5">
              <span className="grid size-8 place-items-center rounded-full bg-accent font-display text-sm font-bold text-white">{i + 1}</span>
              <h2 className="mt-3 font-display text-sm font-bold uppercase">{title}</h2>
              <p className="mt-1 text-sm text-muted">{text}</p>
            </li>
          ))}
        </ol>
        <div className="mt-4 lg:mt-0"><TeamOrderForm /></div>
      </div>
    </main>
  );
}
