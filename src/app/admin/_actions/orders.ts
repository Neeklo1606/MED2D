"use server";
import { notify } from "@/server/notify";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { audit } from "@/server/admin/audit";
import { requireAdmin } from "@/server/admin/auth";
import { ALL_STATUSES, LEAD_STATUSES, parseRub, rub, STATUS_LABELS, type OrderStatus } from "@/server/admin/labels";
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
  const r = await db.transaction(async (tx) => {
    // строка заблокирована: одновременная отмена из Telegram не вернёт остаток второй раз
    const [o] = await tx.select().from(schema.order).where(eq(schema.order.id, orderId)).for("update");
    if (!o) return { error: "Заказ не найден" };
    if (o.status === status && !comment) return { error: "Статус не изменился" };
    await tx.update(schema.order).set({ status, updatedAt: new Date() }).where(eq(schema.order.id, orderId));
    await tx.insert(schema.orderEvent).values({ orderId, status, actor: admin.email, comment: comment || null });
    await restockOnStatusChange(tx, orderId, o.status, status);
    // письмо покупателю и копия в Telegram через общую очередь
    if (o.status !== status) await notify("order.status", { orderId, number: o.number, token: o.token, status, name: o.customer.name, email: o.customer.email, tracking: o.trackingNumber }, tx);
    return { number: o.number, from: o.status };
  });
  if ("error" in r) return { error: r.error };
  await audit(admin.email, "order.status", r.number, { from: r.from, to: status, comment: comment || undefined });
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  return { ok: `Статус: ${STATUS_LABELS[status]}` };
}

/**
 * Доставка заказа: стоимость (если её считает менеджер) и трек-номер. Итог пересчитывается, покупатель видит всё
 * на странице заявки и в кабинете. У заказа с онлайн-оплатой сумма не меняется: она должна совпасть с платежом.
 */
export async function saveOrderDelivery(orderId: number, _prev: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin("orders");
  const tracking = String(fd.get("tracking") ?? "").trim();
  if (tracking && !/^[A-Za-zА-Яа-я0-9 -]{4,40}$/.test(tracking)) return { error: "Трек-номер: 4–40 букв и цифр" };
  const price = parseRub(fd.get("delivery"));
  if (price === "bad") return { error: "Доставка: число в рублях" };
  const r = await db.transaction(async (tx) => {
    const [o] = await tx.select().from(schema.order).where(eq(schema.order.id, orderId)).for("update");
    if (!o) return { error: "Заказ не найден" };
    const locked = !!o.paymentId;
    if (locked && fd.has("delivery") && price !== o.deliveryKop) return { error: "Заказ с онлайн-оплатой: сумму менять нельзя, она должна совпасть с платежом" };
    const deliveryKop = locked ? o.deliveryKop : price;
    const totalKop = o.itemsTotalKop + (deliveryKop ?? 0);
    const trackingNumber = tracking || null;
    if (deliveryKop === o.deliveryKop && trackingNumber === o.trackingNumber) return { same: true };
    await tx.update(schema.order).set({ deliveryKop, totalKop, trackingNumber, updatedAt: new Date() }).where(eq(schema.order.id, orderId));
    return { number: o.number, totalKop, deliveryKop, trackingNumber, from: { deliveryKop: o.deliveryKop, trackingNumber: o.trackingNumber } };
  });
  if ("error" in r && r.error) return { error: r.error };
  if (!("number" in r) || !r.number) return { ok: "Без изменений" };
  await audit(admin.email, "order.delivery", r.number, { from: r.from, deliveryKop: r.deliveryKop, trackingNumber: r.trackingNumber });
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  return { ok: `Сохранено. Итого ${rub(r.totalKop)}` };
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
