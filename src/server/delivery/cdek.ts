/**
 * СДЭК API v2: OAuth-токен, поиск города, расчёт тарифов, список ПВЗ.
 * Без server-only и БД: модуль тестируется с подменой fetch.
 * Документация: https://api-docs.cdek.ru/29923741.html
 */

export const CDEK_PROD = "https://api.cdek.ru";
export const CDEK_TEST = "https://api.edu.cdek.ru";

export interface CdekConfig {
  clientId: string;
  clientSecret: string;
  /** Код города отправителя (СДЭК), например 44 = Москва */
  fromCityCode: number;
  base?: string;
  fetch?: typeof fetch;
}

export interface CdekTariff {
  tariff_code: number;
  tariff_name: string;
  delivery_mode: number;
  delivery_sum: number;
  period_min: number;
  period_max: number;
  calendar_min?: number;
  calendar_max?: number;
}

export interface CdekQuote { tariffCode: number; name: string; priceKop: number; daysMin: number; daysMax: number }

export interface PickupPoint { code: string; name: string; address: string; workTime: string; type: string }

/** Режимы доставки СДЭК: 1 дверь-дверь, 2 дверь-склад, 3 склад-дверь, 4 склад-склад, 6 дверь-постамат, 7 склад-постамат. */
const TO_PVZ = new Set([2, 4]);
const TO_DOOR = new Set([1, 3]);

/**
 * Из ответа /v2/calculator/tarifflist выбирает самый дешёвый тариф до ПВЗ и до двери.
 * Посылочные тарифы (136-139 и «Экономичная посылка» 231-234) предпочтительнее, остальные берутся, если посылочных нет.
 */
export function parseTariffs(body: unknown): { pvz: CdekQuote | null; door: CdekQuote | null } {
  const list = (body as { tariff_codes?: CdekTariff[] } | null)?.tariff_codes;
  if (!Array.isArray(list)) return { pvz: null, door: null };
  const valid = list.filter((t) => Number.isFinite(t?.delivery_sum) && t.delivery_sum >= 0 && Number.isInteger(t.delivery_mode));
  const parcel = (t: CdekTariff) => (t.tariff_code >= 136 && t.tariff_code <= 139) || (t.tariff_code >= 231 && t.tariff_code <= 234);
  const pick = (modes: Set<number>): CdekQuote | null => {
    const inMode = valid.filter((t) => modes.has(t.delivery_mode));
    const pool = inMode.some(parcel) ? inMode.filter(parcel) : inMode;
    const best = pool.sort((a, b) => a.delivery_sum - b.delivery_sum || a.period_max - b.period_max)[0];
    if (!best) return null;
    return {
      tariffCode: best.tariff_code, name: best.tariff_name, priceKop: Math.round(best.delivery_sum * 100),
      daysMin: best.calendar_min ?? best.period_min, daysMax: best.calendar_max ?? best.period_max,
    };
  };
  return { pvz: pick(TO_PVZ), door: pick(TO_DOOR) };
}

export function parsePoints(body: unknown): PickupPoint[] {
  if (!Array.isArray(body)) return [];
  return body
    .filter((p) => p && typeof p.code === "string" && p.location)
    .map((p) => ({
      code: p.code as string,
      name: String(p.name ?? p.code),
      address: String(p.location.address ?? p.location.address_full ?? ""),
      workTime: String(p.work_time ?? ""),
      type: String(p.type ?? "PVZ"),
    }));
}

export const daysLabel = (min: number, max: number) => {
  const n = max || min;
  const word = n % 10 === 1 && n % 100 !== 11 ? "день" : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? "дня" : "дней";
  return min && max && min !== max ? `${min}-${max} ${word}` : `${n} ${word}`;
};

const norm = (s: string) => s.trim().toLowerCase().replace(/ё/g, "е").replace(/^(г\.|город)\s*/, "");

export function createCdekClient(cfg: CdekConfig) {
  const base = (cfg.base ?? CDEK_PROD).replace(/\/$/, "");
  const f = cfg.fetch ?? fetch;
  let token: { value: string; until: number } | null = null;
  const cityCache = new Map<string, { code: number | null; at: number }>();
  const pointsCache = new Map<number, { list: PickupPoint[]; at: number }>();
  const TTL = 30 * 60_000;

  async function auth(): Promise<string> {
    if (token && token.until > Date.now()) return token.value;
    const body = new URLSearchParams({ grant_type: "client_credentials", client_id: cfg.clientId, client_secret: cfg.clientSecret });
    const r = await f(`${base}/v2/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body });
    if (!r.ok) throw new Error(`CDEK auth ${r.status}`);
    const j = (await r.json()) as { access_token?: string; expires_in?: number };
    if (!j.access_token) throw new Error("CDEK auth: no token");
    token = { value: j.access_token, until: Date.now() + Math.max(60, (j.expires_in ?? 3600) - 60) * 1000 };
    return token.value;
  }

  async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
    const t = await auth();
    const r = await f(`${base}${path}`, {
      ...init, headers: { authorization: `Bearer ${t}`, "content-type": "application/json", ...(init.headers ?? {}) },
      signal: init.signal ?? AbortSignal.timeout(8000),
    });
    if (r.status === 401) token = null;
    if (!r.ok) throw new Error(`CDEK ${path.split("?")[0]} ${r.status}`);
    return (await r.json()) as T;
  }

  /** Код города СДЭК по названию (первое точное совпадение, иначе первый результат). */
  async function cityCode(city: string): Promise<number | null> {
    const key = norm(city);
    if (key.length < 2) return null;
    const hit = cityCache.get(key);
    if (hit && Date.now() - hit.at < TTL) return hit.code;
    const list = await api<{ code: number; city: string }[]>(`/v2/location/cities?country_codes=RU&size=10&city=${encodeURIComponent(city.trim())}`);
    const exact = list.find((c) => norm(c.city) === key) ?? list[0];
    const code = exact?.code ?? null;
    cityCache.set(key, { code, at: Date.now() });
    return code;
  }

  async function tariffs(toCityCode: number, weightG: number) {
    const body = {
      type: 1,
      currency: 1,
      from_location: { code: cfg.fromCityCode },
      to_location: { code: toCityCode },
      packages: [{ weight: Math.max(100, Math.round(weightG)), length: 30, width: 25, height: Math.min(40, 5 + Math.ceil(weightG / 400) * 3) }],
    };
    return parseTariffs(await api("/v2/calculator/tarifflist", { method: "POST", body: JSON.stringify(body) }));
  }

  async function points(toCityCode: number): Promise<PickupPoint[]> {
    const hit = pointsCache.get(toCityCode);
    if (hit && Date.now() - hit.at < TTL) return hit.list;
    const list = parsePoints(await api(`/v2/deliverypoints?country_code=RU&type=PVZ&city_code=${toCityCode}`));
    pointsCache.set(toCityCode, { list, at: Date.now() });
    return list;
  }

  return { auth, cityCode, tariffs, points };
}

export type CdekClient = ReturnType<typeof createCdekClient>;

/** Клиент из env; null, если ключей нет. CDEK_TEST=true направляет запросы в учебный контур api.edu.cdek.ru. */
export function cdekFromEnv(env: NodeJS.ProcessEnv = process.env): CdekClient | null {
  const clientId = env.CDEK_CLIENT_ID?.trim();
  const clientSecret = env.CDEK_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return createCdekClient({
    clientId, clientSecret,
    fromCityCode: Number(env.CDEK_FROM_CITY_CODE) || 44,
    base: env.CDEK_API_BASE || (env.CDEK_TEST === "true" ? CDEK_TEST : CDEK_PROD),
  });
}
