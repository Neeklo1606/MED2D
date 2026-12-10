import { describe, expect, it } from "vitest";
import { legalDocs } from "./legal";
import { llmsFullTxt } from "./llms";
import { mergeSeller, ogrnLabel, requisiteRows, SELLER, TBD } from "./seller";

const filledSettings = {
  contacts: { phones: ["", "+7 900 123-45-67"], email: "shop@example.ru", address: "Москва, ул. Ленина, 1", hours: "Пн-сб, 9:00-18:00" },
  socials: { telegram: "https://t.me/medform", whatsapp: "", vk: "vk.com/medform", max: "", instagram: "https://instagram.com/medform" },
  "seller.requisites": {
    pending: false, name: "ИП Иванов Иван Иванович", inn: "123456789012", ogrn: "312345678901234", kpp: "",
    legalAddress: "Москва, ул. Пушкина, 2", bank: "АО Банк", bik: "044525000", account: "40802810000000000001", corrAccount: "30101810000000000000",
  },
};

describe("mergeSeller", () => {
  it("без настроек возвращает запасные значения", () => {
    const s = mergeSeller(SELLER, null);
    expect(s).toEqual({ ...SELLER, sameAs: [], requisitesPending: true });
  });

  it("пустые поля настроек не затирают запасные значения", () => {
    const s = mergeSeller(SELLER, {
      contacts: { phones: [], email: "", address: " ", hours: "" },
      socials: {},
      "seller.requisites": { pending: true, name: "", inn: "", ogrn: "", kpp: "", legalAddress: "", bank: "", bik: "", account: "", corrAccount: "" },
    });
    expect(s.shortName).toBe(SELLER.shortName);
    expect(s.inn).toBe(TBD);
    expect(s.hours).toBe(SELLER.hours);
    expect(s.pickupAddress).toBe(SELLER.pickupAddress);
    expect(s.requisitesPending).toBe(true);
  });

  it("заполненные настройки перекрывают SELLER", () => {
    const s = mergeSeller(SELLER, filledSettings);
    expect(s.shortName).toBe("ИП Иванов Иван Иванович");
    expect(s.fullName).toBe("Иванов Иван Иванович");
    expect(s.kind).toBe(SELLER.kind);
    expect(s.inn).toBe("123456789012");
    expect(s.ogrnip).toBe("312345678901234");
    expect(s.legalAddress).toBe("Москва, ул. Пушкина, 2");
    expect(s.postalAddress).toBe("Москва, ул. Ленина, 1");
    expect(s.pickupAddress).toBe("Москва, ул. Ленина, 1");
    expect(s.phone).toBe("+7 900 123-45-67");
    expect(s.email).toBe("shop@example.ru");
    expect(s.hours).toBe("Пн-сб, 9:00-18:00");
    expect(s.bank).toEqual({ name: "АО Банк", bik: "044525000", account: "40802810000000000001", corrAccount: "30101810000000000000" });
    expect(s.sameAs).toEqual(["https://t.me/medform", "https://instagram.com/medform"]);
    expect(s.requisitesPending).toBe(false);
    expect(s.city).toBe(SELLER.city);
    expect(s.brand).toBe(SELLER.brand);
  });

  it("ФИО без «ИП» получает префикс, ООО остаётся как есть", () => {
    expect(mergeSeller(SELLER, { "seller.requisites": { name: "Петров Пётр" } }).shortName).toBe("ИП Петров Пётр");
    const llc = mergeSeller(SELLER, { "seller.requisites": { name: "ООО «Медформ»", ogrn: "1234567890123", kpp: "770101001" } });
    expect(llc.shortName).toBe("ООО «Медформ»");
    expect(ogrnLabel(llc)).toBe("ОГРН");
    expect(requisiteRows(llc)).toContainEqual(["КПП", "770101001"]);
  });

  it("пометка «реквизиты уточняются» остаётся, пока нет ИНН", () => {
    expect(mergeSeller(SELLER, { "seller.requisites": { pending: false } }).requisitesPending).toBe(true);
  });

  it("тексты и реквизиты собираются из переданного продавца", () => {
    const s = mergeSeller(SELLER, filledSettings);
    expect(requisiteRows(s)).toContainEqual(["ИНН", "123456789012"]);
    expect(requisiteRows(s).some(([k]) => k === "КПП")).toBe(false);
    const offer = legalDocs(s).find((d) => d.slug === "offer")!;
    expect(JSON.stringify(offer)).toContain("ИП Иванов Иван Иванович");
    expect(llmsFullTxt(s)).toContain("- ИНН: 123456789012");
    expect(requisiteRows()).toContainEqual(["ИНН", TBD]);
  });
});
