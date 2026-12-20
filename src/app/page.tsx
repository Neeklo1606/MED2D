import type { Metadata } from "next";
import Link from "next/link";
import { PRODUCTS } from "@/catalog/data";
import { getField as t } from "@/content/registry";
import HeroStory from "@/site/HeroStory";
import Lookbook from "@/site/Lookbook";
import PaletteSpin from "@/site/PaletteSpin";
import { ButtonLink, Section } from "@/site/ui";
import CatalogCard from "@/shop/CatalogCard";
import { pageMeta } from "@/lib/seo";

export const dynamic = "force-static";
export const generateMetadata = (): Metadata => pageMeta({ title: t("home.seo.title"), description: t("home.seo.description"), path: "/" });

const FEATURED = ["anorak", "joggers", "tshirt", "sabo"];

export default function Home() {
  const featured = FEATURED.map((s) => PRODUCTS.find((p) => p.slug === s)!).filter(Boolean);
  return (
    <main>
      {/* первый экран: камера облетает модель и подъезжает к ткани по прокрутке */}
      <HeroStory />

      {/* лукбук: шесть готовых образов, точки на вещах, список вещей со ссылками */}
      <section id="looks" aria-labelledby="looks-title" className="mx-auto max-w-[1440px] scroll-mt-4 px-3 pt-8 md:px-10 md:pt-14">
        <Lookbook />
      </section>

      {/* палитра: цвет и модель нажатием, образ сразу в 360 */}
      <section aria-labelledby="palette-title" className="mx-auto max-w-[1440px] px-5 pb-8 pt-10 md:px-10 md:pt-16">
        <PaletteSpin />
      </section>

      {/* товары */}
      <Section id="featured" title={t("home.products.title")} action={<Link href="/catalog#all-products" className="hidden min-h-10 items-center text-sm underline underline-offset-2 sm:inline-flex">{t("home.products.all")}</Link>}>
        <ul className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
          {featured.map((p) => <li key={p.slug}><CatalogCard p={p} /></li>)}
        </ul>
        <Link href="/catalog#all-products" className="mt-2 inline-flex min-h-11 items-center text-sm underline underline-offset-2 sm:hidden">{t("home.products.all")}</Link>
      </Section>

      {/* о бренде + как заказать */}
      <Section>
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="rounded-[var(--radius-lg)] bg-ink p-6 text-white md:p-8">
            <h2 className="font-display text-2xl font-black uppercase md:text-3xl">{t("home.about.title")}</h2>
            <p className="mt-3 max-w-lg text-white/80">{t("home.about.text")}</p>
            <div className="mt-6"><ButtonLink href="/about" variant="light">{t("home.about.link")}</ButtonLink></div>
          </div>
          <div className="rounded-[var(--radius-lg)] bg-surface p-6 md:p-8">
            <h2 className="font-display text-2xl font-black uppercase md:text-3xl">{t("home.buyers.title")}</h2>
            <ol className="mt-4 space-y-3">
              {[1, 2, 3].map((n) => (
                <li key={n} className="flex gap-3"><span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold text-white">{n}</span><span>{t(`home.buyers.s${n}`)}</span></li>
              ))}
            </ol>
            <Link href="/buyers" className="mt-3 inline-flex min-h-11 items-center text-sm underline underline-offset-2">{t("home.buyers.link")}</Link>
          </div>
        </div>
      </Section>

      {/* финальный призыв */}
      <Section>
        <div className="flex flex-col items-start justify-between gap-5 rounded-[var(--radius-lg)] bg-accent p-6 text-white md:flex-row md:items-center md:p-10">
          <h2 className="font-display text-2xl font-black uppercase md:text-4xl">{t("home.cta.title")}</h2>
          <ButtonLink href="/catalog" variant="light">{t("home.cta.button")}</ButtonLink>
        </div>
      </Section>
    </main>
  );
}
