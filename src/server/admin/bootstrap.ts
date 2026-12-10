import "server-only";
import { db, schema } from "../db";
import { isEmail, normalizeEmail } from "./codes";

/** Админы из ADMIN_BOOTSTRAP_EMAIL (через запятую) получают роль владельца. Повторный запуск ничего не меняет. */
export async function bootstrapAdmins() {
  const emails = (process.env.ADMIN_BOOTSTRAP_EMAIL ?? "").split(",").map(normalizeEmail).filter(isEmail);
  if (!emails.length) return;
  await db.insert(schema.adminUser).values(emails.map((email) => ({ email, role: "owner" as const }))).onConflictDoNothing();
}
