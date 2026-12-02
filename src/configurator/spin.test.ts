import { describe, expect, it } from "vitest";
import { spinKey } from "./spin";

const look = (slots: Record<string, { slug: string; color: string } | undefined>) =>
  ({ gender: "f", slots: Object.fromEntries(Object.entries(slots).map(([k, w]) => [k, w && { ...w, size: null }])) }) as never;

describe("ключ 360° образа", () => {
  it("верх, брюки и халат -> id слоёв", () => {
    expect(spinKey(look({ top: { slug: "anorak", color: "navy" }, bottom: { slug: "joggers", color: "pink" } }))).toBe("anorak_navy.joggers_pink");
    expect(spinKey(look({ top: { slug: "tshirt", color: "white" }, coat: { slug: "halat", color: "white" } }))).toBe("tshirt_white.none.halat");
    expect(spinKey(look({ top: { slug: "anorak", color: "darkgreen" }, bottom: { slug: "joggers", color: "darkgreen" } }))).toBe("anorak_green.joggers_green");
  });
  it("вещь без фото-слоя или пустой образ -> нет 360°", () => {
    expect(spinKey(look({ top: { slug: "tshirt", color: "black" } }))).toBeNull();
    expect(spinKey(look({}))).toBeNull();
  });
});
