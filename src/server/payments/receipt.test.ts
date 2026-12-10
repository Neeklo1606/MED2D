import { describe, expect, it } from "vitest";
import { buildReceipt, receiptOptionsFromEnv, receiptPhone, type PaymentOrder } from "./receipt";
import { paymentBody } from "./yookassa";

const order: PaymentOrder = {
  number: "MF-00012", token: "t".repeat(32), totalKop: 6_000_00 + 3_200_00 + 350_00, deliveryKop: 350_00, deliveryLabel: "Пункт выдачи СДЭК",
  customer: { name: "Анна", email: "anna@example.com", phone: "8 (900) 123-45-67" },
  items: [{ title: "Медицинские брюки, синий, M", qty: 2, priceKop: 3_000_00 }, { title: "Медицинский верх, синий, M", qty: 1, priceKop: 3_200_00 }],
};

describe("receipt 54-FZ", () => {
  it("builds items with VAT code, payment subject and delivery as a service", () => {
    const r = buildReceipt(order, { vatCode: 1 });
    expect(r.items).toHaveLength(3);
    expect(r.items[0]).toMatchObject({ description: "Медицинские брюки, синий, M", quantity: 2, amount: { value: "3000.00", currency: "RUB" }, vat_code: 1, payment_mode: "full_payment", payment_subject: "commodity" });
    expect(r.items[2]).toMatchObject({ description: "Доставка: Пункт выдачи СДЭК", quantity: 1, amount: { value: "350.00" }, payment_subject: "service" });
    expect(r.customer).toEqual({ full_name: "Анна", email: "anna@example.com", phone: "79001234567" });
    expect(r).not.toHaveProperty("tax_system_code");
  });

  it("sum of items equals amount of payment", () => {
    const body = paymentBody(order, { appUrl: "https://med.neeklo.ru/", receipt: { vatCode: 4, taxSystemCode: 2 } });
    const sum = body.receipt.items.reduce((s, i) => s + Number(i.amount.value) * 100 * i.quantity, 0);
    expect(Math.round(sum)).toBe(order.totalKop);
    expect(body.amount).toEqual({ value: "9550.00", currency: "RUB" });
    expect(body.receipt.tax_system_code).toBe(2);
    expect(body.receipt.items.every((i) => i.vat_code === 4)).toBe(true);
    expect(body.confirmation).toEqual({ type: "redirect", return_url: `https://med.neeklo.ru/order/${order.token}?payment=return` });
    expect(body.capture).toBe(true);
    expect(body.metadata).toEqual({ order_number: "MF-00012", order_token: order.token });
  });

  it("free delivery is not a receipt line; mismatched total throws", () => {
    expect(buildReceipt({ ...order, deliveryKop: 0, totalKop: 9_200_00 }, { vatCode: 1 }).items).toHaveLength(2);
    expect(() => buildReceipt({ ...order, totalKop: 1 }, { vatCode: 1 })).toThrow(/sum/);
  });

  it("payment method: card or SBP", () => {
    const cfg = { appUrl: "https://x", receipt: { vatCode: 1 } };
    expect(paymentBody({ ...order, method: "sbp" }, cfg).payment_method_data).toEqual({ type: "sbp" });
    expect(paymentBody({ ...order, method: "card" }, cfg).payment_method_data).toEqual({ type: "bank_card" });
  });

  it("FFD 1.2 adds measure; env parsing with defaults", () => {
    expect(buildReceipt(order, { vatCode: 1, ffd12: true }).items[0]).toHaveProperty("measure", "piece");
    expect(receiptOptionsFromEnv({} as NodeJS.ProcessEnv)).toEqual({ vatCode: 1, taxSystemCode: undefined, ffd12: false });
    expect(receiptOptionsFromEnv({ YOOKASSA_VAT_CODE: "4", YOOKASSA_TAX_SYSTEM_CODE: "3", YOOKASSA_FFD: "1.2" } as unknown as NodeJS.ProcessEnv)).toEqual({ vatCode: 4, taxSystemCode: 3, ffd12: true });
    expect(receiptOptionsFromEnv({ YOOKASSA_VAT_CODE: "99" } as unknown as NodeJS.ProcessEnv).vatCode).toBe(1);
  });

  it("phone normalisation", () => {
    expect(receiptPhone("+7 900 000-00-00")).toBe("79000000000");
    expect(receiptPhone("9000000000")).toBe("79000000000");
    expect(receiptPhone("123")).toBeUndefined();
  });
});
