import type { Metadata } from "next";
import { getField } from "@/content/registry";
import { paymentProvider } from "@/server/providers/payment";
import CheckoutView from "@/shop/CheckoutView";

// способы оплаты зависят от env на сервере (PAYMENTS_PROVIDER), не от сборки
export const dynamic = "force-dynamic";
export const generateMetadata = (): Metadata => ({ title: getField("checkout.seo.title"), robots: { index: false } });

export default function CheckoutPage() {
  return (
    <main className="mx-auto min-h-svh max-w-[1100px] px-5 pb-32 pt-5 md:px-10 md:pt-8 lg:pb-16">
      <h1 className="font-display text-[26px] font-black uppercase leading-[1.05] min-[390px]:text-[28px] md:text-5xl">{getField("checkout.page.title")}</h1>
      <p className="mb-5 mt-2 max-w-xl text-[15px] leading-snug text-muted">{getField("checkout.page.lead")}</p>
      <CheckoutView paymentMethods={paymentProvider().methods} />
    </main>
  );
}
