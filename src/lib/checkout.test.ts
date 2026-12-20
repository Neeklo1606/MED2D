import { describe, expect, it } from "vitest";
import { checkoutSchema, fieldErrors } from "./checkout";

const base = { name: "Анна", phone: "+7 900 000-00-00", email: "a@b.ru", city: "Москва", consentPd: true, items: [{ slug: "anorak", color: "navy", size: "M", qty: 1 }] };
const errors = (v: object) => { const r = checkoutSchema.safeParse(v); return r.success ? {} : fieldErrors(r.error); };

describe("checkout schema: delivery methods", () => {
  it("self pickup needs no address", () => expect(errors({ ...base, deliveryMethod: "self" })).toEqual({}));
  it("courier needs an address", () => expect(errors({ ...base, deliveryMethod: "city" })).toEqual({ address: "Укажите адрес или пункт выдачи" }));
  it("CDEK pickup needs a pickup point", () => {
    expect(errors({ ...base, deliveryMethod: "pickup" })).toEqual({ pvzCode: "Выберите пункт выдачи" });
    expect(errors({ ...base, deliveryMethod: "pickup", pvzCode: "MSK1" })).toEqual({});
  });
  it("address error is reported together with other field errors", () => {
    expect(Object.keys(errors({ ...base, name: "", deliveryMethod: "manual" }))).toEqual(["name", "address"]);
  });
  it("payment method is optional and limited to card / sbp", () => {
    expect(errors({ ...base, deliveryMethod: "self", paymentMethod: "sbp" })).toEqual({});
    expect(errors({ ...base, deliveryMethod: "self", paymentMethod: "cash" })).toHaveProperty("paymentMethod");
  });
});

describe("адрес проверяется сразу", () => {
  it("ошибка адреса приходит вместе с ошибками других полей", () => {
    const e = errors({ name: "", deliveryMethod: "courier", address: "" });
    expect(e.name).toBeTruthy();
    expect(e.address).toBeTruthy();
  });
});

describe("сообщения об ошибках на русском, цена клиента не принимается", () => {
  it("количество, способ оплаты и пустая корзина", () => {
    expect(errors({ ...base, deliveryMethod: "self", items: [{ ...base.items[0], qty: 21 }] }).items).toBe("Не больше 20 шт. одной позиции");
    expect(errors({ ...base, deliveryMethod: "self", paymentMethod: "cash" }).paymentMethod).toBe("Выберите способ оплаты");
    expect(errors({ ...base, deliveryMethod: "self", items: [] }).items).toBe("Корзина пуста");
  });
  it("honeypot проходит схему (отказ без подробностей даёт сервер), лишние поля цены отбрасываются", () => {
    expect(errors({ ...base, deliveryMethod: "self", website: "spam" })).toEqual({});
    const r = checkoutSchema.parse({ ...base, deliveryMethod: "self", totalKop: 1, items: [{ ...base.items[0], priceKop: 1 }] });
    expect(r).not.toHaveProperty("totalKop");
    expect(r.items[0]).not.toHaveProperty("priceKop");
  });
  it("номер попытки: необязателен, но только безопасные символы", () => {
    expect(errors({ ...base, deliveryMethod: "self" })).toEqual({});
    expect(errors({ ...base, deliveryMethod: "self", requestId: "a".repeat(40) })).toEqual({});
    expect(errors({ ...base, deliveryMethod: "self", requestId: "../x" })).toHaveProperty("requestId");
  });
});
