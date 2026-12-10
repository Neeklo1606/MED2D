"use server";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getFieldDef } from "@/content/registry";
import { audit } from "@/server/admin/audit";
import { requireAdmin } from "@/server/admin/auth";
import { db, schema } from "@/server/db";
import { publishLive } from "@/server/live";
import type { ActionState } from "../_ui/ActionForm";

async function current(id: string) {
  const [row] = await db.select().from(schema.contentField).where(eq(schema.contentField.id, id));
  return row?.value ?? null;
}

/** Сохранить текст поля. Значение, равное значению по умолчанию, хранится как отсутствие правки. */
export async function saveContent(id: string, _prev: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin("content");
  const def = getFieldDef(id);
  if (!def) return { error: "Неизвестное поле" };
  const value = String(fd.get("value") ?? "").replace(/\r\n/g, "\n").trim();
  if (!value) return { error: "Поле не может быть пустым. Чтобы вернуть исходный текст, нажмите «По умолчанию»." };
  if (def.maxLength && value.length > def.maxLength) return { error: `Не длиннее ${def.maxLength} символов (сейчас ${value.length})` };
  const before = (await current(id)) ?? def.default;
  if (before === value) return { ok: "Без изменений" };
  await db.transaction(async (tx) => {
    if (value === def.default) await tx.delete(schema.contentField).where(eq(schema.contentField.id, id));
    else await tx.insert(schema.contentField).values({ id, value, updatedBy: admin.email, updatedAt: new Date() })
      .onConflictDoUpdate({ target: schema.contentField.id, set: { value, updatedBy: admin.email, updatedAt: new Date() } });
    await tx.insert(schema.contentRevision).values({ fieldId: id, before, after: value, by: admin.email });
  });
  await audit(admin.email, "content.update", id, { before, after: value });
  await publishLive();
  revalidatePath("/admin/content");
  return { ok: "Сохранено, на сайте в течение минуты" };
}

export async function resetContent(id: string, _prev: ActionState): Promise<ActionState> {
  void _prev;
  const admin = await requireAdmin("content");
  const def = getFieldDef(id);
  if (!def) return { error: "Неизвестное поле" };
  const before = await current(id);
  if (before === null) return { ok: "Уже по умолчанию" };
  await db.transaction(async (tx) => {
    await tx.delete(schema.contentField).where(eq(schema.contentField.id, id));
    await tx.insert(schema.contentRevision).values({ fieldId: id, before, after: def.default, by: admin.email });
  });
  await audit(admin.email, "content.reset", id, { before });
  await publishLive();
  revalidatePath("/admin/content");
  return { ok: "Возвращён текст по умолчанию" };
}

export async function restoreRevision(revId: number, _prev: ActionState): Promise<ActionState> {
  void _prev;
  await requireAdmin("content");
  const [rev] = await db.select().from(schema.contentRevision).where(eq(schema.contentRevision.id, revId));
  if (!rev) return { error: "Версия не найдена" };
  const fd = new FormData();
  fd.set("value", rev.after);
  return saveContent(rev.fieldId, null, fd);
}
