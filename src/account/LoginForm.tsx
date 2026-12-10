"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { getField as t } from "@/content/registry";

export const inputCls = (err?: string) =>
  `block min-h-12 w-full rounded-[var(--radius-md)] border bg-surface px-4 text-base outline-none focus:border-ink ${err ? "border-red-600" : "border-line"}`;

async function post(url: string, body: unknown) {
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    return { status: r.status, data };
  } catch {
    return { status: 0, data: { errors: { form: "Нет соединения. Проверьте интернет и попробуйте ещё раз." } } };
  }
}

export default function LoginForm({ next = "/account" }: { next?: string }) {
  const router = useRouter();
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);

  async function sendCode(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setErrors({});
    const r = await post("/api/account/code", { email });
    setBusy(false);
    if (r.status !== 200) { setErrors(r.data.errors ?? { form: "Не удалось отправить код" }); return; }
    setDevCode(r.data.devCode ?? null);
    setCode("");
    setStep("code");
    requestAnimationFrame(() => codeRef.current?.focus());
  }

  async function login(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    const r = await post("/api/account/login", { email, code });
    if (r.status === 200) {
      router.replace(next);
      router.refresh();
      return;
    }
    setBusy(false);
    setErrors(r.data.errors ?? { form: "Не удалось войти" });
  }

  const err = (k: string) => errors[k] && <p id={`${k}-error`} className="mt-1 text-sm text-red-700">{errors[k]}</p>;

  if (step === "email") {
    return (
      <form noValidate onSubmit={sendCode} className="space-y-4">
        <div>
          <label htmlFor="acc-email" className="text-sm font-semibold">{t("account.login.email")}</label>
          <input id="acc-email" name="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="off" spellCheck={false} enterKeyHint="send"
            className={`mt-1.5 ${inputCls(errors.email)}`} value={email} onChange={(e) => setEmail(e.target.value)}
            aria-invalid={!!errors.email || undefined} aria-describedby={errors.email ? "email-error" : undefined} placeholder="name@mail.ru" />
          {err("email")}
        </div>
        {errors.form && <p role="alert" className="text-sm text-red-700">{errors.form}</p>}
        <button type="submit" disabled={busy} className="press flex min-h-12 w-full items-center justify-center rounded-full bg-accent font-semibold text-white disabled:opacity-70">
          {busy ? "Отправляем..." : t("account.login.send")}
        </button>
      </form>
    );
  }

  return (
    <form noValidate onSubmit={login} className="space-y-4">
      <p className="text-sm">{t("account.login.sent")} <strong className="break-all">{email}</strong></p>
      {devCode && (
        <div role="status" data-dev-code={devCode} className="rounded-[var(--radius-md)] border border-dashed border-accent bg-accent/5 p-4 text-sm">
          <p>{t("account.login.devNotice")}</p>
          <p className="mt-1 font-display text-2xl font-black tracking-[0.2em] text-accent">{devCode}</p>
        </div>
      )}
      <div>
        <label htmlFor="acc-code" className="text-sm font-semibold">{t("account.login.code")}</label>
        <input ref={codeRef} id="acc-code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} enterKeyHint="go"
          className={`mt-1.5 ${inputCls(errors.code)} font-display text-xl tracking-[0.3em]`} value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          aria-invalid={!!errors.code || undefined} aria-describedby={errors.code ? "code-error" : undefined} />
        {err("code")}
      </div>
      {errors.form && <p role="alert" className="text-sm text-red-700">{errors.form}</p>}
      <button type="submit" disabled={busy || code.length !== 6} className="press flex min-h-12 w-full items-center justify-center rounded-full bg-accent font-semibold text-white disabled:opacity-70">
        {busy ? "Входим..." : t("account.login.submit")}
      </button>
      <div className="flex flex-wrap justify-between gap-2 text-sm">
        <button type="button" onClick={() => sendCode()} disabled={busy} className="press min-h-11 underline underline-offset-4">{t("account.login.resend")}</button>
        <button type="button" onClick={() => { setStep("email"); setErrors({}); setDevCode(null); }} className="press min-h-11 text-muted underline underline-offset-4">{t("account.login.change")}</button>
      </div>
    </form>
  );
}
