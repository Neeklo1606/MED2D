import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import { getField as t } from "@/content/registry";
import { PageTitle, Section } from "@/site/ui";
import QuestionForm from "@/site/QuestionForm";
import { isTbd, SELLER } from "@/content/seller";
import { getSeller } from "@/server/seller";

export const generateMetadata = (): Metadata => pageMeta({ title: t("contacts.seo.title"), description: t("contacts.seo.description"), path: "/contacts" });

export default async function Contacts() {
  const s = await getSeller();
  // часы из настроек админки, иначе из текстов сайта
  const hours = s.hours !== SELLER.hours ? s.hours : t("contacts.info.hours");
  const rows: [string, React.ReactNode][] = [
    ...(!isTbd(s.phone) ? [["Телефон", <a key="p" href={`tel:${s.phone.replace(/[^\d+]/g, "")}`} className="text-base underline-offset-2 hover:underline">{s.phone}</a>] as [string, React.ReactNode]] : []),
    ...(!isTbd(s.email) ? [["Email", <a key="e" href={`mailto:${s.email}`} className="text-base underline-offset-2 hover:underline">{s.email}</a>] as [string, React.ReactNode]] : []),
    ...(!isTbd(s.postalAddress) ? [["Адрес", s.postalAddress] as [string, React.ReactNode]] : []),
  ];
  return (
    <main>
      <PageTitle title={t("contacts.page.title")} lead={t("contacts.page.lead")} />
      <Section>
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <div className="rounded-[var(--radius-lg)] bg-ink p-6 text-white lg:self-start">
            <p className="font-display text-2xl font-black">MEDFORM</p>
            <dl className="mt-5 space-y-3 text-sm">
              <div><dt className="text-white/60">Часы работы</dt><dd className="mt-0.5 text-base">{hours}</dd></div>
              {rows.map(([k, v]) => <div key={k}><dt className="text-white/60">{k}</dt><dd className="mt-0.5 break-words">{v}</dd></div>)}
              {rows.length < 3 && <div><dt className="text-white/60">{rows.length ? "Остальные контакты" : "Телефон, email, адрес"}</dt><dd className="mt-0.5 text-white/80">{t("contacts.info.pending")}</dd></div>}
            </dl>
          </div>
          <div className="rounded-[var(--radius-lg)] bg-surface p-5 md:p-6">
            <h2 className="font-display text-lg font-black uppercase">{t("contacts.form.title")}</h2>
            <QuestionForm />
          </div>
        </div>
      </Section>
    </main>
  );
}
