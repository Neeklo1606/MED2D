"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import CartButton from "./CartButton";
import Logo from "./Logo";

interface Props { nav: { href: string; label: string }[]; home: string; account: string; cart: string; tagline: string }

/**
 * Десктопная шапка. На главной она часть макета «Конфигуратор итог»: подпись слева, логотип по центру,
 * «Корзина» справа, без меню (разделы и кабинет есть в подвале). На остальных страницах — меню и кабинет.
 */
export default function DesktopHeader({ nav, home, account, cart, tagline }: Props) {
  const pathname = usePathname();
  const isHome = pathname === "/";
  if (isHome) {
    return (
      <header data-header="maket" className="maket relative hidden h-[68px] lg:block">
        <Link href="/catalog" className="absolute left-[24px] top-[17px] py-[12px] font-display text-[13px] font-medium lowercase leading-[15px] tracking-[-0.011em] text-accent opacity-80">{tagline}</Link>
        <Link href="/" aria-label={home} className="absolute left-1/2 top-[13px] -translate-x-1/2 py-3.5">
          <Logo className="h-[15.4px] w-auto" />
        </Link>
        <div className="absolute right-[22px] top-[18px]"><CartButton label={cart} maket /></div>
      </header>
    );
  }
  return (
    <header className={`relative mx-auto hidden h-[68px] items-center justify-between px-6 lg:flex ${pathname === "/catalog" ? "" : "max-w-[1440px]"}`}>
      {/* меню: раньше слева была одна подпись-ссылка в каталог, остальные разделы были только в подвале */}
      <nav aria-label="Основное меню">
        <ul className="flex items-center gap-[22px]">
          {nav.map((i) => (
            <li key={i.href}><Link href={i.href} className="-my-3.5 block py-3.5 text-[13px] leading-none text-accent underline-offset-4 hover:underline">{i.label}</Link></li>
          ))}
        </ul>
      </nav>
      <Link href="/" aria-label={home} className="absolute left-1/2 top-3 -translate-x-1/2 py-3.5">
        <Logo className="h-[15.4px] w-auto" />
      </Link>
      <div className="flex items-center gap-[18px]">
        <Link href="/account" data-account-link className="-my-3.5 py-3.5 text-[12.5px] leading-none text-accent">{account}</Link>
        <CartButton label={cart} />
      </div>
    </header>
  );
}
