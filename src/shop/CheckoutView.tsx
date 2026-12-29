"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { bySlug, COLORS } from "@/catalog/data";
import { itemTitle } from "@/catalog/naming";
import { priceFor } from "@/catalog/variants";
import { getField as t } from "@/content/registry";
import { checkoutSchema, fieldErrors, PAYMENT_LABELS, rub, type DeliveryMethod, type PaymentMethod } from "@/lib/checkout";
import { useCart, useLook } from "@/configurator/store";
import { toQuery } from "@/configurator/look";
import { useCartHydrated, usePickupPoints, useQuote } from "./hooks";
import { caretAfter, phoneInput } from "@/lib/phone";

/** Подсказки города без внешних сервисов: крупные города, остальные вводятся вручную. */
const CITIES = ["Москва", "Санкт-Петербург", "Новосибирск", "Екатеринбург", "Казань", "Нижний Новгород", "Красноярск", "Челябинск", "Самара", "Уфа", "Ростов-на-Дону", "Краснодар", "Омск", "Воронеж", "Пермь", "Волгоград", "Саратов", "Тюмень", "Тольятти", "Ижевск", "Барнаул", "Ульяновск", "Иркутск", "Хабаровск", "Ярославль", "Владивосток", "Махачкала", "Томск", "Оренбург", "Кемерово", "Рязань", "Калининград", "Сочи", "Тула", "Пенза", "Липецк", "Киров", "Чебоксары", "Астрахань", "Ставрополь"];

type Form = {
  name: string; phone: string; email: string; city: string;
  deliveryMethod: "" | DeliveryMethod; address: string; pvzCode: string; paymentMethod: "" | PaymentMethod; comment: string;
  consentPd: boolean; consentMarketing: boolean; website: string;
};
const EMPTY: Form = { name: "", phone: "", email: "", city: "", deliveryMethod: "", address: "", pvzCode: "", paymentMethod: "", comment: "", consentPd: false, consentMarketing: false, website: "" };
const DRAFT = "medform-checkout-draft";
const ORDER: (keyof Form | "items" | "form")[] = ["items", "name", "phone", "email", "city", "deliveryMethod", "pvzCode", "address", "paymentMethod", "consentPd", "form"];

function loadDraft(): Form {
  try {
    const raw = sessionStorage.getItem(DRAFT);
    // согласия не восстанавливаем: их ставят заново
    return raw ? { ...EMPTY, ...JSON.parse(raw), consentPd: false, consentMarketing: false, website: "" } : EMPTY;
  } catch { return EMPTY; }
}

function Field({ id, label, optional, error, hint, children }: { id: string; label: string; optional?: boolean; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="flex items-baseline justify-between text-sm font-semibold">
        <span>{label}</span>
        <span className="text-xs font-normal text-muted">{optional ? t("checkout.field.optional") : t("checkout.field.required")}</span>
      </label>
      {hint && <p id={`${id}-hint`} className="mt-0.5 text-xs text-muted">{hint}</p>}
      <div className="mt-1.5">{children}</div>
      {error && <p id={`${id}-error`} className="mt-1 text-sm text-red-700">{error}</p>}
    </div>
  );
}

const inputCls = (err?: string) =>
  `block min-h-12 w-full rounded-[var(--radius-md)] border bg-surface px-4 text-base outline-none focus:border-ink ${err ? "border-red-600" : "border-line"}`;

export interface Prefill { name: string; phone: string; email: string; city: string; address: string; addresses: { label: string; city: string; address: string }[] }

