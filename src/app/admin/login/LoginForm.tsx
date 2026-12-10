"use client";
import { useState } from "react";
import { btn, input, Notice } from "../_ui/ui";

export default function LoginForm({ next }: { next: string }) {
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const post = async (url: string, body: unknown) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = (await r.json().catch(() => ({}))) as { error?: string; devCode?: string };
      if (!r.ok) setError(j.error ?? "Ошибка. Попробуйте ещё раз.");
      return r.ok ? j : null;
    } catch {
      setError("Нет связи с сервером");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const request = async (e: React.FormEvent) => {
    e.preventDefault();
    const j = await post("/api/admin/auth/request", { email });
    if (!j) return;
    setDevCode(j.devCode ?? null);
    setStep("code");
  };

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    const j = await post("/api/admin/auth/verify", { email, code });
    if (j) window.location.assign(next);
  };

  if (step === "email") {
    return (
      <form onSubmit={request} className="mt-5 space-y-3">
        <label className="block">
          <span className="mb-1 block text-[13px] text-muted">Email</span>
          <input className={input} type="email" name="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="manager@example.ru" />
        </label>
        {error && <Notice tone="error">{error}</Notice>}
        <button className={`${btn.primary} w-full`} disabled={busy}>{busy ? "Отправляю..." : "Получить код"}</button>
      </form>
    );
  }
  return (
    <form onSubmit={verify} className="mt-5 space-y-3">
      <Notice>Если {email} есть в списке админов, код уже в почте.</Notice>
      {devCode && <p className="rounded-[var(--radius-sm)] bg-[#fff4d6] px-3 py-2 text-sm text-[#7a5a00]" data-dev-code={devCode}>Почта не настроена, режим разработки. Код: <b className="tabular-nums">{devCode}</b></p>}
      <label className="block">
        <span className="mb-1 block text-[13px] text-muted">Код из письма</span>
        <input className={`${input} text-center text-xl tracking-[0.4em] tabular-nums`} name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      <button className={`${btn.primary} w-full`} disabled={busy}>{busy ? "Проверяю..." : "Войти"}</button>
      <button type="button" className={`${btn.ghost} w-full`} onClick={() => { setStep("email"); setCode(""); setError(null); }}>Другой email или новый код</button>
    </form>
  );
}
