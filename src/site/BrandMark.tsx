/**
 * Фирменный знак за моделью (из макета): две сцепленные дуги «n» и «u», вторая = первая, повёрнутая на 180°.
 * Пропорции 690 × 395, мягкий серый градиент. По центру родителя; ширину задаёт className.
 */
export default function BrandMark({ className = "" }: { className?: string }) {
  const piece = "M0,395V190A190,190 0 0 1 190,0H495V190H195V100H190A85,85 0 0 0 105,185V395Z";
  return (
    <svg viewBox="0 0 690 395" aria-hidden className={`mark-in pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 ${className}`}>
      <defs>
        <linearGradient id="bm-a" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#000" stopOpacity="0.075" /><stop offset="1" stopColor="#000" stopOpacity="0.035" /></linearGradient>
        <linearGradient id="bm-b" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#000" stopOpacity="0.02" /><stop offset="1" stopColor="#000" stopOpacity="0.065" /></linearGradient>
      </defs>
      <path d={piece} fill="url(#bm-a)" />
      <path d={piece} fill="url(#bm-b)" transform="rotate(180 345 197.5)" />
    </svg>
  );
}
