import type { Metadata } from "next";
import Link from "next/link";
import { desc, inArray } from "drizzle-orm";
import { fieldId, registry } from "@/content/registry";
import { requireAdmin } from "@/server/admin/auth";
import { db, schema } from "@/server/db";
import { resetContent, restoreRevision, saveContent } from "../../_actions/content";
import { btn, input, PageHead } from "../../_ui/ui";
import ScrollActive from "../../_ui/ScrollActive";
import ContentEditor from "./ContentEditor";

export const metadata: Metadata = { title: "Тексты сайта" };

const PAGES: Record<string, { label: string; url: string | null }> = {
  global: { label: "Общее: шапка, подвал, ошибки", url: "/" },
  home: { label: "Главная", url: "/" },
  catalog: { label: "Каталог и примерочная", url: "/catalog" },
  product: { label: "Карточка товара", url: "/product/anorak" },
  cart: { label: "Корзина", url: "/cart" },
  checkout: { label: "Оформление заказа", url: "/checkout" },
  order: { label: "Страница заказа", url: null },
  about: { label: "О бренде", url: "/about" },
  buyers: { label: "Покупателям", url: "/buyers" },
  contacts: { label: "Контакты", url: "/contacts" },
  team: { label: "Заказ на отделение", url: "/team-order" },
  faq: { label: "Вопросы и ответы", url: "/faq" },
  account: { label: "Личный кабинет", url: "/account" },
  legal: { label: "Документы", url: "/legal/offer" },
};

const SECTIONS: Record<string, string> = {
  seo: "SEO", hero: "Первый экран", header: "Шапка", footer: "Подвал", nav: "Меню", cookies: "Cookies", errors: "Ошибки", staging: "Плашка",
  card: "Карточка", grid: "Сетка", stage: "Примерочная", total: "Итого", toast: "Уведомления", sizeChart: "Таблица размеров", looks: "Образы",
  photo: "Фото", form: "Форма", field: "Поля формы", consent: "Согласия", section: "Разделы", summary: "Итог", page: "Страница",
  empty: "Пусто", line: "Строка", info: "Характеристики", buy: "Покупка", gallery: "Галерея", crumbs: "Хлебные крошки", dialog: "Окно",
  faq: "Вопросы", delivery: "Доставка", payment: "Оплата", returns: "Возврат", values: "Ценности", production: "Производство",
  features: "Преимущества", preview: "Примерочная на главной", products: "Товары", about: "О бренде", buyers: "Покупателям", cta: "Призыв",
  ask: "Окно «Узнать цену»", story: "Первый экран", palette: "Палитра", login: "Вход", orders: "Заказы", profile: "Профиль", addresses: "Адреса",
  team: "Заказ на отделение", pay: "Оплата заказа", paid: "Заказ оплачен",
  next: "Что дальше", pending: "Заглушка",
};

export default async function ContentPage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string }> }) {
  await requireAdmin("content");
  const sp = await searchParams;
  const q = sp.q?.trim().toLowerCase().slice(0, 80) ?? "";
  const pages = [...new Set(registry.map((d) => d.page))];
  const page = q ? null : sp.page && pages.includes(sp.page) ? sp.page : "home";

  const overrides = await db.select().from(schema.contentField);
  const over = new Map(overrides.map((o) => [o.id, o]));
  const value = (id: string, def: string) => over.get(id)?.value ?? def;
  const fields = registry.filter((d) => (page ? d.page === page : [fieldId(d), d.label, value(fieldId(d), d.default)].some((s) => s.toLowerCase().includes(q))));
  const ids = fields.map(fieldId);
  const revisions = ids.length ? await db.select().from(schema.contentRevision).where(inArray(schema.contentRevision.fieldId, ids)).orderBy(desc(schema.contentRevision.at), desc(schema.contentRevision.id)) : [];
  const sections = [...new Set(fields.map((d) => `${d.page}.${d.section}`))];
  const editedOn = (pg: string) => overrides.filter((o) => o.id.startsWith(`${pg}.`)).length;

  return (
    <>
      <PageHead title="Тексты сайта" lead="Каждый текст сайта как отдельное поле. Изменения видны на сайте в течение минуты." />
      <form method="get" className="mb-4 flex max-w-[560px] gap-2">
        <input className={input} type="search" name="q" defaultValue={q} placeholder="Найти текст или поле" aria-label="Поиск по текстам" />
        <button className={btn.dark}>Найти</button>
      </form>
      <ScrollActive label="Страницы сайта" className="no-scrollbar relative -mx-4 mb-5 flex gap-1.5 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
        {pages.map((pg) => (
          <Link key={pg} href={`/admin/content?page=${pg}`} aria-current={page === pg ? "page" : undefined}
            className={`shrink-0 rounded-full px-3.5 py-2 text-[13px] font-medium ${page === pg ? "bg-ink text-white" : "border border-line bg-surface"}`}>
            {PAGES[pg]?.label ?? pg}{editedOn(pg) ? <span className="ml-1 opacity-60">· {editedOn(pg)}</span> : null}
          </Link>
        ))}
      </ScrollActive>
      {page && PAGES[page]?.url && <p className="-mt-2 mb-4 text-sm"><a className={btn.link} href={PAGES[page].url!} target="_blank" rel="noreferrer">Открыть страницу на сайте</a></p>}
      {q && <p className="mb-4 text-sm text-muted">Найдено полей: {fields.length}</p>}

      <div className="space-y-6">
        {sections.map((sec) => {
          const [pg, s] = sec.split(".");
          return (
            <section key={sec} aria-labelledby={`sec-${sec}`}>
              <h2 id={`sec-${sec}`} className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-muted">
                {q ? `${PAGES[pg]?.label ?? pg} / ` : ""}{SECTIONS[s] ?? s}
              </h2>
              <div className="grid gap-3 xl:grid-cols-2">
                {fields.filter((d) => d.page === pg && d.section === s).map((d) => {
                  const id = fieldId(d);
                  const o = over.get(id);
                  return (
                    <ContentEditor key={id} id={id} label={d.label} hint={d.hint} maxLength={d.maxLength}
                      value={value(id, d.default)} def={d.default} edited={o ? { by: o.updatedBy, at: o.updatedAt.toISOString() } : null}
                      revisions={revisions.filter((r) => r.fieldId === id).slice(0, 10).map((r) => ({ id: r.id, after: r.after, by: r.by, at: r.at.toISOString(), restore: restoreRevision.bind(null, r.id) }))}
                      save={saveContent.bind(null, id)} reset={resetContent.bind(null, id)} />
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
