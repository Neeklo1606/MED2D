import Link from "next/link";
import { getField } from "@/content/registry";
import { ogrnLabel, SELLER } from "@/content/seller";
import { getSeller } from "@/server/seller";
import Logo from "./Logo";
import { LEGAL, NAV } from "./nav";

export default async function Footer() {
  const s = await getSeller();
  return (
    <footer className="mt-8 bg-ink text-white">
      {/* в макете плашки нет: предупреждение тестовой версии живёт в подвале */}
      <p role="note" className="border-b border-white/15 px-5 py-3 text-center text-xs text-white/70 md:px-10">{getField("global.staging.notice")}</p>
      <div className="mx-auto grid max-w-[1440px] gap-8 px-5 py-10 md:grid-cols-[1.4fr_1fr_1fr_1.4fr] md:px-10" style={{ paddingBottom: "max(40px, calc(env(safe-area-inset-bottom, 0px) + 24px))" }}>
        <div>
          <Logo className="h-[15px] w-auto !text-white" />
          <p className="mt-1 text-xs uppercase tracking-[0.2em] text-white/60">Medicine inside</p>
          <p className="mt-4 max-w-xs text-sm text-white/75">{getField("global.footer.about")}</p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-white/50">{getField("global.footer.shop")}</p>
          <ul className="mt-3 space-y-1 text-sm">
            {NAV().map((i) => <li key={i.href}><Link href={i.href} className="inline-flex min-h-10 items-center py-1.5 leading-tight hover:underline">{i.label}</Link></li>)}
            <li><Link href="/cart" className="inline-flex min-h-10 items-center hover:underline">{getField("global.header.cart")}</Link></li>
            <li><Link href="/account" className="inline-flex min-h-10 items-center hover:underline">{getField("account.page.title")}</Link></li>
            <li><Link href="/team-order" className="inline-flex min-h-10 items-center hover:underline">{getField("team.page.title")}</Link></li>
            <li><Link href="/faq" className="inline-flex min-h-10 items-center hover:underline">{getField("faq.page.title")}</Link></li>
          </ul>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-white/50">{getField("global.footer.legal")}</p>
          <ul className="mt-3 space-y-1 text-sm">
            {LEGAL.map((i) => <li key={i.href}><Link href={i.href} className="inline-flex min-h-10 items-center py-1.5 leading-tight hover:underline">{i.label}</Link></li>)}
          </ul>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-white/50">{getField("global.footer.seller")}</p>
          <address className="mt-3 space-y-1 text-sm not-italic text-white/75" data-footer-requisites>
            <p className="font-semibold text-white">{s.shortName}</p>
            <p>ИНН {s.inn}, {ogrnLabel(s)} {s.ogrnip}</p>
            <p>{s.legalAddress}</p>
            <p>{s.phone}, {s.email}</p>
          </address>
          <Link href="/legal/requisites" className="mt-1 inline-flex min-h-10 items-center text-sm underline underline-offset-2">Все реквизиты</Link>
          {s.requisitesPending && <p className="mt-1 text-xs text-white/50">{getField("global.footer.requisitesPending")}</p>}
          <p className="mt-3 text-sm text-white/75 sm:whitespace-nowrap" data-footer-hours>{s.hours !== SELLER.hours ? s.hours : getField("contacts.info.hours")}</p>
        </div>
      </div>
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-[1440px] flex-wrap justify-between gap-2 px-5 py-4 text-xs text-white/50 md:px-10">
          <span>{getField("global.footer.copyright")}</span>
          <span>{getField("global.footer.dev")}</span>
        </div>
      </div>
    </footer>
  );
}
