/** Значок поворота на 360°. */
export function IconSpin({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
      <path d="M20 12c0 2.2-3.6 4-8 4s-8-1.8-8-4 3.6-4 8-4c1.6 0 3 .2 4.2.6" /><path d="M14 6.5l2.6 2.1-2.1 2.6" />
    </svg>
  );
}
