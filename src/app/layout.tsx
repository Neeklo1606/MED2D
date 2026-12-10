import type { Metadata, Viewport } from "next";
import "./globals.css";
import { APP_URL, INDEXING_ENABLED } from "@/lib/env";
import { catalogSnapshot } from "@/catalog/data";
import { contentOverrides, getField } from "@/content/registry";
import LiveData from "@/components/LiveData";
import SiteOnly from "@/components/SiteOnly";
import Header from "@/components/Header";
import Toast from "@/components/Toast";
import Footer from "@/components/Footer";
import CookieBanner from "@/components/CookieBanner";
import NavigationProgress from "@/features/app-feel/NavigationProgress";
import ServiceWorker from "@/features/app-feel/ServiceWorker";

// правки из админки попадают на витрину не позже чем через 60 с даже без revalidatePath (аудит C3)
export const revalidate = 60;

export const generateMetadata = (): Metadata => ({
  metadataBase: new URL(APP_URL),
  title: getField("home.seo.title"),
  description: getField("home.seo.description"),
  alternates: { canonical: "/" },
  robots: INDEXING_ENABLED ? undefined : { index: false, follow: false },
  appleWebApp: { capable: true, title: "MEDFORM", statusBarStyle: "default" },
  icons: { apple: "/icons/apple-touch-icon.png", icon: "/icons/icon-192.png" },
});

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#f3f3f3" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>
        <LiveData content={contentOverrides()} catalog={catalogSnapshot().version === "static" ? null : catalogSnapshot()}>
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
