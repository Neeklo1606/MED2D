"use client";
import { useEffect, useRef } from "react";
import { getField as t } from "@/content/registry";
import QuestionForm from "@/site/QuestionForm";

/** Вопрос по товару без цены или без наличия: заявка уходит менеджеру вместо тупика «нельзя добавить в корзину». */
export default function AskDialog({ title, message, onClose }: { title: string; message: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  const close = () => ref.current?.close();
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="ask-title" data-ask
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}
      className="fade-up m-auto max-h-[calc(100dvh-24px)] w-[min(calc(100vw-24px),460px)] overflow-y-auto overscroll-contain rounded-[var(--radius-lg)] bg-surface p-0 text-ink backdrop:bg-black/45">
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 id="ask-title" className="pt-2 font-display text-base uppercase leading-tight">{title}</h2>
          <button type="button" onClick={close} aria-label={t("product.ask.close")} className="-mr-2 -mt-1 grid size-11 shrink-0 place-items-center rounded-full hover:bg-bg">
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <p className="mt-2 text-sm leading-snug text-muted">{t("product.ask.lead")}</p>
        <QuestionForm idPrefix="ask" message={message} submitLabel={t("product.ask.submit")} />
      </div>
    </dialog>
  );
}
