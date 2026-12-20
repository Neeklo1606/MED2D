import { describe, expect, it } from "vitest";
import {
  emailLeadManager, emailLoginCode, emailOrderManager, emailOrderReceived, emailOrderStatus, parseStatusCallback, telegramLeadText, telegramOrderText, telegramStatusKeyboard,
  type OrderSummary,
} from "./templates";

const order: OrderSummary = {
  orderId: 7, number: "MF-00007", token: "tok_abcdefghijklmnopqrstuv", totalKop: 620000, itemsTotalKop: 620000, deliveryKop: null, delivery: "Пункт выдачи СДЭК",
  name: "Анна <script>", city: "Казань", address: "ул. Баумана, 1", comment: "Позвонить после 18:00",
  items: [{ title: "Медицинский верх", color: "розовый", size: "M", qty: 1, priceKop: 320000 }, { title: "Медицинские брюки", color: "розовый", size: "M", qty: 1, priceKop: 300000 }],
};

describe("telegram", () => {
  it("renders an order summary with escaped HTML and no contacts by default", () => {
    const text = telegramOrderText(order, { appUrl: "https://med.neeklo.ru" });
    expect(text).toContain("<b>Новая заявка MF-00007</b>");
    expect(text).toMatch(/6\s200 ₽/u);
    expect(text).toContain("Медицинский верх, розовый, M × 1");
    expect(text).toContain("Анна &lt;script&gt;");
    expect(text).toContain("/admin/orders/7");
    expect(text).not.toContain("Телефон");
    expect(text).not.toMatch(/\n{3,}/);
  });
  it("adds status buttons that round-trip through callback data", () => {
    const kb = telegramStatusKeyboard(7)!;
    const labels = kb.inline_keyboard.map((row) => row.map((b) => b.text));
    expect(labels).toEqual([["В работу", "Связались", "Подтвердить"], ["Отправлен", "Отменить"]]);
    for (const b of kb.inline_keyboard.flat()) expect(parseStatusCallback(b.callback_data)?.orderId).toBe(7);
    expect(kb.inline_keyboard.flat().map((b) => parseStatusCallback(b.callback_data)?.status)).toEqual(["in_progress", "contacted", "confirmed", "shipped", "cancelled"]);
  });
  it("rejects unknown callback data", () => {
    expect(parseStatusCallback("st:7:refunded")).toBeNull();
    expect(parseStatusCallback("st:x:confirmed")).toBeNull();
    expect(parseStatusCallback(42)).toBeNull();
  });
  it("renders a team lead", () => {
    const text = telegramLeadText({ leadId: 3, kind: "team", data: { organisation: "ГКБ 1", quantity: "20", colors: "синий, белый", comment: "" } });
    expect(text).toContain("Заказ на отделение №3");
    expect(text).toContain("Количество: 20");
    expect(text).not.toContain("Комментарий");
  });
});

describe("email templates", () => {
  const app = "https://med.neeklo.ru";
  it("customer and manager emails are Russian, branded, without long dashes", () => {
    const mails = [
      emailOrderReceived(order, app), emailOrderManager({ ...order, phone: "+79000000000", email: "a@b.ru" }, app),
      emailOrderStatus({ number: "MF-00007", status: "shipped", name: "Анна" }, app)!, emailLeadManager({ kind: "team", data: { organisation: "ГКБ 1" } }, app), emailLoginCode("123456", app),
    ];
    for (const m of mails) {
      expect(m.html).toContain("MEDFORM");
      expect(m.html).toContain("#0646b0");
      expect(m.subject + m.html + m.text).not.toContain("—");
    }
    expect(mails[0].html).toContain(`${app}/order/${order.token}`);
    expect(mails[1].text).toContain("+79000000000");
    expect(mails[2].subject).toContain("отправлена");
    expect(mails[4].text).toContain("123456");
  });
  it("skips status emails customers do not need", () => {
    expect(emailOrderStatus({ number: "MF-1", status: "in_progress" }, app)).toBeNull();
  });
  it("письмо «отправлен»: трек-номер и ссылка на заказ; в других статусах трека нет", () => {
    const m = emailOrderStatus({ number: "MF-1", token: "t".repeat(32), status: "shipped", tracking: "1234567890" }, app)!;
    expect(m.html).toContain("1234567890");
    expect(m.text).toContain("Трек-номер: 1234567890");
    expect(m.html).toContain(`${app}/order/${"t".repeat(32)}`);
    expect(emailOrderStatus({ number: "MF-1", status: "confirmed", tracking: "1234567890" }, app)!.html).not.toContain("1234567890");
  });
});
