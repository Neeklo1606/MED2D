import { describe, expect, it } from "vitest";
import { inCollection, itemMotto, itemTitle } from "./naming";
import { STATIC_CATALOG } from "./data";

describe("названия", () => {
  it("футболка называется по цвету", () => {
    const t = { slug: "tshirt", title: "Футболка оверсайз" };
    expect(itemTitle(t, "white")).toBe("Футболка MODUS VIVENDI");
    expect(itemTitle(t, "grey")).toBe("Футболка SAPIENTI SAT");
    expect(itemTitle(t, "blue")).toBe("Футболка MEDICA MENTE");
    expect(itemTitle(t, null)).toBe("Футболка оверсайз");
    expect(itemMotto("tshirt", "blue")).toBe("«Лечи разумом, а не лекарствами»");
    expect(itemMotto("anorak", "blue")).toBeNull();
  });
  it("в коллекции только верх, брюки, халат и докерка", () => {
    expect(STATIC_CATALOG.products.filter((p) => inCollection(p.slug)).map((p) => p.title))
      .toEqual(["Анорак SCAPULA", "Джоггеры FEMUR", "Халат оверсайз COLUMNA", "Докерка TEMPORALE"]);
  });
});
