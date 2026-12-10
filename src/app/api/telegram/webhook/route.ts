import { checkWebhookSecret, handleTelegramUpdate } from "@/server/notify/telegram-webhook";

export const dynamic = "force-dynamic";

/**
 * Webhook бота. Регистрация:
 * curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" -d url=https://med.neeklo.ru/api/telegram/webhook \
 *   -d secret_token=$TELEGRAM_WEBHOOK_SECRET -d 'allowed_updates=["callback_query","message"]'
 */
export async function POST(req: Request) {
  if (!process.env.TELEGRAM_WEBHOOK_SECRET) return new Response("webhook is not configured", { status: 404 });
  if (!checkWebhookSecret(req.headers.get("x-telegram-bot-api-secret-token"))) return new Response("forbidden", { status: 403 });
  const update = await req.json().catch(() => null);
  if (!update || typeof update !== "object") return new Response("bad request", { status: 400 });
  try {
    const r = await handleTelegramUpdate(update);
    return Response.json(r);
  } catch (e) {
    console.error("[telegram] webhook failed", e);
    // 200, чтобы Telegram не повторял апдейт бесконечно; ошибка в логе
    return Response.json({ ok: false }, { status: 200 });
  }
}
