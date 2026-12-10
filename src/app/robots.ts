import type { MetadataRoute } from "next";
import { APP_URL, INDEXING_ENABLED } from "@/lib/env";

export const dynamic = "force-dynamic";

const PRIVATE = ["/admin", "/account", "/api/", "/cart", "/checkout", "/order/", "/pay/"];
/** Поисковые и ИИ-роботы, которым явно разрешён сайт (видимость в Яндекс Нейро/Алисе, ChatGPT, Perplexity, Claude). */
const BOTS = ["Yandex", "YandexBot", "Googlebot", "Bingbot", "GPTBot", "OAI-SearchBot", "ChatGPT-User", "PerplexityBot", "ClaudeBot", "Claude-SearchBot", "Google-Extended"];

export default function robots(): MetadataRoute.Robots {
  if (!INDEXING_ENABLED) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: [
      { userAgent: BOTS, allow: "/", disallow: PRIVATE },
      { userAgent: "*", allow: "/", disallow: PRIVATE },
    ],
    sitemap: `${APP_URL}/sitemap.xml`,
    host: APP_URL,
  };
}
