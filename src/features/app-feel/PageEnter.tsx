"use client";
import { useEffect, useState } from "react";

let back = false;
// первая загрузка страницы идёт без анимации: контент с opacity 0 откладывает LCP до конца анимации
let navigated = false;
if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => { back = true; setTimeout(() => (back = false), 600); });
}

/**
 * Вход страницы 180 мс при переходах внутри сайта; при первой загрузке и «Назад» без анимации.
 * Решение принимается один раз, при появлении страницы: раньше оно пересчитывалось при каждом обновлении данных,
 * и после «Сохранить» в админке вся страница подпрыгивала на 8 px вместе с нажатой кнопкой.
 */
export default function PageEnter({ children }: { children: React.ReactNode }) {
  const [animate] = useState(() => navigated && !back);
  useEffect(() => { navigated = true; }, []);
  return <div className={animate ? "page-enter" : undefined}>{children}</div>;
}
