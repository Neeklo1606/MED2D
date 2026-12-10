/**
 * Ядро очереди уведомлений (outbox) без зависимостей от БД и сети: его гоняют юнит-тесты.
 * Хранилище и отправители подставляются снаружи (см. ./index.ts).
 */

export type OutboxChannel = "telegram" | "email";

export interface OutboxRow {
  id: number;
  channel: string;
  payload: unknown;
  attempts: number;
}

/** Результат одной попытки отправки. */
export type SendResult =
  | { ok: true }
  /** канал не настроен (нет переменных окружения): не ошибка сайта, строку закрываем */
  | { ok: false; skipped: string }
  /** retry=false: повтор бесполезен (например, 400 от Telegram), строку сразу закрываем */
  | { ok: false; error: string; retry: boolean };

export type Sender = (row: OutboxRow) => Promise<SendResult>;

export interface OutboxStore {
  /** Берёт строки со статусом pending и next_attempt_at <= now и «арендует» их, чтобы второй воркер их не взял. */
  claimDue(now: Date, limit: number): Promise<OutboxRow[]>;
  markSent(id: number, attempts: number): Promise<void>;
  markRetry(id: number, attempts: number, nextAttemptAt: Date, error: string): Promise<void>;
  markFailed(id: number, attempts: number, error: string): Promise<void>;
}

export const OUTBOX_MAX_ATTEMPTS = 8;
export const OUTBOX_BASE_DELAY_MS = 30_000;
export const OUTBOX_MAX_DELAY_MS = 60 * 60_000;
/** На сколько «арендуем» строку при захвате: если процесс упал посреди отправки, строка вернётся в работу. */
export const OUTBOX_LEASE_MS = 5 * 60_000;

/**
 * Экспоненциальная задержка перед попыткой номер attempts + 1:
 * 30 с, 1 мин, 2 мин, 4 мин ... не больше часа. jitter в [0, 1) добавляет до 20 % разброса.
 */
export function backoffMs(attempts: number, jitter = 0) {
  const n = Math.max(1, attempts);
  const base = Math.min(OUTBOX_MAX_DELAY_MS, OUTBOX_BASE_DELAY_MS * 2 ** (n - 1));
  return Math.round(base * (1 + 0.2 * Math.min(Math.max(jitter, 0), 0.999)));
}

export interface ProcessStats { claimed: number; sent: number; retried: number; failed: number; skipped: number }

export async function processOutbox(
  store: OutboxStore,
  send: Sender,
  opts: { now?: Date; limit?: number; maxAttempts?: number; random?: () => number; log?: (msg: string) => void } = {},
): Promise<ProcessStats> {
  const now = opts.now ?? new Date();
  const max = opts.maxAttempts ?? OUTBOX_MAX_ATTEMPTS;
  const random = opts.random ?? Math.random;
  const log = opts.log ?? ((m: string) => console.warn(m));
  const rows = await store.claimDue(now, opts.limit ?? 20);
  const stats: ProcessStats = { claimed: rows.length, sent: 0, retried: 0, failed: 0, skipped: 0 };

  for (const row of rows) {
    let result: SendResult;
    try {
      result = await send(row);
    } catch (e) {
      result = { ok: false, error: e instanceof Error ? e.message : String(e), retry: true };
    }
    const attempts = row.attempts + 1;
    if (result.ok) {
      await store.markSent(row.id, attempts);
      stats.sent++;
    } else if ("skipped" in result) {
      log(`[notify] #${row.id} ${row.channel} skipped: ${result.skipped}`);
      await store.markFailed(row.id, row.attempts, `skipped: ${result.skipped}`);
      stats.skipped++;
    } else if (!result.retry || attempts >= max) {
      log(`[notify] #${row.id} ${row.channel} failed after ${attempts} attempt(s): ${result.error}`);
      await store.markFailed(row.id, attempts, result.error.slice(0, 1000));
      stats.failed++;
    } else {
      const next = new Date(now.getTime() + backoffMs(attempts, random()));
      await store.markRetry(row.id, attempts, next, result.error.slice(0, 1000));
      stats.retried++;
    }
  }
  return stats;
}

/** Хранилище в памяти: для тестов и для локальной отладки без БД. */
export class MemoryOutboxStore implements OutboxStore {
  rows: (OutboxRow & { status: "pending" | "sent" | "failed"; nextAttemptAt: Date; lastError: string | null })[] = [];
  private seq = 0;

  add(channel: string, payload: unknown, at = new Date(0)) {
    const row = { id: ++this.seq, channel, payload, attempts: 0, status: "pending" as const, nextAttemptAt: at, lastError: null };
    this.rows.push(row);
    return row;
  }
  async claimDue(now: Date, limit: number) {
    const due = this.rows.filter((r) => r.status === "pending" && r.nextAttemptAt <= now).slice(0, limit);
    for (const r of due) r.nextAttemptAt = new Date(now.getTime() + OUTBOX_LEASE_MS);
    return due.map(({ id, channel, payload, attempts }) => ({ id, channel, payload, attempts }));
  }
  private get(id: number) { return this.rows.find((r) => r.id === id)!; }
  async markSent(id: number, attempts: number) { Object.assign(this.get(id), { status: "sent", attempts, lastError: null }); }
  async markRetry(id: number, attempts: number, nextAttemptAt: Date, error: string) { Object.assign(this.get(id), { attempts, nextAttemptAt, lastError: error }); }
  async markFailed(id: number, attempts: number, error: string) { Object.assign(this.get(id), { status: "failed", attempts, lastError: error }); }
}
