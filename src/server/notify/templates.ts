/**
 * Тексты уведомлений: сообщение в Telegram и письма. Чистые функции без сети и БД.
 */
import { CUSTOMER_NOTIFY_STATUSES, orderState, statusLabel, TELEGRAM_STATUS_BUTTONS } from "@/lib/order-status";

export interface OrderLine { title: string; color: string; size?: string | null; qty: number; priceKop: number | null }

export interface OrderSummary {
  orderId?: number;
  number: string;
  token?: string;
  status?: string;
  totalKop: number;
  itemsTotalKop?: number;
  deliveryKop?: number | null;
  delivery?: string;
  name: string;
  city?: string;
  address?: string;
  comment?: string | null;
  items?: OrderLine[];
  phone?: string;
  email?: string;
}

export interface LeadSummary { leadId?: number; kind: string; data: Record<string, string> }

export const rub = (kop: number) => new Intl.NumberFormat("ru-RU").format(Math.round(kop / 100)) + " ₽";

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const lineText = (l: OrderLine) =>
  `${l.title}, ${l.color}${l.size ? `, ${l.size}` : ""} × ${l.qty}${l.priceKop != null ? ` = ${rub(l.priceKop * l.qty)}` : ""}`;

const time = (d: Date) => new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Moscow" }).format(d);

// ---------- Telegram (parse_mode HTML) ----------

