"use client";
import { usePathname } from "next/navigation";

/** Шапка, подвал и баннеры витрины не показываются в админке. */
export default function SiteOnly({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  if (path === "/admin" || path?.startsWith("/admin/")) return null;
  return children;
}
