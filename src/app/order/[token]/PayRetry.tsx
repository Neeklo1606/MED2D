"use client";
import { useState } from "react";
import { getField as t } from "@/content/registry";

/**
 * Повторная оплата. Адрес страницы оплаты приходит ответом, переход делает браузер: отправка формы с редиректом
 * на ЮKassa блокируется нашей же политикой безопасности (form-action 'self').
 */
export default function PayRetry({ token, total }: { token: string; total: string }) {
  const [state, setState] = useState<"idle" | "busy" | "error">("idle");
  const pay = async () => {
    setState("busy");
    const r = await fetch("/api/payments/retry", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) })
      .then((x) => x.json() as Promise<{ url?: string }>).catch(() => null);
    if (r?.url) window.location.assign(r.url);
    else setState("error");
  };
  return (
    <>
      <button type="button" onClick={pay} disabled={state === "busy"} className="press mt-3 inline-flex min-h-12 items-center rounded-full bg-accent px-6 font-semibold text-white disabled:opacity-60">{t("order.pay.button")} · {total}</button>
      {state === "error" && <p role="alert" className="mt-3 text-sm text-red-700">{t("order.pay.error")}</p>}
    </>
  );
}
