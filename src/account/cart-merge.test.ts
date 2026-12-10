import { describe, expect, it } from "vitest";
import { mergeCart } from "./cart-merge";

describe("mergeCart (repeat order)", () => {
  it("adds new lines and sums equal ones, capped at 20", () => {
    const cart = [{ slug: "anorak", color: "pink", size: "M", qty: 1 }];
    const out = mergeCart(cart, [
      { slug: "anorak", color: "pink", size: "M", qty: 2 },
      { slug: "joggers", color: "pink", size: "M", qty: 1 },
      { slug: "cap", color: "navy", size: null, qty: 30 },
    ]);
    expect(out).toEqual([
      { slug: "anorak", color: "pink", size: "M", qty: 3 },
      { slug: "joggers", color: "pink", size: "M", qty: 1 },
      { slug: "cap", color: "navy", size: null, qty: 20 },
    ]);
    expect(cart[0].qty).toBe(1);
  });
});
