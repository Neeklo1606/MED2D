import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LEGAL } from "@/components/nav";
import JsonLd from "@/components/JsonLd";
import { LEGAL_DOCS, LEGAL_EDITION, legalBySlug, legalDocs } from "@/content/legal";
import { isTbd, requisiteRows, TBD } from "@/content/seller";
import { breadcrumbLd, pageMeta } from "@/lib/seo";
import { getSeller } from "@/server/seller";
import { PageTitle, Section } from "@/site/ui";

// реквизиты и контакты берутся из настроек админки: страница пересобирается, а не замораживается на сборке
export const revalidate = 60;

export function generateStaticParams() { return LEGAL_DOCS.map((d) => ({ doc: d.slug })); }

export async function generateMetadata({ params }: { params: Promise<{ doc: string }> }): Promise<Metadata> {
  const d = legalBySlug.get((await params).doc);
  return d ? pageMeta({ title: `${d.title} | MEDFORM`, description: d.description, path: `/legal/${d.slug}`, type: "article" }) : { title: "Документ" };
}

const Tbd = ({ text }: { text: string }) => {
  if (!text.includes(TBD)) return <>{text}</>;
  const parts = text.split(TBD);
  return <>{parts.map((p, i) => <span key={i}>{p}{i < parts.length - 1 && <mark className="rounded bg-amber-100 px-1 text-ink">{TBD}</mark>}</span>)}</>;
};

export default async function LegalPage({ params }: { params: Promise<{ doc: string }> }) {
  const { doc } = await params;
  if (!legalBySlug.has(doc)) notFound();
  const seller = await getSeller();
  const d = legalDocs(seller).find((x) => x.slug === doc);
  if (!d) notFound();
  return (
    <main>
      <JsonLd data={breadcrumbLd([{ name: "Главная", path: "/" }, { name: "Документы", path: "/legal/offer" }, { name: d.title, path: `/legal/${d.slug}` }])} />
      <PageTitle title={d.title} lead={d.description} />
      <Section>
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_320px]">
          <article className="min-w-0 rounded-[var(--radius-lg)] bg-surface p-5 text-sm leading-relaxed md:p-8 md:text-base" data-legal-doc={d.slug}>
            <p className="text-xs text-muted">{LEGAL_EDITION}</p>
            {d.requisites && (
              <dl className="mt-4 divide-y divide-line">
                {requisiteRows(seller).map(([k, v]) => (
                  <div key={k} className="grid gap-1 py-3 sm:grid-cols-[220px_minmax(0,1fr)] sm:gap-4">
                    <dt className="text-muted">{k}</dt>
                    <dd className={`break-words font-semibold ${isTbd(v) ? "font-normal" : ""}`}><Tbd text={v} /></dd>
                  </div>
                ))}
              </dl>
            )}
            {d.sections.map((s) => (
              <section key={s.h} className="mt-6 first-of-type:mt-4">
                <h2 className="font-display text-base font-bold uppercase md:text-lg">{s.h}</h2>
                {s.p.map((x, i) => Array.isArray(x) ? (
                  <ul key={i} className="mt-2 list-disc space-y-1 pl-5">{x.map((li) => <li key={li}><Tbd text={li} /></li>)}</ul>
                ) : (
                  <p key={i} className="mt-2"><Tbd text={x} /></p>
                ))}
              </section>
            ))}
          </article>
          <nav aria-label="Документы" className="self-start rounded-[var(--radius-lg)] bg-surface p-3 lg:sticky lg:top-4">
            <ul>
              {LEGAL.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} aria-current={l.href.endsWith(`/${doc}`) ? "page" : undefined}
                    className={`flex min-h-11 items-center rounded-[var(--radius-sm)] px-3 text-sm ${l.href.endsWith(`/${doc}`) ? "bg-bg font-semibold" : "text-muted hover:text-ink"}`}>{l.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </Section>
    </main>
  );
}
