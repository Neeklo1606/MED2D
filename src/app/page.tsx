import type { Metadata } from "next";
import Link from "next/link";
import { getField as t } from "@/content/registry";
import Configurator from "@/configurator/Configurator";
import ModelPreload from "@/configurator/ModelPreload";
import { ButtonLink, Section } from "@/site/ui";
import CatalogGrid from "@/shop/CatalogGrid";
import { pageMeta } from "@/lib/seo";

export const generateMetadata = (): Metadata => pageMeta({ title: t("home.seo.title"), description: t("home.seo.description"), path: "/" });

/**
 * Главная по прототипу заказчика №2 (docs/client/prototype-2-2026-12-24): примерочная «Соберите свою капсулу»
 * (модель по центру, карточки вещей справа, ИТОГО слева; на телефоне — заголовок, модель, лента карточек, ИТОГО)
 * и каталог под ней. Остальные блоки прототипа ждут дизайна.
 */
export default function Home() {
  return (
    <main data-page="home">
      <ModelPreload />
      {/* первый экран по макету: примерочная */}
      <Configurator />

      {/* каталог под примерочной (прототип заказчика №2) */}
      <CatalogGrid />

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
    </main>
  );
}
