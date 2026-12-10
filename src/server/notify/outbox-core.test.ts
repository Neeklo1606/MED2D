import { describe, expect, it } from "vitest";
import { backoffMs, MemoryOutboxStore, OUTBOX_BASE_DELAY_MS, OUTBOX_LEASE_MS, OUTBOX_MAX_DELAY_MS, processOutbox, type SendResult } from "./outbox-core";

const quiet = { log: () => {}, random: () => 0 };

describe("backoffMs", () => {
  it("doubles from 30 s and caps at 1 h", () => {
    expect(backoffMs(1)).toBe(OUTBOX_BASE_DELAY_MS);
    expect(backoffMs(2)).toBe(OUTBOX_BASE_DELAY_MS * 2);
    expect(backoffMs(3)).toBe(OUTBOX_BASE_DELAY_MS * 4);
    expect(backoffMs(20)).toBe(OUTBOX_MAX_DELAY_MS);
  });
  it("adds at most 20 % jitter", () => {
    expect(backoffMs(1, 0.5)).toBe(OUTBOX_BASE_DELAY_MS * 1.1);
    expect(backoffMs(1, 5)).toBeLessThan(OUTBOX_BASE_DELAY_MS * 1.2);
  });
});

describe("processOutbox", () => {
  it("marks a delivered row as sent", async () => {
    const store = new MemoryOutboxStore();
    store.add("telegram", { kind: "order.created" });
    const stats = await processOutbox(store, async () => ({ ok: true }), { ...quiet, now: new Date(1000) });
    expect(stats).toMatchObject({ claimed: 1, sent: 1 });
    expect(store.rows[0]).toMatchObject({ status: "sent", attempts: 1 });
  });

  it("retries with exponential backoff, then succeeds", async () => {
    const store = new MemoryOutboxStore();
    store.add("email", {});
    const answers: SendResult[] = [
      { ok: false, error: "ECONNRESET", retry: true },
      { ok: false, error: "429", retry: true },
      { ok: true },
    ];
    let now = new Date(1_000_000);
    await processOutbox(store, async () => answers.shift()!, { ...quiet, now });
    expect(store.rows[0]).toMatchObject({ status: "pending", attempts: 1, lastError: "ECONNRESET" });
    expect(store.rows[0].nextAttemptAt.getTime()).toBe(now.getTime() + OUTBOX_BASE_DELAY_MS);

    // раньше срока строка не берётся
    const early = await processOutbox(store, async () => ({ ok: true }), { ...quiet, now: new Date(now.getTime() + 1000) });
    expect(early.claimed).toBe(0);

    now = store.rows[0].nextAttemptAt;
    await processOutbox(store, async () => answers.shift()!, { ...quiet, now });
    expect(store.rows[0]).toMatchObject({ status: "pending", attempts: 2 });
    expect(store.rows[0].nextAttemptAt.getTime()).toBe(now.getTime() + OUTBOX_BASE_DELAY_MS * 2);

    now = store.rows[0].nextAttemptAt;
    await processOutbox(store, async () => answers.shift()!, { ...quiet, now });
    expect(store.rows[0]).toMatchObject({ status: "sent", attempts: 3, lastError: null });
  });

  it("gives up after maxAttempts", async () => {
    const store = new MemoryOutboxStore();
    store.add("telegram", {});
    let now = new Date(0);
    for (let i = 0; i < 3; i++) {
      await processOutbox(store, async () => ({ ok: false, error: "500", retry: true }), { ...quiet, now, maxAttempts: 3 });
      now = store.rows[0].nextAttemptAt;
    }
    expect(store.rows[0]).toMatchObject({ status: "failed", attempts: 3, lastError: "500" });
  });

  it("does not retry permanent errors", async () => {
    const store = new MemoryOutboxStore();
    store.add("telegram", {});
    const stats = await processOutbox(store, async () => ({ ok: false, error: "400 chat not found", retry: false }), quiet);
    expect(stats.failed).toBe(1);
    expect(store.rows[0]).toMatchObject({ status: "failed", attempts: 1 });
  });

  it("treats a thrown sender as a retryable error", async () => {
    const store = new MemoryOutboxStore();
    store.add("email", {});
    await processOutbox(store, async () => { throw new Error("boom"); }, { ...quiet, now: new Date(0) });
    expect(store.rows[0]).toMatchObject({ status: "pending", attempts: 1, lastError: "boom" });
  });

  it("closes rows of an unconfigured channel without counting an attempt", async () => {
    const store = new MemoryOutboxStore();
    store.add("telegram", {});
    const logs: string[] = [];
    const stats = await processOutbox(store, async () => ({ ok: false, skipped: "TELEGRAM_BOT_TOKEN is not set" }), { ...quiet, log: (m) => logs.push(m) });
    expect(stats.skipped).toBe(1);
    expect(store.rows[0]).toMatchObject({ status: "failed", attempts: 0 });
    expect(store.rows[0].lastError).toMatch(/^skipped/);
    expect(logs[0]).toMatch(/skipped/);
  });

  it("leases claimed rows so a second worker does not take them", async () => {
    const store = new MemoryOutboxStore();
    store.add("email", {});
    const now = new Date(0);
    const claimed = await store.claimDue(now, 10);
    expect(claimed).toHaveLength(1);
    expect(await store.claimDue(now, 10)).toHaveLength(0);
    expect(await store.claimDue(new Date(OUTBOX_LEASE_MS), 10)).toHaveLength(1);
  });

  it("respects the batch limit", async () => {
    const store = new MemoryOutboxStore();
    for (let i = 0; i < 5; i++) store.add("email", {});
    const stats = await processOutbox(store, async () => ({ ok: true }), { ...quiet, limit: 2 });
    expect(stats.sent).toBe(2);
    expect(store.rows.filter((r) => r.status === "pending")).toHaveLength(3);
  });
});
