/**
 * Чек 54-ФЗ для ЮKassa (объект receipt в POST /v3/payments).
 * https://yookassa.ru/developers/payment-acceptance/receipts/54fz/yoomoney/parameters-values
 */

export interface PaymentOrderItem { title: string; qty: number; priceKop: number }

export interface PaymentOrder {
  number: string;
  token: string;
  totalKop: number;
  deliveryKop: number | null;
  deliveryLabel: string;
  customer: { name: string; email: string; phone: string };
  items: PaymentOrderItem[];
  method?: "card" | "sbp";
}

export interface ReceiptOptions {
  /** Ставка НДС: 1 без НДС, 2 0%, 3 10%, 4 20%, 5 10/110, 6 20/120, 7 5%, 8 7%, 9 5/105, 10 7/107 */
  vatCode: number;
  /** Система налогообложения 1-6; не передаётся, если в кабинете ЮKassa одна система */
  taxSystemCode?: number;
  /** ФФД 1.2: добавляет единицу измерения */
  ffd12?: boolean;
}

export const money = (kop: number) => ({ value: (kop / 100).toFixed(2), currency: "RUB" as const });

/** Телефон в формате ЮKassa: только цифры, Россия с 7. */
export function receiptPhone(raw: string): string | undefined {
  let d = raw.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("8")) d = `7${d.slice(1)}`;
  if (d.length === 10) d = `7${d}`;
  return d.length >= 11 && d.length <= 15 ? d : undefined;
}

export function buildReceipt(o: PaymentOrder, opt: ReceiptOptions) {
  if (!o.items.length) throw new Error("receipt: no items");
  const items = o.items.map((i) => {
    if (!Number.isInteger(i.qty) || i.qty < 1 || !Number.isInteger(i.priceKop) || i.priceKop < 0) throw new Error(`receipt: bad item ${i.title}`);
    return {
      description: i.title.slice(0, 128),
      quantity: i.qty,
      amount: money(i.priceKop),
      vat_code: opt.vatCode,
      payment_mode: "full_payment",
      payment_subject: "commodity",
      ...(opt.ffd12 ? { measure: "piece" } : {}),
    };
  });
  if (o.deliveryKop && o.deliveryKop > 0) {
    items.push({
      description: `Доставка: ${o.deliveryLabel}`.slice(0, 128),
      quantity: 1,
      amount: money(o.deliveryKop),
      vat_code: opt.vatCode,
      payment_mode: "full_payment",
      payment_subject: "service",
      ...(opt.ffd12 ? { measure: "piece" } : {}),
    });
  }
  const sum = o.items.reduce((s, i) => s + i.priceKop * i.qty, 0) + (o.deliveryKop ?? 0);
  if (sum !== o.totalKop) throw new Error(`receipt: items sum ${sum} != total ${o.totalKop}`);
  const phone = receiptPhone(o.customer.phone);
  const customer = { full_name: o.customer.name.slice(0, 256), ...(o.customer.email ? { email: o.customer.email } : {}), ...(phone ? { phone } : {}) };
  if (!customer.email && !customer.phone) throw new Error("receipt: email or phone required");
  return { customer, items, ...(opt.taxSystemCode ? { tax_system_code: opt.taxSystemCode } : {}) };
}

export function receiptOptionsFromEnv(env: NodeJS.ProcessEnv = process.env): ReceiptOptions {
  const vat = Number(env.YOOKASSA_VAT_CODE ?? 1);
  const tax = Number(env.YOOKASSA_TAX_SYSTEM_CODE ?? 0);
  return {
    vatCode: Number.isInteger(vat) && vat >= 1 && vat <= 12 ? vat : 1,
    taxSystemCode: Number.isInteger(tax) && tax >= 1 && tax <= 6 ? tax : undefined,
    ffd12: env.YOOKASSA_FFD === "1.2",
  };
}
