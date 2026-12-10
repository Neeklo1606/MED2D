"use client";
import { useEffect, useRef } from "react";

/** Горизонтальная лента вкладок: на телефоне прокручивает к активной (aria-current). */
export default function ScrollActive({ children, className = "", label }: { children: React.ReactNode; className?: string; label: string }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = ref.current;
    const el = nav?.querySelector<HTMLElement>("[aria-current]");
    if (nav && el && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = el.offsetLeft - (nav.clientWidth - el.offsetWidth) / 2;
  });
  return <nav ref={ref} aria-label={label} className={className}>{children}</nav>;
}
