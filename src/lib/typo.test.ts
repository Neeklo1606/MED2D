import { describe, expect, it } from "vitest";
import { typo } from "./typo";

const NB = " ";

describe("typo", () => {
  it("склеивает короткий предлог со следующим словом", () => {
    expect(typo("Костюм для работы в клинике")).toBe(`Костюм для${NB}работы в${NB}клинике`);
  });
  it("число и единица не разрываются", () => {
    expect(typo("Цена 2900 ₽, 5 шт.")).toBe(`Цена 2900${NB}₽, 5${NB}шт.`);
  });
  it("короткие строки и пустые не трогает", () => {
    expect(typo("")).toBe("");
    expect(typo("в")).toBe("в");
  });
});