export function telegramOrderText(o: OrderSummary, opts: { appUrl: string; statusNote?: string }) {
  const rows: (string | null)[] = [
    `<b>Новая заявка ${esc(o.number)}</b>`,
    `Сумма: <b>${rub(o.totalKop)}</b>${o.deliveryKop == null && o.delivery ? " + доставка" : ""}`,
    "",
    ...(o.items ?? []).map((l) => `• ${esc(lineText(l))}`),
    "",
    `Имя: ${esc(o.name)}`,
    o.city ? `Город: ${esc(o.city)}` : null,
    o.delivery ? `Получение: ${esc(o.delivery)}` : null,
    o.phone ? `Телефон: ${esc(o.phone)}` : null,
    o.email ? `Email: ${esc(o.email)}` : null,
    o.comment ? `Комментарий: ${esc(o.comment)}` : null,
    o.orderId ? `\n<a href="${esc(opts.appUrl)}/admin/orders/${o.orderId}">Открыть в админке</a>` : null,
    opts.statusNote ? `\n<b>Статус: ${esc(opts.statusNote)}</b>` : o.status && o.status !== "new" ? `\n<b>Статус: ${esc(statusLabel(o.status))}</b>` : null,
  ];
  return rows.filter((r) => r !== null).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function telegramStatusKeyboard(orderId: number | undefined) {
  if (!orderId) return undefined;
  const rows = [...new Set(TELEGRAM_STATUS_BUTTONS.map((b) => b.row))];
  return { inline_keyboard: rows.map((r) => TELEGRAM_STATUS_BUTTONS.filter((b) => b.row === r).map((b) => ({ text: b.label, callback_data: `st:${orderId}:${b.status}` }))) };
}

/** callback_data кнопки статуса: st:<id заказа>:<статус>. */
export function parseStatusCallback(data: unknown): { orderId: number; status: string } | null {
  if (typeof data !== "string") return null;
  const m = /^st:(\d{1,9}):([a-z_]{3,20})$/.exec(data);
  if (!m) return null;
  if (!TELEGRAM_STATUS_BUTTONS.some((b) => b.status === m[2])) return null;
  return { orderId: Number(m[1]), status: m[2] };
}

export function statusNote(status: string, who: string, at = new Date()) {
  return `${statusLabel(status)} (${who}, ${time(at)})`;
}

/** Короткое сообщение менеджерам о статусе, который поставила платёжная система (оплачен, возврат). */
export function telegramManagerStatusText(o: { orderId?: number; number: string; status: string; totalKop?: number }, appUrl: string) {
  return [
    `<b>Заказ ${esc(o.number)}: ${esc(orderState(o.status))}</b>`,
    o.totalKop != null ? `Сумма: <b>${rub(o.totalKop)}</b>` : null,
    o.orderId ? `<a href="${esc(appUrl)}/admin/orders/${o.orderId}">Открыть в админке</a>` : null,
  ].filter(Boolean).join("\n");
}

/** Проверочное сообщение из настроек админки. */
export const telegramTestText = (who: string) => `<b>Проверка уведомлений MEDFORM</b>\nСообщение отправлено из админки (${esc(who)}). Если вы его видите, заявки будут приходить в этот чат.`;

const LEAD_TITLE: Record<string, string> = { question: "Вопрос с сайта", size: "Подбор размера", team: "Заказ на отделение" };
const LEAD_FIELD: Record<string, string> = {
  organisation: "Организация", name: "Имя", contact: "Контакт", phone: "Телефон", email: "Email", quantity: "Количество",
  colors: "Цвета", message: "Сообщение", comment: "Комментарий",
};

export function leadLines(l: LeadSummary) {
  return Object.entries(l.data).filter(([, v]) => v).map(([k, v]) => [LEAD_FIELD[k] ?? k, v] as const);
}

export function telegramLeadText(l: LeadSummary) {
  return [`<b>${esc(LEAD_TITLE[l.kind] ?? "Заявка")}${l.leadId ? ` №${l.leadId}` : ""}</b>`, "", ...leadLines(l).map(([k, v]) => `${esc(k)}: ${esc(v)}`)].join("\n");
}

// ---------- Email ----------

export interface Email { subject: string; html: string; text: string }

function layout(title: string, body: string, appUrl: string) {
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title></head>
<body style="margin:0;background:#f3f3f3;font-family:Inter,Arial,Helvetica,sans-serif;color:#0b0b0b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f3f3;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 4px 16px;font-weight:900;font-size:18px;letter-spacing:0.02em"><a href="${esc(appUrl)}" style="color:#0b0b0b;text-decoration:none">MEDFORM</a></td></tr>
<tr><td style="background:#0646b0;color:#fff;border-radius:24px;padding:24px">
<div style="font-size:20px;font-weight:800;text-transform:uppercase;line-height:1.2">${esc(title)}</div></td></tr>
<tr><td style="height:12px"></td></tr>
<tr><td style="background:#ffffff;border-radius:24px;padding:24px;font-size:15px;line-height:1.5">${body}</td></tr>
<tr><td style="padding:16px 4px;font-size:12px;color:#6f6f6f">MEDFORM. Medicine inside. Письмо отправлено автоматически, отвечать на него не нужно.</td></tr>
</table></td></tr></table></body></html>`;
}

const button = (href: string, label: string) =>
  `<p style="margin:20px 0 0"><a href="${esc(href)}" style="display:inline-block;background:#0b0b0b;color:#fff;text-decoration:none;border-radius:999px;padding:14px 24px;font-weight:600">${esc(label)}</a></p>`;

function itemsTable(o: OrderSummary) {
  const rows = (o.items ?? []).map((l) =>
    `<tr><td style="padding:6px 0;border-bottom:1px solid #e4e4e4">${esc(l.title)}<br><span style="color:#6f6f6f;font-size:13px">${esc(l.color)}${l.size ? `, ${esc(l.size)}` : ""} · ${l.qty} шт.</span></td>` +
    `<td align="right" style="padding:6px 0;border-bottom:1px solid #e4e4e4;white-space:nowrap">${l.priceKop != null ? rub(l.priceKop * l.qty) : ""}</td></tr>`).join("");
  const delivery = o.deliveryKop == null ? "сообщит менеджер" : o.deliveryKop === 0 ? "бесплатно" : rub(o.deliveryKop);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;font-size:14px">${rows}
<tr><td style="padding:6px 0">Доставка</td><td align="right" style="padding:6px 0;color:#6f6f6f">${delivery}</td></tr>
<tr><td style="padding:6px 0;font-weight:700">Итого</td><td align="right" style="padding:6px 0;font-weight:700">${rub(o.totalKop)}</td></tr></table>`;
}

const textItems = (o: OrderSummary) => (o.items ?? []).map((l) => `- ${lineText(l)}`).join("\n");

export function emailOrderReceived(o: OrderSummary, appUrl: string): Email {
  const link = o.token ? `${appUrl}/order/${o.token}` : `${appUrl}/account`;
  const title = `Заявка ${o.number} принята`;
  const body = `<p style="margin:0">${esc(o.name)}, спасибо за заявку.</p>
<p>Менеджер свяжется с вами в рабочее время (пн-пт, 10:00-19:00 мск), подтвердит размеры, доставку и оплату.</p>
${itemsTable(o)}
${o.city ? `<p style="color:#6f6f6f;font-size:13px">${esc(o.delivery ?? "Получение")}: ${esc(o.city)}${o.address ? `, ${esc(o.address)}` : ""}</p>` : ""}
${button(link, "Посмотреть заявку")}
<p style="font-size:13px;color:#6f6f6f">Все заказы и их статусы есть в <a href="${esc(appUrl)}/account" style="color:#0646b0">личном кабинете</a>: вход по коду на этот email.</p>`;
  const text = `${title}\n\n${o.name}, спасибо за заявку. Менеджер свяжется с вами в рабочее время.\n\n${textItems(o)}\nИтого: ${rub(o.totalKop)}\n\nЗаявка: ${link}\nКабинет: ${appUrl}/account`;
  return { subject: `MEDFORM: заявка ${o.number} принята`, html: layout(title, body, appUrl), text };
}

export function emailOrderStatus(o: { number: string; token?: string; name?: string; status: string; tracking?: string | null }, appUrl: string): Email | null {
  if (!CUSTOMER_NOTIFY_STATUSES.has(o.status)) return null;
  const label = orderState(o.status);
  const note: Record<string, string> = {
    confirmed: "Менеджер подтвердил заказ. Скоро передадим его в доставку.",
    shipped: "Заказ передан в службу доставки.",
    completed: "Заказ выполнен. Спасибо, что выбрали MEDFORM.",
    cancelled: "Заказ отменён. Если это ошибка, напишите нам через форму на сайте или оформите заявку заново.",
    paid: "Оплата получена.",
    refunded: "Деньги возвращены.",
  };
  const link = o.token ? `${appUrl}/order/${o.token}` : `${appUrl}/account`;
  const track = o.status === "shipped" ? o.tracking : null;
  const title = `Заказ ${o.number}: ${label}`;
  const body = `<p style="margin:0">${o.name ? `${esc(o.name)}, с` : "С"}татус заказа ${esc(o.number)} изменился: <b>${esc(label)}</b>.</p><p>${esc(note[o.status] ?? "")}</p>${track ? `<p>Трек-номер: <b>${esc(track)}</b></p>` : ""}${button(link, "Посмотреть заказ")}`;
  return { subject: `MEDFORM: заказ ${o.number}, ${label}`, html: layout(title, body, appUrl), text: `${title}\n\n${note[o.status] ?? ""}${track ? `\nТрек-номер: ${track}` : ""}\n\n${link}` };
}

export function emailOrderManager(o: OrderSummary, appUrl: string): Email {
  const title = `Новая заявка ${o.number}`;
  const contacts = [o.phone && `Телефон: ${esc(o.phone)}`, o.email && `Email: ${esc(o.email)}`].filter(Boolean).join("<br>");
  const body = `<p style="margin:0"><b>${esc(o.name)}</b>${o.city ? `, ${esc(o.city)}` : ""}<br>${contacts}</p>
${o.delivery ? `<p>${esc(o.delivery)}${o.address ? `: ${esc(o.address)}` : ""}</p>` : ""}
${o.comment ? `<p>Комментарий: ${esc(o.comment)}</p>` : ""}
${itemsTable(o)}
${o.orderId ? button(`${appUrl}/admin/orders/${o.orderId}`, "Открыть в админке") : ""}`;
  const text = `${title}\n${o.name}, ${o.city ?? ""}\n${o.phone ?? ""} ${o.email ?? ""}\n\n${textItems(o)}\nИтого: ${rub(o.totalKop)}`;
  return { subject: `MEDFORM: новая заявка ${o.number} на ${rub(o.totalKop)}`, html: layout(title, body, appUrl), text };
}

export function emailManagerStatus(o: { orderId?: number; number: string; status: string; totalKop?: number }, appUrl: string): Email {
  const label = orderState(o.status);
  const title = `Заказ ${o.number}: ${label}`;
  const body = `<p style="margin:0">Заказ ${esc(o.number)}, сообщение платёжной системы: <b>${esc(label)}</b>.${o.status === "payment_problem" ? " Деньги пришли, но заказ отменён или уже оплачен другим платежом. Проверьте платёж в кабинете ЮKassa." : ""}${o.totalKop != null ? ` Сумма ${rub(o.totalKop)}.` : ""}</p>${o.orderId ? button(`${appUrl}/admin/orders/${o.orderId}`, "Открыть в админке") : ""}`;
  return { subject: `MEDFORM: заказ ${o.number}, ${label}`, html: layout(title, body, appUrl), text: `${title}${o.totalKop != null ? `\nСумма: ${rub(o.totalKop)}` : ""}` };
}

export function emailTest(who: string, appUrl: string): Email {
  const title = "Проверка уведомлений";
  return { subject: "MEDFORM: проверка уведомлений", html: layout(title, `<p style="margin:0">Письмо отправлено из админки (${esc(who)}). Заявки и вопросы с сайта будут приходить на этот адрес.</p>`, appUrl), text: `${title}\nОтправлено из админки (${who}).` };
}

export function emailLeadManager(l: LeadSummary, appUrl: string): Email {
  const title = `${LEAD_TITLE[l.kind] ?? "Заявка"}${l.leadId ? ` №${l.leadId}` : ""}`;
  const lines = leadLines(l);
  const body = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px">${lines
    .map(([k, v]) => `<tr><td style="padding:6px 12px 6px 0;color:#6f6f6f;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:6px 0">${esc(v)}</td></tr>`).join("")}</table>`;
  return { subject: `MEDFORM: ${title.toLowerCase()}`, html: layout(title, body, appUrl), text: `${title}\n\n${lines.map(([k, v]) => `${k}: ${v}`).join("\n")}` };
}

export function emailLoginCode(code: string, appUrl: string, where: "account" | "admin" = "account"): Email {
  if (where === "admin") {
    const body = `<p style="margin:0">Код для входа в админку MEDFORM:</p>
<p style="font-size:32px;font-weight:800;letter-spacing:0.2em;margin:16px 0">${esc(code)}</p>
<p style="color:#6f6f6f;font-size:13px">Код действует 10 минут. Если вы не запрашивали вход, сообщите администратору.</p>`;
    return { subject: `MEDFORM: код входа в админку ${code}`, html: layout("Вход в админку", body, appUrl), text: `Код входа в админку MEDFORM: ${code}\nДействует 10 минут.` };
  }
  const title = "Код для входа";
  const body = `<p style="margin:0">Ваш код для входа в личный кабинет MEDFORM:</p>
<p style="font-size:32px;font-weight:800;letter-spacing:0.2em;margin:16px 0">${esc(code)}</p>
<p style="color:#6f6f6f;font-size:13px">Код действует 10 минут. Если вы не запрашивали вход, просто удалите это письмо.</p>`;
  return { subject: `MEDFORM: код для входа ${code}`, html: layout(title, body, appUrl), text: `Код для входа в кабинет MEDFORM: ${code}\nДействует 10 минут.` };
}
