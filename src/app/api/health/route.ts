import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, hasDb } from "@/server/db";

export const dynamic = "force-dynamic";

/**
 * Страницы витрины пререндерятся при сборке образа, где нет .env и БД: canonical и og:url указывали бы на
 * http://localhost:3000, robots/Метрика/верификация и цены были бы из сборки до первой перегенерации.
 * Первый запрос здоровья после старта процесса (его делает instrumentation и деплой) сбрасывает этот кеш.
 */
const g = globalThis as unknown as { __mfStartRevalidated?: boolean };

export async function GET() {
  if (!g.__mfStartRevalidated) {
    g.__mfStartRevalidated = true;
    try { revalidatePath("/", "layout"); } catch (e) { console.warn("[health] revalidate on start skipped", e); }
  }
  let database: "ok" | "down" | "not-configured" = "not-configured";
  if (hasDb()) {
    try { await db.execute(sql`select 1`); database = "ok"; } catch { database = "down"; }
  }
  const status = database === "down" ? 503 : 200;
  return Response.json({ status: status === 200 ? "ok" : "degraded", database, version: process.env.APP_VERSION ?? "dev", time: new Date().toISOString() }, { status });
}
