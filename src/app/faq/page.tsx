import type { Metadata } from "next";
import Link from "next/link";
import JsonLd from "@/components/JsonLd";
import { FAQ } from "@/content/faq";
import { getField as t } from "@/content/registry";
import { breadcrumbLd, faqLd, pageMeta } from "@/lib/seo";
import { typo } from "@/lib/typo";
import { PageTitle, Section } from "@/site/ui";

export const generateMetadata = (): Metadata => pageMeta({ title: t("faq.seo.title"), description: t("faq.seo.description"), path: "/faq" });

const TOPICS: [string, string][] = [["sizes", "Размеры"], ["care", "Уход"], ["delivery", "Доставка"], ["payment", "Оплата"], ["returns", "Возврат"], ["teams", "Для клиник"], ["order", "Заказ"]];

export default function FaqPage() {
  return (
    <main>
      <JsonLd data={[faqLd(FAQ), breadcrumbLd([{ name: "Главная", path: "/" }, { name: t("faq.page.title"), path: "/faq" }])]} />
      <PageTitle title={t("faq.page.title")} lead={t("faq.page.lead")} />
      <Section>
        <div className="divide-y divide-line rounded-[var(--radius-lg)] bg-surface">
          {FAQ.map((f) => (
            <section key={f.q} className="px-5 py-4 md:px-6" data-topic={f.topic}>
              <p className="text-xs font-semibold uppercase tracking-wider text-accent">{TOPICS.find(([k]) => k === f.topic)?.[1]}</p>
              <h2 className="mt-1 text-base font-semibold md:text-lg">{typo(f.q)}</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted md:text-base">{typo(f.a)}</p>
            </section>
          ))}
        </div>
        <p className="mt-2 flex flex-wrap gap-x-5 text-sm">
          <Link href="/legal/delivery" className="inline-flex min-h-11 items-center underline underline-offset-2">Условия доставки и оплаты</Link>
          <Link href="/legal/returns" className="inline-flex min-h-11 items-center underline underline-offset-2">Возврат и обмен</Link>
          <Link href="/contacts" className="inline-flex min-h-11 items-center underline underline-offset-2">{t("contacts.form.title")}</Link>
        </p>
      </Section>
    </main>
  );
}