export default function CheckoutView({ paymentMethods = [], prefill = null }: { paymentMethods?: PaymentMethod[]; prefill?: Prefill | null }) {
  const router = useRouter();
  const hydrated = useCartHydrated();
  const items = useCart((s) => s.items);
  const [form, setForm] = useState<Form>(EMPTY);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  // заявка принята, идёт переход: корзина уже пуста, но «В корзине пусто» показывать нельзя
  const [done, setDone] = useState(false);
  const attempt = useRef({ body: "", id: "" });
  const busy = useRef(false);
  const { quote, error: quoteError } = useQuote(items, hydrated && items.length > 0, form.city);
  const errorBox = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // черновик формы важнее профиля: подставляем из кабинета только пустые поля
    const draft = loadDraft();
    const fill = (k: "name" | "phone" | "email" | "city" | "address") => draft[k] || prefill?.[k] || "";
    setForm({ ...draft, name: fill("name"), phone: fill("phone"), email: fill("email"), city: fill("city"), address: fill("address") }); // eslint-disable-line react-hooks/set-state-in-effect
  }, [prefill]);
  useEffect(() => {
    const { consentPd: _a, consentMarketing: _b, website: _c, ...draft } = form;
    try { sessionStorage.setItem(DRAFT, JSON.stringify(draft)); } catch { /* приватный режим */ }
  }, [form]);

  // способ получения по умолчанию: первый из доступных для города
  const options = quote?.delivery ?? [];
  const method = options.find((d) => d.id === form.deliveryMethod) ?? options[0];
  const payMethod = paymentMethods.length ? (paymentMethods.includes(form.paymentMethod as PaymentMethod) ? (form.paymentMethod as PaymentMethod) : paymentMethods[0]) : undefined;
  const online = !!payMethod;
  const needsPvz = !!method?.needsPvz;
  const pvz = usePickupPoints(form.city, needsPvz);
  const [pvzFilter, setPvzFilter] = useState("");
  const pvzList = pvz.points.filter((p) => !pvzFilter || `${p.name} ${p.address}`.toLowerCase().includes(pvzFilter.toLowerCase()));
  const payload = { ...form, deliveryMethod: method?.id ?? form.deliveryMethod, paymentMethod: payMethod, pvzCode: needsPvz && pvz.points.some((p) => p.code === form.pvzCode) ? form.pvzCode : "" };
  const parsed = checkoutSchema.safeParse({ ...payload, items });
  const clientErrors = parsed.success ? {} : fieldErrors(parsed.error);
  const err = (k: keyof Form) => serverErrors[k] ?? (touched[k] ? clientErrors[k] : undefined);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setServerErrors((e) => { const n = { ...e }; delete n[k]; delete n.form; return n; });
  };
  const blur = (k: keyof Form) => () => setTouched((x) => ({ ...x, [k]: true }));
  const a11y = (k: keyof Form, hint?: boolean) => ({
    id: k, name: k, "aria-invalid": !!err(k) || undefined,
    "aria-describedby": [hint ? `${k}-hint` : "", err(k) ? `${k}-error` : ""].filter(Boolean).join(" ") || undefined,
    onBlur: blur(k),
  });

  const lines = quote && quote.lines.length === items.length ? quote.lines : null;
  // позиции без цены, без размера или без остатка: оформить нельзя, ведём в корзину
  const badLines = lines?.filter((l) => l.error) ?? [];
  // до ответа сервера показываем цены каталога, чтобы итог не «мигал»
  const localKop = (it: (typeof items)[number]) => { const p = bySlug.get(it.slug); const r = p ? priceFor(p, it.color, it.size).rub : null; return r === null ? null : Math.round(r * 100); };
  const localItemsKop = items.reduce((sum, it) => sum + (localKop(it) ?? 0) * it.qty, 0);
  const itemsKop = quote?.itemsTotalKop ?? localItemsKop;
  const totalKop = itemsKop + (method?.priceKop ?? 0);

  /** Номер попытки: тот же, пока форма и корзина не менялись. Сервер по нему узнаёт повтор и не заводит вторую заявку. */
  function requestId(body: string) {
    if (attempt.current.body !== body) attempt.current = { body, id: Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => b.toString(16).padStart(2, "0")).join("") };
    return attempt.current.id;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(Object.fromEntries(Object.keys(EMPTY).map((k) => [k, true])));
    if (badLines.length) { requestAnimationFrame(() => errorBox.current?.focus()); return; }
    if (!parsed.success) {
      const first = ORDER.find((k) => clientErrors[k]);
      requestAnimationFrame(() => (first && first !== "items" ? document.getElementById(first)?.focus() : errorBox.current?.focus()));
      return;
    }
    if (busy.current) return; // второе нажатие до перерисовки
    busy.current = true;
    setSending(true);
    let leaving = false;
    try {
      const look = toQuery(useLook.getState().look);
      const utm = Object.fromEntries([...new URLSearchParams(window.location.search)].filter(([k]) => k.startsWith("utm_")));
      const r = await fetch("/api/orders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...payload, items, look, utm, requestId: requestId(JSON.stringify([payload, items])) }) });
      const data = await r.json().catch(() => ({}));
      if (r.status === 201) {
        leaving = true;
        setDone(true);
        useCart.getState().clear();
        try { sessionStorage.removeItem(DRAFT); } catch { /* ignore */ }
        router.replace(data.redirectUrl);
        return;
      }
      setServerErrors(data.errors ?? { form: "Не удалось отправить заявку. Попробуйте ещё раз." });
      requestAnimationFrame(() => errorBox.current?.focus());
    } catch {
      setServerErrors({ form: "Нет соединения. Проверьте интернет: введённые данные сохранены." });
      requestAnimationFrame(() => errorBox.current?.focus());
    } finally {
      // после успеха кнопка остаётся занятой до перехода на страницу заявки
      if (!leaving) { busy.current = false; setSending(false); }
    }
  }

  if (done) return <p role="status" className="rounded-[var(--radius-lg)] bg-surface p-8 text-center font-semibold" data-done>{t("checkout.form.sending")}</p>;
  if (hydrated && !items.length) {
    return (
      <div className="rounded-[var(--radius-lg)] bg-surface p-8 text-center">
        <h2 className="font-display text-lg font-bold uppercase">{t("cart.empty.title")}</h2>
        <p className="mt-2 text-sm text-muted">{t("cart.empty.text")}</p>
        <Link href="/catalog" className="press mt-5 inline-flex min-h-12 items-center rounded-full bg-ink px-6 font-semibold text-white">{t("cart.empty.cta")}</Link>
      </div>
    );
  }

  const topErrors = Object.entries(serverErrors).filter(([k]) => k === "form" || k === "items");

  return (
    <form noValidate onSubmit={submit} className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-6">
      <div className="space-y-6">
        {(badLines.length > 0 || (quoteError && !quote)) && !topErrors.length && (
          <div ref={errorBox} tabIndex={-1} role="alert" data-cart-errors className="rounded-[var(--radius-md)] border border-red-600 bg-red-50 p-4 text-sm text-red-800">
            {badLines.length > 0 ? (
              <>
                <p className="font-semibold">{t("checkout.errors.cart")}</p>
                <ul className="mt-1 list-disc pl-5">{badLines.map((l, i) => <li key={i}>{l.title}{l.size ? `, ${l.size}` : ""}: {l.error}</li>)}</ul>
                <Link href="/cart" className="mt-2 inline-flex min-h-11 items-center font-semibold underline underline-offset-2">{t("checkout.errors.cartLink")}</Link>
              </>
            ) : <p>{t("checkout.errors.quote")}</p>}
          </div>
        )}
        {topErrors.length > 0 && (
          <div ref={errorBox} tabIndex={-1} role="alert" className="rounded-[var(--radius-md)] border border-red-600 bg-red-50 p-4 text-sm text-red-800">
            {topErrors.some(([k]) => k === "items") && <p className="font-semibold">{t("checkout.errors.title")}</p>}
            {topErrors.map(([k, v]) => <p key={k} className="mt-1">{v}</p>)}
          </div>
        )}

        <fieldset className="space-y-4 rounded-[var(--radius-lg)] bg-surface p-5">
          <legend className="float-left mb-3 font-display text-sm font-bold uppercase">{t("checkout.section.contacts")}</legend>
          <div className="clear-both space-y-4">
            <Field id="name" label={t("checkout.field.name")} error={err("name")}>
              <input {...a11y("name")} className={inputCls(err("name"))} autoComplete="name" enterKeyHint="next" value={form.name} onChange={(e) => set("name", e.target.value)} />
            </Field>
            <Field id="phone" label={t("checkout.field.phone")} error={err("phone")}>
              <input {...a11y("phone")} className={inputCls(err("phone"))} type="tel" inputMode="tel" autoComplete="tel" enterKeyHint="next" placeholder="+7 900 000-00-00" value={form.phone}
                onFocus={() => { if (!form.phone) set("phone", "+7 "); }}
                onBlur={() => { if (form.phone.replace(/\D/g, "").length <= 1) set("phone", ""); blur("phone")(); }}
                onChange={(e) => {
                  const el = e.target;
                  const before = el.value.slice(0, el.selectionStart ?? el.value.length).replace(/\D/g, "").length;
                  const deleting = (e.nativeEvent as InputEvent).inputType?.startsWith("delete");
                  const own = /^\+7\s*\+/.test(el.value); // набирает «+7» сам поверх подставленного префикса
                  const v = deleting && el.value.replace(/\D/g, "") === "7" ? "" : phoneInput(el.value);
                  set("phone", v);
                  requestAnimationFrame(() => { const pos = own ? v.length : caretAfter(v, before + (/^9/.test(el.value.replace(/\D/g, "")) && !el.value.startsWith("+") ? 1 : 0)); try { el.setSelectionRange(pos, pos); } catch { /* type=tel */ } });
                }} />
            </Field>
            <Field id="email" label={t("checkout.field.email")} error={err("email")}>
              <input {...a11y("email")} className={inputCls(err("email"))} type="email" inputMode="email" autoComplete="email" autoCapitalize="off" spellCheck={false} enterKeyHint="next" value={form.email} onChange={(e) => set("email", e.target.value)} />
            </Field>
          </div>
        </fieldset>

        <fieldset className="space-y-4 rounded-[var(--radius-lg)] bg-surface p-5">
          <legend className="float-left mb-3 font-display text-sm font-bold uppercase">{t("checkout.section.delivery")}</legend>
          <div className="clear-both space-y-4">
            {prefill && prefill.addresses.length > 0 && (
              <div data-saved-addresses>
                <p className="text-sm font-semibold">{t("checkout.field.savedAddresses")}</p>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {prefill.addresses.map((a, i) => {
                    const on = form.city === a.city && form.address === a.address;
                    return (
                      <button key={i} type="button" aria-pressed={on} onClick={() => { set("city", a.city); set("address", a.address); }}
                        className={`press min-h-11 max-w-full truncate rounded-full border px-4 text-sm ${on ? "border-ink bg-ink text-white" : "border-line"}`}>{a.label}: {a.address}</button>
                    );
                  })}
                </div>
              </div>
            )}
            <Field id="city" label={t("checkout.field.city")} error={err("city")}>
              <input {...a11y("city")} className={inputCls(err("city"))} autoComplete="address-level2" enterKeyHint="next" list="city-list" value={form.city} onChange={(e) => set("city", e.target.value)} />
              <datalist id="city-list">{CITIES.map((c) => <option key={c} value={c} />)}</datalist>
            </Field>
            <div role="radiogroup" aria-labelledby="method-label" id="deliveryMethod" tabIndex={-1}>
              <p id="method-label" className="text-sm font-semibold">{t("checkout.field.method")}</p>
              <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
                {!quote && <p className="text-sm text-muted sm:col-span-2">Считаем варианты доставки…</p>}
                {options.map((d) => (
                  <label key={d.id} className={`press flex min-h-14 cursor-pointer items-start gap-3 rounded-[var(--radius-md)] border p-3 ${method?.id === d.id ? "border-ink ring-1 ring-ink" : "border-line"}`}>
                    <input type="radio" name="deliveryMethod" value={d.id} checked={method?.id === d.id} onChange={() => set("deliveryMethod", d.id)} className="mt-1 size-4 accent-[var(--color-accent)]" />
                    <span className="text-sm">
                      <span className="block font-semibold">{d.label}</span>
                      <span className="block text-xs text-muted">{d.priceKop === null ? d.note : `${d.priceKop === 0 ? "Бесплатно" : rub(d.priceKop)} · ${d.note}`}</span>
                    </span>
                  </label>
                ))}
              </div>
              {err("deliveryMethod") && <p className="mt-1 text-sm text-red-700">{err("deliveryMethod")}</p>}
            </div>
            {needsPvz && (
              <div id="pvzCode" tabIndex={-1} data-pvz-list>
                <p className="text-sm font-semibold">Пункт выдачи</p>
                {form.city.trim().length < 2 ? (
                  <p className="mt-1 text-sm text-muted">Укажите город, чтобы увидеть пункты выдачи.</p>
                ) : pvz.loading && !pvz.points.length ? (
                  <p className="mt-1 text-sm text-muted">Загружаем пункты выдачи…</p>
                ) : pvz.error ? (
                  <p className="mt-1 text-sm text-red-700">{pvz.error}</p>
                ) : !pvz.points.length ? (
                  <p className="mt-1 text-sm text-muted">В этом городе нет пунктов выдачи СДЭК. Выберите курьера или другой способ.</p>
                ) : (
                  <>
                    <input type="search" aria-label="Поиск пункта выдачи по адресу" placeholder="Поиск по улице или названию" value={pvzFilter} onChange={(e) => setPvzFilter(e.target.value)} className={`${inputCls()} mt-1.5`} />
                    <ul role="radiogroup" aria-label="Пункты выдачи" className="mt-2 max-h-72 space-y-1.5 overflow-y-auto overscroll-contain pr-1">
                      {pvzList.slice(0, 100).map((p) => (
                        <li key={p.code}>
                          <label className={`flex min-h-12 cursor-pointer items-start gap-3 rounded-[var(--radius-md)] border p-3 text-sm ${form.pvzCode === p.code ? "border-ink ring-1 ring-ink" : "border-line"}`}>
                            <input type="radio" name="pvz" value={p.code} checked={form.pvzCode === p.code} onChange={() => set("pvzCode", p.code)} className="mt-1 size-4 accent-[var(--color-accent)]" />
                            <span><span className="block font-semibold">{p.address}</span><span className="block text-xs text-muted">{p.name}{p.workTime ? ` · ${p.workTime}` : ""}</span></span>
                          </label>
                        </li>
                      ))}
                      {!pvzList.length && <li className="text-sm text-muted">Ничего не найдено</li>}
                    </ul>
                  </>
                )}
                {err("pvzCode") && <p id="pvzCode-error" className="mt-1 text-sm text-red-700">{err("pvzCode")}</p>}
              </div>
            )}
            {(!method || method.needsAddress) && (
              <Field id="address" label={t("checkout.field.address")} hint={t("checkout.field.addressHint")} error={err("address")}>
                <input {...a11y("address", true)} className={inputCls(err("address"))} autoComplete="street-address" enterKeyHint="next" value={form.address} onChange={(e) => set("address", e.target.value)} />
              </Field>
            )}
          </div>
        </fieldset>

        <fieldset className="space-y-3 rounded-[var(--radius-lg)] bg-surface p-5" data-payment>
          <legend className="float-left mb-3 font-display text-sm font-bold uppercase">{t("checkout.section.payment")}</legend>
          <div className="clear-both">
            {online ? (
              <div role="radiogroup" aria-label={t("checkout.section.payment")} className="grid gap-2 sm:grid-cols-2">
                {paymentMethods.map((m) => (
                  <label key={m} className={`press flex min-h-14 cursor-pointer items-start gap-3 rounded-[var(--radius-md)] border p-3 ${payMethod === m ? "border-ink ring-1 ring-ink" : "border-line"}`}>
                    <input type="radio" name="paymentMethod" value={m} checked={payMethod === m} onChange={() => set("paymentMethod", m)} className="mt-1 size-4 accent-[var(--color-accent)]" />
                    <span className="text-sm"><span className="block font-semibold">{PAYMENT_LABELS[m]}</span><span className="block text-xs text-muted">{m === "sbp" ? t("checkout.payment.sbpNote") : t("checkout.payment.cardNote")}</span></span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted">{t("checkout.payment.afterCall")}</p>
            )}
            <p className="mt-3 text-xs text-muted">Условия: <Link href="/legal/delivery" className="underline" target="_blank">доставка и оплата</Link>, <Link href="/legal/returns" className="underline" target="_blank">возврат и обмен</Link></p>
          </div>
        </fieldset>

        <fieldset className="rounded-[var(--radius-lg)] bg-surface p-5">
          <legend className="float-left mb-3 font-display text-sm font-bold uppercase">{t("checkout.section.comment")}</legend>
          <div className="clear-both">
            <Field id="comment" label={t("checkout.field.comment")} optional>
              <textarea id="comment" name="comment" rows={3} className={`${inputCls()} py-3`} enterKeyHint="done" value={form.comment} onChange={(e) => set("comment", e.target.value)} />
            </Field>
          </div>
        </fieldset>

        {/* honeypot */}
        <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
          <label>Сайт<input tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => set("website", e.target.value)} /></label>
        </div>

        <div className="space-y-3 rounded-[var(--radius-lg)] bg-surface p-5">
          <label className="flex cursor-pointer items-start gap-3 text-sm">
            <input type="checkbox" id="consentPd" checked={form.consentPd} onChange={(e) => set("consentPd", e.target.checked)} onBlur={blur("consentPd")}
              aria-invalid={!!err("consentPd") || undefined} aria-describedby={err("consentPd") ? "consentPd-error" : undefined} className="mt-0.5 size-5 shrink-0 accent-[var(--color-accent)]" />
            <span>
              {t("checkout.consent.pdBefore")} <Link href="/legal/consent" className="underline" target="_blank">{t("checkout.consent.pdLink")}</Link> {t("checkout.consent.policyBefore")}{"\u00a0"}
              <Link href="/legal/privacy" className="underline" target="_blank">{t("checkout.consent.policyLink")}</Link> {t("checkout.consent.pdAfter")}{" "}
              <Link href="/legal/offer" className="underline" target="_blank">{t("checkout.consent.offerLink")}</Link>
            </span>
          </label>
          {err("consentPd") && <p id="consentPd-error" className="text-sm text-red-700">{err("consentPd")}</p>}
          <label className="flex cursor-pointer items-start gap-3 text-sm text-muted">
            <input type="checkbox" checked={form.consentMarketing} onChange={(e) => set("consentMarketing", e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[var(--color-accent)]" />
            <span>{t("checkout.consent.marketing")}</span>
          </label>
        </div>
      </div>

      <aside className="mt-6 lg:sticky lg:top-4 lg:mt-0 lg:self-start">
        <div className="rounded-[var(--radius-lg)] bg-surface p-5">
          <div className="flex items-baseline justify-between">
            <h2 className="font-display text-sm font-bold uppercase">{t("checkout.summary.title")}</h2>
            <Link href="/cart" className="-my-3 inline-flex min-h-11 items-center text-sm underline underline-offset-2">{t("checkout.summary.edit")}</Link>
          </div>
          <ul className="mt-3 space-y-2 text-sm">
            {items.map((it, i) => (
              <li key={i} className="flex gap-2">
                <span className="mt-1 size-3 shrink-0 rounded-full border border-line" style={{ background: COLORS[it.color]?.hex }} />
                <span className="min-w-0 flex-1">{lines?.[i]?.title ?? (bySlug.has(it.slug) ? itemTitle(bySlug.get(it.slug)!, it.color) : it.slug)}<span className="block text-xs text-muted">{COLORS[it.color]?.name}{it.size ? `, ${it.size}` : ""} · {it.qty} шт.</span></span>
                <span className="shrink-0 tabular-nums">{(() => { const k = lines?.[i] ? lines[i].priceKop : localKop(it); return k === null ? <span className="text-muted">{t("checkout.summary.pricePending")}</span> : rub(k * it.qty); })()}</span>
              </li>
            ))}
          </ul>
          <dl className="mt-4 space-y-1.5 border-t border-line pt-3 text-sm">
            <div className="flex justify-between"><dt>{t("cart.summary.items")}</dt><dd className="tabular-nums">{rub(itemsKop)}</dd></div>
            <div className="flex justify-between gap-3"><dt>{t("cart.summary.delivery")}</dt><dd className="text-right text-muted" data-delivery-price>{method?.priceKop == null ? t("checkout.summary.deliveryManager") : method.priceKop === 0 ? t("checkout.summary.free") : rub(method.priceKop)}</dd></div>
          </dl>
          <div className="mt-3 flex items-baseline justify-between border-t border-line pt-3">
            <span className="font-display text-sm font-bold uppercase">{t("cart.summary.total")}{method?.priceKop == null && <span className="block font-sans text-xs font-normal normal-case text-muted">{t("cart.summary.totalNoDelivery")}</span>}</span>
            <span className="font-display text-2xl font-black tabular-nums">{rub(totalKop)}</span>
          </div>
          <p className="mt-2 text-xs text-muted">{online ? t("checkout.payment.onlineNote") : t("cart.summary.payNote")}</p>
          {online && method && method.priceKop == null && <p className="mt-1 text-xs text-muted" data-delivery-later>{t("checkout.payment.deliveryLater")}</p>}
          <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface px-4 pt-3 lg:static lg:mt-4 lg:bg-transparent lg:border-0 lg:p-0" style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom, 0px))" }}>
            <button type="submit" disabled={sending} aria-disabled={badLines.length > 0 || undefined} className="press flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-accent text-base font-semibold text-white disabled:opacity-70">
              {sending ? <><span className="size-4 animate-spin rounded-full border-2 border-white border-t-transparent" aria-hidden />{t("checkout.form.sending")}</> : <>{online ? t("checkout.form.submitPay") : t("checkout.form.submit")}{quote && <span className="tabular-nums opacity-90">· {rub(totalKop)}</span>}</>}
            </button>
          </div>
        </div>
      </aside>
    </form>
  );
}
