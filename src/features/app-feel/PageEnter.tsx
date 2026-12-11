"use client";
import { useEffect, useSyncExternalStore } from "react";

let back = false;
// первая загрузка страницы идёт без анимации: контент с opacity 0 откладывает LCP до конца анимации
let navigated = false;
if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => { back = true; setTimeout(() => (back = false), 600); });
}

/** Вход страницы 180 мс при переходах внутри сайта; при первой загрузке и «Назад» без анимации. */
export default function PageEnter({ children }: { children: React.ReactNode }) {
  const animate = useSyncExternalStore(() => () => {}, () => navigated && !back, () => false);
  useEffect(() => { navigated = true; }, []);
  return <div className={animate ? "page-enter" : undefined}>{children}</div>;
}
