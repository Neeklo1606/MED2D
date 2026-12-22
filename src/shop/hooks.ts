"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { CartLine, DeliveryMethod } from "@/lib/checkout";
import { useCart } from "@/configurator/store";

/** Корзина из localStorage без мигания пустого состояния. */
export function useCartHydrated() {
  useEffect(() => {
    if (!useCart.persist.hasHydrated()) useCart.persist.rehydrate();
    // в одной позиции не больше 20 шт. (правило сервера): «Образ в корзину» много раз подряд раньше запирал корзину ошибкой
    const { items } = useCart.getState();
    if (items.some((i) => i.qty > 20)) useCart.setState({ items: items.map((i) => ({ ...i, qty: Math.min(20, i.qty) })) });
  }, []);
  return useSyncExternalStore(
    (cb) => useCart.persist.onFinishHydration(cb),
    () => useCart.persist.hasHydrated(),
    () => false,
  );
}

export interface QuoteLine extends CartLine { title: string; colorName: string; hex: string; priceKop: number | null; sizes: string[]; error: string | null }
export interface DeliveryOption { id: DeliveryMethod; label: string; priceKop: number | null; note: string; needsAddress: boolean; needsPvz?: boolean }
export interface PickupPoint { code: string; name: string; address: string; workTime: string; type: string }

/** Пункты выдачи СДЭК по городу (debounce 400 мс). */
export function usePickupPoints(city: string, enabled: boolean) {
  const [state, setState] = useState<{ city: string; points: PickupPoint[]; error: string | null; loading: boolean }>({ city: "", points: [], error: null, loading: false });
  useEffect(() => {
    if (!enabled || city.trim().length < 2) return;
    let alive = true;
    const id = setTimeout(async () => {
      setState((s) => ({ ...s, loading: true }));
      try {
        const r = await fetch(`/api/delivery/points?city=${encodeURIComponent(city.trim())}`);
        if (!r.ok) throw new Error(String(r.status));
        const data = (await r.json()) as { points: PickupPoint[] };
        if (alive) setState({ city, points: data.points, error: null, loading: false });
      } catch {
        if (alive) setState({ city, points: [], error: "Не удалось загрузить пункты выдачи. Попробуйте ещё раз или выберите другой способ.", loading: false });
      }
    }, 400);
    return () => { alive = false; clearTimeout(id); };
  }, [city, enabled]);
  return state;
}
export interface Quote { lines: QuoteLine[]; itemsTotalKop: number; delivery: DeliveryOption[]; online?: boolean }

/** Пересчёт корзины на сервере (debounce 250 мс). */
export function useQuote(items: CartLine[], enabled: boolean, city = "") {
  const [quote, setQuote] = useState<Quote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const key = JSON.stringify([items, city]);
  useEffect(() => {
    if (!enabled) return;
    const n = ++seq.current;
    const id = setTimeout(async () => {
      try {
        const r = await fetch("/api/cart/quote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ items, city }) });
        if (!r.ok) throw new Error(String(r.status));
        const data = (await r.json()) as Quote;
        if (n === seq.current) { setQuote(data); setError(null); }
      } catch {
        if (n === seq.current) setError("Не удалось обновить цены. Проверьте интернет и попробуйте ещё раз.");
      }
    }, 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);
  return { quote, error };
}
