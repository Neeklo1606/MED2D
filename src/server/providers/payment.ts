import { randomBytes } from "node:crypto";
import type { PaymentMethod } from "@/lib/checkout";
import { APP_URL } from "@/lib/env";
import type { PaymentOrder } from "@/server/payments/receipt";
import { receiptOptionsFromEnv } from "@/server/payments/receipt";
import { createYookassa, type RemotePayment } from "@/server/payments/yookassa";

export type { PaymentOrder };

/**
 * Интерфейс оплаты. PAYMENTS_PROVIDER: none (по умолчанию, оплата после звонка менеджера),
 * yookassa (карты и СБП, чеки 54-ФЗ), test (имитация успешной оплаты для e2e), mock (старый тестовый).
 */
export interface PaymentProvider {
  name: string;
  /** Способы оплаты для выбора в оформлении. Пусто: онлайн-оплаты нет. */
  methods: PaymentMethod[];
  /** null = оплата не нужна (режим заявки). */
  createPayment(order: PaymentOrder): Promise<{ redirectUrl: string; paymentId: string } | null>;
  /** Статус платежа у провайдера (для сверки и уведомлений). */
  getPayment?(id: string): Promise<RemotePayment>;
}

const none: PaymentProvider = { name: "none", methods: [], async createPayment() { return null; } };

const mock: PaymentProvider = {
  name: "mock",
  methods: [],
  async createPayment(o) {
    return { paymentId: `mock-${o.number}`, redirectUrl: `/order/${o.token}?payment=mock` };
  },
};

/** Тестовая оплата: страница /pay/test/<token> с кнопками «Оплатить» и «Отменить». Деньги не списываются. */
const test: PaymentProvider = {
  name: "test",
  methods: ["card", "sbp"],
  async createPayment(o) {
    return { paymentId: `test-${o.number}-${randomBytes(4).toString("hex")}`, redirectUrl: `/pay/test/${o.token}` };
  },
};

function yookassa(): PaymentProvider | null {
  const shopId = process.env.YOOKASSA_SHOP_ID?.trim();
  const secretKey = process.env.YOOKASSA_SECRET_KEY?.trim();
  if (!shopId || !secretKey) return null;
  const client = createYookassa({ shopId, secretKey, appUrl: APP_URL, receipt: receiptOptionsFromEnv() });
  return {
    name: "yookassa",
    methods: ["card", "sbp"],
    createPayment: (o) => client.createPayment(o, `${o.number}-${randomBytes(8).toString("hex")}`),
    getPayment: (id) => client.getPayment(id),
  };
}

let yk: PaymentProvider | null | undefined;

export function paymentProvider(): PaymentProvider {
  switch (process.env.PAYMENTS_PROVIDER) {
    case "yookassa":
      if (yk === undefined) {
        yk = yookassa();
        if (!yk) console.warn("[payments] PAYMENTS_PROVIDER=yookassa, но YOOKASSA_SHOP_ID/YOOKASSA_SECRET_KEY не заданы: оплата после звонка");
      }
      return yk ?? none;
    case "test": return test;
    case "mock": return mock;
    default: return none;
  }
}
