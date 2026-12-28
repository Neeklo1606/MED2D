import type { Metadata, Viewport } from "next";
import { preload } from "react-dom";
import "./globals.css";
import { APP_URL, INDEXING_ENABLED } from "@/lib/env";
import { catalogSnapshot } from "@/catalog/data";
import { contentOverrides, getField } from "@/content/registry";
import JsonLd from "@/components/JsonLd";
import LiveData from "@/components/LiveData";
import SiteOnly from "@/components/SiteOnly";
import { OG_IMAGE, organizationLd, SITE_NAME, websiteLd } from "@/lib/seo";
import Header from "@/components/Header";
import Toast from "@/components/Toast";
import Footer from "@/components/Footer";
import { getSeller } from "@/server/seller";
import CookieBanner from "@/components/CookieBanner";
import { CONSENT_SCRIPT } from "@/lib/consent";
import NavigationProgress from "@/features/app-feel/NavigationProgress";
import ServiceWorker from "@/features/app-feel/ServiceWorker";

// правки из админки попадают на витрину не позже чем через 60 с даже без revalidatePath (аудит C3)
export const revalidate = 60;

export const generateMetadata = (): Metadata => ({
  metadataBase: new URL(APP_URL),
  title: getField("home.seo.title"),
  description: getField("home.seo.description"),
  applicationName: SITE_NAME,
  openGraph: { type: "website", locale: "ru_RU", siteName: SITE_NAME, title: getField("home.seo.title"), description: getField("home.seo.description"), images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", title: getField("home.seo.title"), description: getField("home.seo.description"), images: [OG_IMAGE.url] },
  verification: {
    ...(process.env.GOOGLE_VERIFICATION ? { google: process.env.GOOGLE_VERIFICATION } : {}),
    ...(process.env.YANDEX_VERIFICATION ? { yandex: process.env.YANDEX_VERIFICATION } : {}),
  },
  robots: INDEXING_ENABLED ? undefined : { index: false, follow: false },
  appleWebApp: { capable: true, title: "MEDFORM", statusBarStyle: "default" },
  icons: { apple: "/icons/apple-touch-icon.png", icon: "/icons/icon-192.png" },
});

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#f3f3f3" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const seller = await getSeller();
  // шрифты нужны на каждой странице (латиница: пробелы, цифры, знаки): грузим параллельно с CSS, а не после него
  for (const f of ["bounded-cyrillic", "inter-cyrillic", "golos-text-cyrillic-500"]) preload(`/fonts/${f}.woff2`, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  return (
    <html lang="ru" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: CONSENT_SCRIPT }} />
      </head>
      <body>
        <LiveData content={contentOverrides()} catalog={catalogSnapshot().version === "static" ? null : catalogSnapshot()}>
          <SiteOnly><JsonLd data={[organizationLd(seller), websiteLd()]} /></SiteOnly>
          <NavigationProgress />
          <SiteOnly><Header /></SiteOnly>
          {children}
          <SiteOnly>
            <Footer />
            <Toast />
            <CookieBanner ymId={process.env.YM_COUNTER_ID ?? ""} />
          </SiteOnly>
          <ServiceWorker buildId={process.env.APP_VERSION ?? "dev"} />
        </LiveData>
      </body>
    </html>
  );
}
