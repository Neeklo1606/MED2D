import type { Metadata, Viewport } from "next";
import "./globals.css";
import { APP_URL, INDEXING_ENABLED } from "@/lib/env";
import { getField } from "@/content/texts";
import Header from "@/components/Header";
import Toast from "@/components/Toast";
import Footer from "@/components/Footer";
import CookieBanner from "@/components/CookieBanner";
import NavigationProgress from "@/features/app-feel/NavigationProgress";
import ServiceWorker from "@/features/app-feel/ServiceWorker";

export const metadata: Metadata = {
  metadataBase: new URL(APP_URL),
  title: getField("home.seo.title"),
  description: getField("home.seo.description"),
  alternates: { canonical: "/" },
  robots: INDEXING_ENABLED ? undefined : { index: false, follow: false },
  appleWebApp: { capable: true, title: "MEDFORM", statusBarStyle: "default" },
  icons: { apple: "/icons/apple-touch-icon.png", icon: "/icons/icon-192.png" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#f3f3f3" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <head>
        {/* шрифты нужны первому экрану: качаем сразу, не дожидаясь CSS */}
        <link rel="preload" href="/fonts/inter-cyrillic.woff2" as="font" type="font/woff2" crossOrigin="" />
        <link rel="preload" href="/fonts/unbounded-cyrillic.woff2" as="font" type="font/woff2" crossOrigin="" />
      </head>
      <body>
        <NavigationProgress />
        <Header />
        {children}
        <Footer />
        <Toast />
        <CookieBanner ymId={process.env.YM_COUNTER_ID ?? ""} />
        <ServiceWorker buildId={process.env.APP_VERSION ?? "dev"} />
      </body>
    </html>
  );
}
