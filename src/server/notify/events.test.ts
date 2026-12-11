import { describe, expect, it } from "vitest";
import { outboxRows } from "./events";
import { emailManagerStatus, telegramManagerStatusText, telegramTestText } from "./templates";

const order = { orderId: 5, number: "MF-00005", token: "t".repeat(32), name: "Анна", email: "anna@example.com", totalKop: 640_000 };

describe("outbox rows", () => {
  it("new order: Telegram without contacts, manager and customer emails", () => {
    const rows = outboxRows("order.created", { order: { ...order, phone: "+79000000000" }, showContacts: false });
    expect(rows.map((r) => `${r.channel}:${r.payload.to ?? ""}`)).toEqual(["telegram:", "email:manager", "email:customer"]);
    expect((rows[0].payload.order as { phone?: string }).phone).toBeUndefined();
  });
  it("payment by provider: customer email plus manager Telegram and email", () => {
    const rows = outboxRows("order.status", { ...order, status: "paid", manager: true });
    expect(rows.map((r) => `${r.channel}:${r.payload.to}`)).toEqual(["email:customer", "telegram:manager", "email:manager"]);
    expect(rows[1].payload.order).toMatchObject({ number: "MF-00005", status: "paid", totalKop: 640_000 });
  });
  it("status set by a manager: only the customer is notified, and only for customer statuses", () => {
    expect(outboxRows("order.status", { ...order, status: "paid" }).map((r) => r.channel)).toEqual(["email"]);
    expect(outboxRows("order.status", { ...order, status: "in_progress" })).toEqual([]);
    expect(outboxRows("order.status", { ...order, status: "contacted", manager: true })).toEqual([]);
    expect(outboxRows("order.status", { ...order, status: "shipped", email: "" })).toEqual([]);
  });
  it("test message from settings goes to both channels", () => {
    expect(outboxRows("notify.test", { by: "owner@medform.test" }).map((r) => `${r.channel}:${r.payload.kind}`)).toEqual(["telegram:notify.test", "email:notify.test"]);
  });
});

describe("manager status templates", () => {
  it("telegram text with sum and admin link, html-escaped", () => {
    const text = telegramManagerStatusText({ orderId: 5, number: "MF-<5>", status: "paid", totalKop: 640_000 }, "https://med.neeklo.ru");
    expect(text).toContain("<b>Заказ MF-&lt;5&gt;: оплачена</b>");
    expect(text).toMatch(/6\s400 ₽/u);
    expect(text).toContain("https://med.neeklo.ru/admin/orders/5");
    expect(telegramTestText("a<b")).toContain("a&lt;b");
  });
  it("manager email for refund", () => {
    const m = emailManagerStatus({ orderId: 5, number: "MF-00005", status: "refunded", totalKop: 640_000 }, "https://x");
    expect(m.subject).toBe("MEDFORM: заказ MF-00005, возврат");
    expect(m.html).toContain("/admin/orders/5");
  });
});
