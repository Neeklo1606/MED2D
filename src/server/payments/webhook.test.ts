import { describe, expect, it, vi } from "vitest";
import { handleYookassaNotification, type OrderStatus, type PayableOrder, type PaymentRepo } from "./webhook";
import { createYookassa, ipInRanges, type RemotePayment } from "./yookassa";

/** Хранилище в памяти с той же семантикой, что условный UPDATE в Postgres. */
function memoryRepo(orders: PayableOrder[]) {
  const events: { orderId: number; status: OrderStatus; actor: string }[] = [];
  const notified: string[] = [];
  const paymentStatus = new Map<number, string>();
  const repo: PaymentRepo = {
    async findByPayment(id, token) { return orders.find((o) => o.paymentId === id || (token && o.token === token)) ?? null; },
    async transition(orderId, from, to, patch, actor) {
      const o = orders.find((x) => x.id === orderId)!;
      if (!from.includes(o.status)) return false;
      o.status = to; o.paymentId = patch.paymentId; paymentStatus.set(orderId, patch.paymentStatus);
      events.push({ orderId, status: to, actor });
      return true;
    },
    async setPaymentStatus(orderId, s) { paymentStatus.set(orderId, s); },
    async notify(o, kind) { notified.push(`${o.number}:${kind}`); },
  };
  return { repo, events, notified, paymentStatus };
}

const PID = "2d6f8a4b-000f-5000-9000-1b2c3d4e5f60";
const order = (): PayableOrder => ({ id: 1, number: "MF-00001", token: "a".repeat(32), status: "awaiting_payment", totalKop: 640_000, paymentId: PID });
const remote = (p: Partial<RemotePayment> = {}): RemotePayment => ({ id: PID, status: "succeeded", paid: true, amountKop: 640_000, refundedKop: 0, metadata: { order_token: "a".repeat(32) }, ...p });
const note = (event = "payment.succeeded", object: object = { id: PID, status: "succeeded" }) => ({ type: "notification", event, object });

