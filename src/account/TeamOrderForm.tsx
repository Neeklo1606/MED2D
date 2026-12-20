"use client";
import Link from "next/link";
import { useState } from "react";
import { COLORS } from "@/catalog/data";
import { formatPhone } from "@/lib/phone";
import { getField as t } from "@/content/registry";
import { inputCls } from "./LoginForm";

const PALETTE = ["navy", "blue", "emerald", "lightblue", "pink", "white"];

type Form = { organisation: string; name: string; phone: string; email: string; quantity: string; colors: string[]; comment: string; consentPd: boolean; website: string };
const EMPTY: Form = { organisation: "", name: "", phone: "", email: "", quantity: "", colors: [], comment: "", consentPd: false, website: "" };

export default function TeamOrderForm() {
  const [f, setF] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setF((x) => ({ ...x, [k]: v }));
    setErrors((e) => { const n = { ...e }; delete n[k]; delete n.form; return n; });
  };
  const toggleColor = (c: string) => set("colors", f.colors.includes(c) ? f.colors.filter((x) => x !== c) : [...f.colors, c]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    try {
      const r = await fetch("/api/leads", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "team", ...f, colors: f.colors.map((c) => COLORS[c]?.name ?? c) }),
      });
      if (r.status === 201) { setState("sent"); return; }
      const d = await r.json().catch(() => ({}));
      setErrors(d.errors ?? { form: "Не удалось отправить. Попробуйте ещё раз." });
      const first = ["organisation", "name", "phone", "email", "quantity"].find((k) => d.errors?.[k]);
      if (first) requestAnimationFrame(() => document.getElementById(`team-${first}`)?.focus());
    } catch {
      setErrors({ form: "Нет соединения. Данные сохранены в форме, попробуйте ещё раз." });
    }
    setState("idle");
  }

  if (state === "sent") {
    return (
      <div role="status" data-team-sent className="rounded-[var(--radius-lg)] bg-accent p-6 text-white">
        <div className="flex size-12 items-center justify-center rounded-full bg-white/20" aria-hidden>
          <svg viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
        </div>
        <p className="mt-4 text-[15px] font-semibold">{t("team.form.sent")}</p>
        <Link href="/catalog" className="press mt-5 inline-flex min-h-11 items-center rounded-full bg-white px-5 text-sm font-semibold text-ink">{t("account.orders.emptyCta")}</Link>
      </div>
    );
  }

  const field = (k: keyof Form, label: string, input: React.ReactNode, hint?: string, optional?: boolean) => (
    <div>
      <label htmlFor={`team-${k}`} className="flex items-baseline justify-between text-sm font-semibold">
        <span>{label}</span>
        <span className="text-xs font-normal text-muted">{optional ? t("checkout.field.optional") : t("checkout.field.required")}</span>
      </label>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
      <div className="mt-1.5">{input}</div>
      {errors[k] && <p className="mt-1 text-sm text-red-700">{errors[k]}</p>}
    </div>
  );
  const a = (k: keyof Form) => ({ id: `team-${k}`, name: k, "aria-invalid": !!errors[k] || undefined });

  return (
    <form noValidate onSubmit={submit} className="space-y-4 rounded-[var(--radius-lg)] bg-surface p-5 md:p-6">
      <h2 className="font-display text-sm font-bold uppercase">{t("team.form.title")}</h2>
      {field("organisation", t("team.form.organisation"),
        <input {...a("organisation")} autoComplete="organization" className={inputCls(errors.organisation)} value={f.organisation} onChange={(e) => set("organisation", e.target.value)} placeholder="ГКБ №1, хирургическое отделение" />)}
      <div className="grid gap-4 md:grid-cols-2">
        {field("name", t("team.form.name"), <input {...a("name")} autoComplete="name" className={inputCls(errors.name)} value={f.name} onChange={(e) => set("name", e.target.value)} />)}
        {field("phone", t("team.form.phone"), <input {...a("phone")} type="tel" inputMode="tel" autoComplete="tel" placeholder="+7 900 000-00-00" className={inputCls(errors.phone)} value={f.phone} onBlur={() => { if (f.phone) set("phone", formatPhone(f.phone)); }} onChange={(e) => set("phone", e.target.value)} />)}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {field("email", t("team.form.email"), <input {...a("email")} type="email" inputMode="email" autoComplete="email" autoCapitalize="off" spellCheck={false} className={inputCls(errors.email)} value={f.email} onChange={(e) => set("email", e.target.value)} />, undefined, true)}
        {field("quantity", t("team.form.quantity"), <input {...a("quantity")} inputMode="numeric" className={inputCls(errors.quantity)} value={f.quantity} onChange={(e) => set("quantity", e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="20" />, t("team.form.quantityHint"))}
      </div>
      <fieldset>
        <legend className="flex w-full items-baseline justify-between text-sm font-semibold">
          <span>{t("team.form.colors")}</span><span className="text-xs font-normal text-muted">{t("checkout.field.optional")}</span>
        </legend>
        <p className="mt-0.5 text-xs text-muted">{t("team.form.colorsHint")}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {PALETTE.map((c) => {
            const on = f.colors.includes(c);
            return (
              <button key={c} type="button" role="checkbox" aria-checked={on} onClick={() => toggleColor(c)} data-color={c}
                className={`press inline-flex min-h-11 items-center gap-2 rounded-full border px-3 text-sm ${on ? "border-ink bg-ink text-white" : "border-line bg-surface"}`}>
                <span className="size-5 shrink-0 rounded-full border border-black/10" style={{ background: COLORS[c].hex }} aria-hidden />
                {COLORS[c].name}
              </button>
            );
          })}
        </div>
      </fieldset>
      {field("comment", t("team.form.comment"), <textarea {...a("comment")} rows={4} className={`${inputCls(errors.comment)} py-3`} value={f.comment} onChange={(e) => set("comment", e.target.value)} />, t("team.form.commentHint"), true)}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden"><input tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => set("website", e.target.value)} /></div>
      <label className="flex cursor-pointer items-start gap-3 text-sm">
        <input type="checkbox" checked={f.consentPd} onChange={(e) => set("consentPd", e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[var(--color-accent)]" />
        <span>{t("checkout.consent.pdBefore")} <Link href="/legal/consent" className="underline" target="_blank">{t("checkout.consent.pdLink")}</Link></span>
      </label>
      {errors.consentPd && <p className="text-sm text-red-700">{errors.consentPd}</p>}
      {errors.form && <p role="alert" className="text-sm text-red-700">{errors.form}</p>}
      <button type="submit" disabled={state === "sending"} className="press flex min-h-12 w-full items-center justify-center rounded-full bg-accent font-semibold text-white disabled:opacity-70">
        {state === "sending" ? t("checkout.form.sending") : t("team.form.submit")}
      </button>
    </form>
  );
}
