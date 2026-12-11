import "server-only";
import { timingSafeEqual } from "node:crypto";
import { APP_URL } from "@/lib/env";
import { statusLabel } from "@/lib/order-status";
import { notifyTargets, telegramApi } from "./channels";
import { orderSummaryFromDb, setOrderStatus } from "./index";
import { parseStatusCallback, statusNote, telegramOrderText, telegramStatusKeyboard } from "./templates";

interface TgUser { id: number; username?: string; first_name?: string; last_name?: string }
interface TgUpdate {
  callback_query?: { id: string; from: TgUser; data?: string; message?: { message_id: number; chat: { id: number } } };
  message?: { chat: { id: number }; text?: string };
}

/** Проверка заголовка X-Telegram-Bot-Api-Secret-Token (сравнение за постоянное время). */
export function checkWebhookSecret(header: string | null) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

const who = (u: TgUser) => (u.username ? `@${u.username}` : [u.first_name, u.last_name].filter(Boolean).join(" ") || `id${u.id}`);

export async function handleTelegramUpdate(update: TgUpdate) {
  const { chatId } = await notifyTargets();

  // /chatid в чате с ботом: помогает узнать TELEGRAM_CHAT_ID при настройке
  if (update.message?.text?.startsWith("/chatid")) {
    await telegramApi("sendMessage", { chat_id: update.message.chat.id, text: `chat id: ${update.message.chat.id}` });
    return { ok: true, action: "chatid" };
  }

  const cb = update.callback_query;
  if (!cb) return { ok: true, action: "ignored" };
  const answer = (text: string) => telegramApi("answerCallbackQuery", { callback_query_id: cb.id, text });

  // без настроенного чата кнопки не принимаем: сообщения с кнопками бот шлёт только в чат менеджеров
  if (!chatId || String(cb.message?.chat.id) !== String(chatId)) {
    await answer("Этот чат не подключён к магазину");
    return { ok: false, action: "foreign-chat" };
  }
  const parsed = parseStatusCallback(cb.data);
  if (!parsed) {
    await answer("Неизвестная команда");
    return { ok: false, action: "bad-data" };
  }

  const actor = `telegram:${who(cb.from)}`;
  const res = await setOrderStatus(parsed.orderId, parsed.status as Parameters<typeof setOrderStatus>[1], actor);
  if (!res) {
    await answer("Заказ не найден");
    return { ok: false, action: "not-found" };
  }
  await answer(res.changed ? `Статус: ${statusLabel(parsed.status)}` : `Уже: ${statusLabel(parsed.status)}`);

  if (res.changed && cb.message) {
    const summary = await orderSummaryFromDb(parsed.orderId);
    if (summary) {
      await telegramApi("editMessageText", {
        chat_id: cb.message.chat.id,
        message_id: cb.message.message_id,
        text: telegramOrderText(summary, { appUrl: APP_URL, statusNote: statusNote(parsed.status, who(cb.from)) }),
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
        reply_markup: telegramStatusKeyboard(parsed.orderId),
      });
    }
  }
  return { ok: true, action: res.changed ? "status-changed" : "status-same", orderId: parsed.orderId, status: parsed.status };
}