describe("yookassa webhook", () => {
  it("marks order paid once: repeated notifications are idempotent", async () => {
    const o = order();
    const m = memoryRepo([o]);
    const fetchPayment = vi.fn(async () => remote());
    const r1 = await handleYookassaNotification(note(), { repo: m.repo, fetchPayment });
    const r2 = await handleYookassaNotification(note(), { repo: m.repo, fetchPayment });
    const r3 = await handleYookassaNotification(note(), { repo: m.repo, fetchPayment });
    expect([r1.result, r2.result, r3.result]).toEqual(["paid", "already", "already"]);
    expect([r1.status, r2.status, r3.status]).toEqual([200, 200, 200]);
    expect(o.status).toBe("paid");
    expect(m.events).toEqual([{ orderId: 1, status: "paid", actor: "yookassa" }]);
    expect(m.notified).toEqual(["MF-00001:paid"]);
    expect(fetchPayment).toHaveBeenCalledWith(PID);
  });

  it("trusts the API, not the notification body", async () => {
    const m = memoryRepo([order()]);
    const r = await handleYookassaNotification(note("payment.succeeded", { id: PID, status: "succeeded" }), { repo: m.repo, fetchPayment: async () => remote({ status: "pending", paid: false }) });
    expect(r.result).toBe("pending");
    expect(m.events).toHaveLength(0);
  });

  it("amount mismatch does not mark paid", async () => {
    const m = memoryRepo([order()]);
    const r = await handleYookassaNotification(note(), { repo: m.repo, fetchPayment: async () => remote({ amountKop: 100 }) });
    expect(r.result).toBe("amount_mismatch");
    expect(m.events).toHaveLength(0);
    expect(m.paymentStatus.get(1)).toBe("amount_mismatch");
  });

  it("canceled payment keeps the order, cancelled order is never paid", async () => {
    const m = memoryRepo([order()]);
    expect((await handleYookassaNotification(note("payment.canceled"), { repo: m.repo, fetchPayment: async () => remote({ status: "canceled", paid: false }) })).result).toBe("canceled");
    const c = { ...order(), status: "cancelled" as const };
    const m2 = memoryRepo([c]);
    expect((await handleYookassaNotification(note(), { repo: m2.repo, fetchPayment: async () => remote() })).result).toBe("extra_payment");
    expect(c.status).toBe("cancelled");
    expect(m2.notified).toEqual(["MF-00001:payment_problem"]);
  });

  it("refund moves paid -> refunded once", async () => {
    const o = { ...order(), status: "paid" as const };
    const m = memoryRepo([o]);
    const deps = { repo: m.repo, fetchPayment: async () => remote({ refundedKop: 640_000 }) };
    const refund = note("refund.succeeded", { id: "rf-1234567890", payment_id: PID });
    expect((await handleYookassaNotification(refund, deps)).result).toBe("refunded");
    expect((await handleYookassaNotification(refund, deps)).result).toBe("already");
    expect(m.events).toEqual([{ orderId: 1, status: "refunded", actor: "yookassa" }]);
  });

  it("refund after shipping is applied", async () => {
    const o = { ...order(), status: "shipped" as const };
    const m = memoryRepo([o]);
    const refund = note("refund.succeeded", { id: "rf-1234567890", payment_id: PID });
    expect((await handleYookassaNotification(refund, { repo: m.repo, fetchPayment: async () => remote({ refundedKop: 640_000 }) })).result).toBe("refunded");
  });

  it("second payment alerts the manager, its refund leaves the paid order alone", async () => {
    const o = { ...order(), status: "paid" as const };
    const m = memoryRepo([o]);
    const second = "3e7f9b5c-000f-5000-9000-1b2c3d4e5f60";
    const extra = await handleYookassaNotification(note("payment.succeeded", { id: second }), { repo: m.repo, fetchPayment: async () => remote({ id: second }) });
    expect(extra.result).toBe("extra_payment");
    expect(m.notified).toEqual(["MF-00001:payment_problem"]);
    const refund = note("refund.succeeded", { id: "rf-1234567890", payment_id: second });
    expect((await handleYookassaNotification(refund, { repo: m.repo, fetchPayment: async () => remote({ id: second, refundedKop: 640_000 }) })).result).toBe("ignored");
    expect(o.status).toBe("paid");
    expect(o.paymentId).toBe(PID);
  });

  it("bad body and unknown order", async () => {
    const m = memoryRepo([]);
    expect((await handleYookassaNotification({ foo: 1 }, { repo: m.repo, fetchPayment: async () => remote() })).status).toBe(400);
    expect((await handleYookassaNotification(note("payment.succeeded", { id: "x" }), { repo: m.repo, fetchPayment: async () => remote() })).status).toBe(400);
    expect((await handleYookassaNotification(note(), { repo: m.repo, fetchPayment: async () => remote({ metadata: {} }) })).result).toBe("unknown_order");
  });

  it("IP allow-list of YooKassa", () => {
    expect(ipInRanges("185.71.76.5")).toBe(true);
    expect(ipInRanges("185.71.76.40")).toBe(false);
    expect(ipInRanges("77.75.156.11")).toBe(true);
    expect(ipInRanges("77.75.156.12")).toBe(false);
    expect(ipInRanges("::ffff:77.75.153.100")).toBe(true);
    expect(ipInRanges("2a02:5180:0:1::5")).toBe(true);
    expect(ipInRanges("2a02:5181::1")).toBe(false);
    expect(ipInRanges("10.0.0.1")).toBe(false);
    expect(ipInRanges("local")).toBe(false);
  });

  it("client sends Basic auth and Idempotence-Key, returns confirmation url", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchMock = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ id: PID, status: "pending", paid: false, amount: { value: "6400.00" }, confirmation: { type: "redirect", confirmation_url: "https://yoomoney.ru/checkout/x" } }), { status: 200 });
    }) as unknown as typeof fetch;
    const yk = createYookassa({ shopId: "123", secretKey: "test_key", appUrl: "https://med.neeklo.ru", receipt: { vatCode: 1 }, fetch: fetchMock });
    const r = await yk.createPayment({ number: "MF-1", token: "a".repeat(32), totalKop: 640_000, deliveryKop: null, deliveryLabel: "", customer: { name: "A", email: "a@b.ru", phone: "" }, items: [{ title: "x", qty: 2, priceKop: 320_000 }] }, "MF-1-key");
    expect(r).toEqual({ paymentId: PID, redirectUrl: "https://yoomoney.ru/checkout/x" });
    const h = calls[0].init.headers as Record<string, string>;
    expect(calls[0].url).toBe("https://api.yookassa.ru/v3/payments");
    expect(h.authorization).toBe(`Basic ${Buffer.from("123:test_key").toString("base64")}`);
    expect(h["idempotence-key"]).toBe("MF-1-key");
  });
});
