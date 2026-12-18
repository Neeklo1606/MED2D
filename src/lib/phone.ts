/**
 * Маска российского телефона «+7 900 000-00-00» прямо при вводе.
 * 8… и 9… превращаются в +7…; номер другой страны (+375…, +998…) не трогаем.
 */
export function formatPhone(raw: string): string {
  const s = raw.trimStart();
  if (!s) return "";
  const digits = s.replace(/\D/g, "");
  const foreign = s.startsWith("+") && digits.length > 0 && digits[0] !== "7";
  if (foreign) return "+" + digits.slice(0, 15);
  let d = digits;
  // «+7 » уже стоит, а человек по привычке набрал 8 и ещё 10 цифр: эта 8 лишняя
  if (d.length >= 12 && d.startsWith("78")) d = "7" + d.slice(2);
  if (d[0] === "8") d = "7" + d.slice(1);
  else if (d[0] === "9") d = "7" + d;
  else if (d[0] !== "7") d = "7" + d;
  d = d.slice(0, 11);
  const a = d.slice(1, 4), b = d.slice(4, 7), c = d.slice(7, 9), e = d.slice(9, 11);
  let out = "+7";
  if (a) out += " " + a;
  if (b) out += " " + b;
  if (c) out += "-" + c;
  if (e) out += "-" + e;
  return out;
}

/** Позиция курсора после форматирования: столько же цифр слева, сколько было до. */
export function caretAfter(formatted: string, digitsBefore: number): number {
  if (digitsBefore <= 0) return formatted.startsWith("+7") ? Math.min(formatted.length, 2) : 0;
  let n = 0;
  for (let i = 0; i < formatted.length; i++) {
    if (/\d/.test(formatted[i])) n++;
    if (n === digitsBefore) return i + 1;
  }
  return formatted.length;
}
