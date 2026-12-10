import type { Metadata } from "next";
import Link from "next/link";
import { asc, sql } from "drizzle-orm";
import { requireAdmin } from "@/server/admin/auth";
import { db, schema } from "@/server/db";
import { deleteColor, saveColor } from "../../../_actions/catalog";
import ActionForm from "../../../_ui/ActionForm";
import { btn, Card, Field, input, PageHead } from "../../../_ui/ui";

export const metadata: Metadata = { title: "Цвета" };

export default async function ColorsPage() {
  await requireAdmin("catalog");
  const c = schema.color;
  const rows = await db.select({ slug: c.slug, name: c.name, hex: c.hex, used: sql<number>`(select count(*)::int from variant where variant.color_slug = color.slug)` })
    .from(c).orderBy(asc(c.name));
  return (
    <>
      <Link href="/admin/catalog" className="mb-3 inline-flex min-h-11 items-center text-sm text-muted hover:text-ink">Каталог</Link>
      <PageHead title="Цвета" lead="Палитра для вариантов товаров. Код цвета не меняется, название и оттенок можно править." />
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {rows.map((r) => (
          <li key={r.slug} className="rounded-[var(--radius-card)] border border-line bg-card p-4">
            <ActionForm action={saveColor} inline submitClass={`${btn.ghost} min-h-10 px-4 text-sm`} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="slug" value={r.slug} />
              <span className="mb-1 size-9 shrink-0 rounded-full border border-line" style={{ background: r.hex }} aria-hidden />
              <Field label={`${r.slug} · вариантов ${r.used}`} className="min-w-0 flex-1"><input name="name" defaultValue={r.name} maxLength={40} className={`${input} min-h-10 text-sm`} /></Field>
              <Field label="HEX" className="w-28"><input name="hex" defaultValue={r.hex} pattern="#[0-9a-fA-F]{6}" className={`${input} min-h-10 text-sm`} /></Field>
            </ActionForm>
            {r.used === 0 && <ActionForm action={deleteColor.bind(null, r.slug)} submit="Удалить" confirm="Удалить цвет?" submitClass={`${btn.danger} min-h-9 px-3 text-sm`} />}
          </li>
        ))}
      </ul>
      <Card title="Новый цвет" className="mt-6 max-w-[640px]">
        <ActionForm action={saveColor} submit="Добавить">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Код (латиница)"><input name="slug" required pattern="[a-z0-9\-]{2,30}" className={input} placeholder="olive" /></Field>
            <Field label="Название"><input name="name" required maxLength={40} className={input} placeholder="оливковый" /></Field>
            <Field label="HEX"><input name="hex" required pattern="#[0-9a-fA-F]{6}" className={input} placeholder="#6B7A3A" /></Field>
          </div>
        </ActionForm>
      </Card>
    </>
  );
}
