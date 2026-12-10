"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { getField as t } from "@/content/registry";
import { inputCls } from "./LoginForm";

async function send(url: string, method: string, body?: unknown) {
  try {
    const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return { ok: r.ok, data: await r.json().catch(() => ({})) };
  } catch {
    return { ok: false, data: { errors: { form: "Нет соединения. Попробуйте ещё раз." } } };
  }
}

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="text-sm font-semibold">{label}</label>
      <div className="mt-1.5">{children}</div>
      {error && <p className="mt-1 text-sm text-red-700">{error}</p>}
    </div>
  );
}

export function ProfileForm({ initial }: { initial: { name: string; phone: string } }) {
  const [f, setF] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setState("saving");
    const r = await send("/api/account/profile", "POST", f);
    if (r.ok) { setErrors({}); setState("saved"); return; }
    setErrors(r.data.errors ?? { form: "Не удалось сохранить" });
    setState("idle");
  }

  const set = (k: "name" | "phone", v: string) => { setF((x) => ({ ...x, [k]: v })); setState("idle"); };
  return (
    <form noValidate onSubmit={save} className="space-y-4">
      <Field id="p-name" label={t("account.profile.name")} error={errors.name}>
        <input id="p-name" autoComplete="name" className={inputCls(errors.name)} value={f.name} onChange={(e) => set("name", e.target.value)} />
      </Field>
      <Field id="p-phone" label={t("account.profile.phone")} error={errors.phone}>
        <input id="p-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="+7 900 000-00-00" className={inputCls(errors.phone)} value={f.phone} onChange={(e) => set("phone", e.target.value)} />
      </Field>
      {errors.form && <p role="alert" className="text-sm text-red-700">{errors.form}</p>}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={state === "saving"} className="press inline-flex min-h-12 items-center rounded-full bg-ink px-6 font-semibold text-white disabled:opacity-70">{t("account.profile.save")}</button>
        {state === "saved" && <span role="status" className="text-sm font-semibold text-accent">{t("account.profile.saved")}</span>}
      </div>
    </form>
  );
}

interface Address { id: number; label: string | null; city: string; address: string }

export function Addresses({ items }: { items: Address[] }) {
  const router = useRouter();
  const [f, setF] = useState({ label: "", city: "", address: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(items.length === 0);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await send("/api/account/addresses", "POST", f);
    setBusy(false);
    if (!r.ok) { setErrors(r.data.errors ?? { form: "Не удалось сохранить" }); return; }
    setErrors({});
    setF({ label: "", city: "", address: "" });
    setOpen(false);
    router.refresh();
  }

  async function remove(id: number) {
    const r = await send(`/api/account/addresses?id=${id}`, "DELETE");
    if (r.ok) router.refresh();
  }

  return (
    <div>
      {items.length === 0 ? <p className="text-sm text-muted">{t("account.addresses.empty")}</p> : (
        <ul className="divide-y divide-line">
          {items.map((a) => (
            <li key={a.id} className="flex items-start justify-between gap-3 py-3 first:pt-0" data-address>
              <div className="min-w-0 text-sm">
                {a.label && <p className="font-semibold">{a.label}</p>}
                <p className="break-words">{a.city}, {a.address}</p>
              </div>
              <button type="button" onClick={() => remove(a.id)} className="press min-h-11 shrink-0 px-2 text-sm text-muted underline underline-offset-4">{t("account.addresses.remove")}</button>
            </li>
          ))}
        </ul>
      )}
      {open ? (
        <form noValidate onSubmit={add} className="mt-4 space-y-4 border-t border-line pt-4">
          <Field id="a-label" label={t("account.addresses.label")} error={errors.label}>
            <input id="a-label" className={inputCls(errors.label)} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} />
          </Field>
          <Field id="a-city" label={t("account.addresses.city")} error={errors.city}>
            <input id="a-city" autoComplete="address-level2" className={inputCls(errors.city)} value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} />
          </Field>
          <Field id="a-address" label={t("account.addresses.address")} error={errors.address}>
            <input id="a-address" autoComplete="street-address" className={inputCls(errors.address)} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
          </Field>
          {errors.form && <p role="alert" className="text-sm text-red-700">{errors.form}</p>}
          <button type="submit" disabled={busy} className="press inline-flex min-h-12 items-center rounded-full bg-ink px-6 font-semibold text-white disabled:opacity-70">{t("account.addresses.add")}</button>
        </form>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="press mt-4 inline-flex min-h-11 items-center rounded-full border border-ink px-5 text-sm font-semibold">+ {t("account.addresses.add")}</button>
      )}
    </div>
  );
}

export function LogoutButton({ className = "" }: { className?: string }) {
  const router = useRouter();
  async function out() {
    await send("/api/account/logout", "POST");
    router.replace("/account/login");
    router.refresh();
  }
  return <button type="button" onClick={out} className={`press ${className}`}>{t("account.nav.logout")}</button>;
}
