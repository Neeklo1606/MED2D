import type { Metadata } from "next";
import { getField } from "@/content/registry";
import { paymentProvider } from "@/server/providers/payment";
import CheckoutView, { type Prefill } from "@/shop/CheckoutView";
import { getCustomer } from "@/server/account/auth";
import { lastOrderContacts, listAddresses } from "@/server/account/data";

// способы оплаты зависят от env на сервере (PAYMENTS_PROVIDER), не от сборки
export const dynamic = "force-dynamic";
export const generateMetadata = (): Metadata => ({ title: getField("checkout.seo.title"), robots: { index: false } });

/** Вошедшему покупателю подставляем контакты из профиля и последнего заказа, сохранённые адреса даём выбрать. */
async function prefill(): Promise<Prefill | null> {
  try {
    const me = await getCustomer();
    if (!me) return null;
    const [addresses, last] = await Promise.all([listAddresses(me.id), lastOrderContacts(me.email)]);
    return {
      name: me.name || last?.customer.name || "", phone: me.phone || last?.customer.phone || "", email: me.email,
      city: addresses[0]?.city || last?.city || "", address: addresses[0]?.address || "",
      addresses: addresses.map((a) => ({ label: a.label || a.city, city: a.city, address: a.address })),
    };
  } catch (e) {
    console.error("[checkout] prefill failed", e);
    return null;
  }
}

export default async function CheckoutPage() {
  const pre = await prefill();
  return (
    <main className="mx-auto min-h-svh max-w-[1100px] px-5 pb-32 pt-5 md:px-10 md:pt-8 lg:pb-16">
      <h1 className="font-display text-[26px] font-black uppercase leading-[1.05] min-[390px]:text-[28px] md:text-5xl">{getField("checkout.page.title")}</h1>
      <p className="mb-5 mt-3 max-w-xl text-base leading-snug text-muted md:text-lg">{getField("checkout.page.lead")}</p>
      <CheckoutView paymentMethods={paymentProvider().methods} prefill={pre} />
    </main>
  );
}
