"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { getField as t } from "@/content/registry";
import { useCart, useToast } from "@/configurator/store";
import { mergeCart } from "./cart-merge";

export default function RepeatOrderButton({ number, variant = "dark" }: { number: string; variant?: "dark" | "outline" }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function repeat() {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/account/orders/${encodeURIComponent(number)}/repeat`);
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.errors?.form ?? "Не удалось повторить заказ");
      if (!data.lines?.length) throw new Error("Товаров из этого заказа сейчас нет в продаже");
      // корзина хранится в localStorage: сначала читаем её, чтобы не затереть
      if (!useCart.persist.hasHydrated()) await useCart.persist.rehydrate();
      useCart.setState({ items: mergeCart(useCart.getState().items, data.lines) });
      useToast.getState().show(data.skipped ? `${t("account.orders.repeated")}. Недоступно: ${data.skipped}` : t("account.orders.repeated"));
      router.push("/cart");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось повторить заказ");
      setBusy(false);
    }
  }

  const cls = variant === "dark" ? "bg-ink text-white" : "border border-ink text-ink";
  return (
    <div>
      <button type="button" onClick={repeat} disabled={busy} data-repeat={number}
        className={`press inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-full px-5 text-sm font-semibold disabled:opacity-70 ${cls}`}>
        {busy ? "Добавляем..." : t("account.orders.repeat")}
      </button>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}
