/**
 * ЮKassa API v3: создание платежа (redirect, карта или СБП, чек 54-ФЗ) и получение статуса.
 * https://yookassa.ru/developers/api#create_payment
 */
import { buildReceipt, money, type PaymentOrder, type ReceiptOptions } from "./receipt";

export const YOOKASSA_API = "https://api.yookassa.ru/v3";

export interface YookassaConfig {
  shopId: string;
  secretKey: string;
  /** База для return_url: APP_URL */
  appUrl: string;
  receipt: ReceiptOptions;
  base?: string;
  fetch?: typeof fetch;
}

export interface RemotePayment {
  id: string;
  status: "pending" | "waiting_for_capture" | "succeeded" | "canceled";
  paid: boolean;
  amountKop: number;
  refundedKop: number;
  metadata: Record<string, string>;
  /** Страница оплаты, пока платёж не завершён. */
  confirmationUrl?: string;
}

export function toRemotePayment(p: unknown): RemotePayment {
  const o = p as { id?: unknown; status?: unknown; paid?: unknown; amount?: { value?: unknown }; refunded_amount?: { value?: unknown }; metadata?: unknown; confirmation?: { confirmation_url?: unknown } };
  if (typeof o?.id !== "string" || typeof o.status !== "string") throw new Error("yookassa: bad payment object");
  return {
    id: o.id,
    status: o.status as RemotePayment["status"],
    paid: o.paid === true,
    amountKop: Math.round(Number(o.amount?.value ?? 0) * 100),
    refundedKop: Math.round(Number(o.refunded_amount?.value ?? 0) * 100),
    metadata: (o.metadata && typeof o.metadata === "object" ? o.metadata : {}) as Record<string, string>,
    ...(typeof o.confirmation?.confirmation_url === "string" ? { confirmationUrl: o.confirmation.confirmation_url } : {}),
  };
}

export function paymentBody(o: PaymentOrder, cfg: Pick<YookassaConfig, "appUrl" | "receipt">) {
  return {
    amount: money(o.totalKop),
    capture: true,
    confirmation: { type: "redirect", return_url: `${cfg.appUrl.replace(/\/$/, "")}/order/${o.token}?payment=return` },
    description: `Заказ ${o.number} в MEDFORM`.slice(0, 128),
    metadata: { order_number: o.number, order_token: o.token },
    ...(o.method === "sbp" ? { payment_method_data: { type: "sbp" } } : o.method === "card" ? { payment_method_data: { type: "bank_card" } } : {}),
    receipt: buildReceipt(o, cfg.receipt),
  };
}

export function createYookassa(cfg: YookassaConfig) {
  const base = (cfg.base ?? YOOKASSA_API).replace(/\/$/, "");
  const f = cfg.fetch ?? fetch;
  const auth = `Basic ${Buffer.from(`${cfg.shopId}:${cfg.secretKey}`).toString("base64")}`;

  async function call(path: string, init: RequestInit & { idempotenceKey?: string } = {}) {
    const { idempotenceKey, ...rest } = init;
    const r = await f(`${base}${path}`, {
      ...rest,
      headers: { authorization: auth, "content-type": "application/json", ...(idempotenceKey ? { "idempotence-key": idempotenceKey } : {}) },
      signal: AbortSignal.timeout(15000),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error(`yookassa ${path} ${r.status}: ${(j as { description?: string } | null)?.description ?? ""}`);
    return j;
  }

  return {
    /** idempotenceKey: один ключ = один платёж (повтор запроса не создаёт второй). */
    async createPayment(o: PaymentOrder, idempotenceKey: string) {
      const j = await call("/payments", { method: "POST", body: JSON.stringify(paymentBody(o, cfg)), idempotenceKey });
      const p = toRemotePayment(j);
      const url = p.confirmationUrl;
      if (!url) throw new Error("yookassa: no confirmation_url");
      return { paymentId: p.id, redirectUrl: url };
    },
    async getPayment(id: string): Promise<RemotePayment> {
      if (!/^[\w-]{10,64}$/.test(id)) throw new Error("yookassa: bad payment id");
      return toRemotePayment(await call(`/payments/${id}`));
    },
  };
}

/* ---------------- проверка источника уведомлений ---------------- */

/** IP-адреса, с которых ЮKassa шлёт уведомления: https://yookassa.ru/developers/using-api/webhooks#ip */
export const YOOKASSA_IPS = [
  "185.71.76.0/27", "185.71.77.0/27", "77.75.153.0/25", "77.75.156.11/32", "77.75.156.35/32", "77.75.154.128/25", "2a02:5180::/32",
];

function ipv4ToInt(ip: string): number | null {
  const p = ip.split(".");
  if (p.length !== 4) return null;
  let n = 0;
  for (const x of p) {
    if (!/^\d{1,3}$/.test(x) || Number(x) > 255) return null;
    n = n * 256 + Number(x);
  }
  return n;
}

function ipv6Prefix(ip: string): number[] | null {
  if (!ip.includes(":")) return null;
  const [head, tail = ""] = ip.split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const fill = ip.includes("::") ? Array(8 - h.length - t.length).fill("0") : [];
  const all = [...h, ...fill, ...t];
  if (all.length !== 8) return null;
  return all.map((x) => parseInt(x || "0", 16));
}

export function ipInRanges(ipRaw: string, ranges = YOOKASSA_IPS): boolean {
  const ip = ipRaw.trim().replace(/^::ffff:/i, "");
  for (const r of ranges) {
    const [net, bitsS] = r.split("/");
    const bits = Number(bitsS);
    if (net.includes(":")) {
      const a = ipv6Prefix(ip), b = ipv6Prefix(net);
      if (!a || !b) continue;
      let ok = true;
      for (let i = 0; i < 8 && ok; i++) {
        const take = Math.max(0, Math.min(16, bits - i * 16));
        if (!take) break;
        const mask = (0xffff << (16 - take)) & 0xffff;
        ok = (a[i] & mask) === (b[i] & mask);
      }
      if (ok) return true;
    } else {
      const a = ipv4ToInt(ip), b = ipv4ToInt(net);
      if (a === null || b === null) continue;
      const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
      if (((a & mask) >>> 0) === ((b & mask) >>> 0)) return true;
    }
  }
  return false;
}
