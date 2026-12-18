import Link from "next/link";
import { getField } from "@/content/registry";
import CartButton from "./CartButton";
import Logo from "./Logo";
import MobileMenu from "./MobileMenu";
import { NAV } from "./nav";

function AccountIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-[19px]" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <circle cx="12" cy="8" r="3.6" /><path d="M4.8 20c.9-3.6 3.7-5.6 7.2-5.6s6.3 2 7.2 5.6" strokeLinecap="round" />
    </svg>
  );
}

/** Шапка по макету «Конфигуратор итог»: телефон — белая плашка с логотипом и круглая корзина; десктоп — подпись, логотип по центру, «Корзина». */
export default function Header() {
  return (
    <>
      <header className="flex items-center gap-[10px] px-5 pt-[10px] md:px-10 lg:hidden">
        <Link href="/" aria-label={getField("global.header.home")} className="flex h-11 flex-1 items-center rounded-full bg-surface pl-[17px]">
          <Logo className="h-[9.5px] w-auto" />
        </Link>
        <MobileMenu items={[...NAV(), { href: "/team-order", label: getField("team.page.navLabel") }]} label={getField("global.nav.menu")} close={getField("global.nav.close")} />
        <Link href="/account" aria-label={getField("global.header.account")} data-account-link className="press grid size-11 shrink-0 place-items-center rounded-full bg-surface text-accent">
          <AccountIcon />
        </Link>
        <CartButton label={getField("global.header.cart")} round />
      </header>
      <header className="relative mx-auto hidden h-[68px] max-w-[1440px] items-center justify-between px-6 lg:flex">
        {/* меню: раньше слева была одна подпись-ссылка в каталог, остальные разделы были только в подвале */}
        <nav aria-label="Основное меню">
          <ul className="flex items-center gap-[22px]">
            {NAV().map((i) => (
              <li key={i.href}><Link href={i.href} className="-my-3.5 block py-3.5 text-[13px] leading-none text-accent underline-offset-4 hover:underline">{i.label}</Link></li>
            ))}
          </ul>
        </nav>
        <Link href="/" aria-label={getField("global.header.home")} className="absolute left-1/2 top-3 -translate-x-1/2 py-3.5">
          <Logo className="h-[15.4px] w-auto" />
        </Link>
        <div className="flex items-center gap-[18px]">
          <Link href="/account" data-account-link className="-my-3.5 py-3.5 text-[12.5px] leading-none text-accent">{getField("global.header.account")}</Link>
          <CartButton label={getField("global.header.cart")} />
        </div>
      </header>
    </>
  );
}
