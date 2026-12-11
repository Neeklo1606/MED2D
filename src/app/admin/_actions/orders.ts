"use server";
import { notify } from "@/server/notify";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { audit } from "@/server/admin/audit";
import { requireAdmin } from "@/server/admin/auth";
import { ALL_STATUSES, LEAD_STATUSES, STATUS_LABELS, type OrderStatus } from "@/server/admin/labels";
import { db, schema } from "@/server/db";
import { restockOnStatusChange } from "@/server/stock";
import type { ActionState } from "../_ui/ActionForm";

const statusInput = z.object({
  status: z.enum(ALL_STATUSES as [OrderStatus, ...OrderStatus[]], { message: "Выберите статус" }),
  comment: z.string().trim().max(1000, "Комментарий до 1000 символов").default(""),
});

/** Смена статуса заказа: запись в order_event с комментарием и в журнал. */
export async function setOrderStatus(orderId: number, _prev: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin("orders");
  const parsed = statusInput.safeParse({ status: fd.get("status"), comment: fd.get("comment") ?? "" });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { status, comment } = parsed.data;
  const [o] = await db.select({ id: schema.order.id, status: schema.order.status, number: schema.order.number, token: schema.order.token, customer: schema.order.customer }).from(schema.order).where(eq(schema.order.id, orderId));
  if (!o) return { error: "Заказ не найден" };
  if (o.status === status && !comment) return { error: "Статус не изменился" };
  await db.transaction(async (tx) => {
    await tx.update(schema.order).set({ status, updatedAt: new Date() }).where(eq(schema.order.id, orderId));
    await tx.insert(schema.orderEvent).values({ orderId, status, actor: admin.email, comment: comment || null });
    await restockOnStatusChange(tx, orderId, o.status, status);
    // письмо покупателю и копия в Telegram через общую очередь
    if (o.status !== status) await notify("order.status", { orderId, number: o.number, token: o.token, status, name: o.customer.name, email: o.customer.email }, tx);
  });
  await audit(admin.email, "order.status", o.number, { from: o.status, to: status, comment: comment || undefined });
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  return { ok: `Статус: ${STATUS_LABELS[status]}` };
}

export async function saveOrderNote(orderId: number, _prev: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin("orders");
  const note = String(fd.get("note") ?? "").trim().slice(0, 2000);
  const [o] = await db.update(schema.order).set({ managerNote: note || null, updatedAt: new Date() }).where(eq(schema.order.id, orderId)).returning({ number: schema.order.number });
  if (!o) return { error: "Заказ не найден" };
  await audit(admin.email, "order.note", o.number, { note });
  revalidatePath(`/admin/orders/${orderId}`);
  return { ok: "Комментарий сохранён" };
}

export async function setLeadStatus(leadId: number, _prev: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin("leads");
  const status = String(fd.get("status") ?? "");
  if (!(status in LEAD_STATUSES)) return { error: "Выберите статус" };
  const [l] = await db.update(schema.lead).set({ status }).where(eq(schema.lead.id, leadId)).returning({ id: schema.lead.id });
  if (!l) return { error: "Заявка не найдена" };
  await audit(admin.email, "lead.status", `lead:${leadId}`, { status });
  revalidatePath("/admin/leads");
  return { ok: "Сохранено" };
}
