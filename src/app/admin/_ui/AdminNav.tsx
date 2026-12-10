"use client";
import Link from "next/link";
import ScrollActive from "./ScrollActive";
import { usePathname } from "next/navigation";

export default function AdminNav({ items }: { items: { href: string; label: string }[] }) {
  const path = usePathname();
  return (
    <ScrollActive label="Разделы админки" className="no-scrollbar relative flex gap-1 overflow-x-auto px-3 pb-2 pt-1 lg:mt-6 lg:flex-col lg:px-3">
      {items.map((it) => {
        const active = path === it.href || path.startsWith(`${it.href}/`);
        return (
          <Link key={it.href} href={it.href} aria-current={active ? "page" : undefined}
            className={`flex min-h-10 shrink-0 items-center rounded-full px-4 text-[14px] font-medium lg:rounded-[var(--radius-sm)] ${active ? "bg-ink text-white" : "text-ink hover:bg-bg"}`}>
            {it.label}
          </Link>
        );
      })}
    </ScrollActive>
  );
}
