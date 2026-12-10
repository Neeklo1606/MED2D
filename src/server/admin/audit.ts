import "server-only";
import { db, schema } from "../db";

/** Запись в журнал действий админки. Пишем на каждую запись из админки. */
export async function audit(actor: string, action: string, target: string | null, data?: unknown) {
  try {
    await db.insert(schema.auditLog).values({ actor, action, target, data: data ?? null });
  } catch (e) {
    console.error("[audit] write failed", e);
  }
}
