/**
 * Названия по правкам заказчика (24.12): коллекция и футболки, у которых название и подпись зависят от цвета.
 * Товар «футболка» в каталоге один (три цвета): корзина, остатки и заказы считаются по нему, меняется только название.
 * Принтов на фото футболок нет, соответствие цвет -> изречение задано заказчиком (его «голубая» = наш синий).
 */
export const PRINTS: Record<string, { name: string; motto: string }> = {
  white: { name: "MODUS VIVENDI", motto: "Образ жизни" },
  grey: { name: "SAPIENTI SAT", motto: "Умному достаточно" },
  blue: { name: "MEDICA MENTE", motto: "Лечи разумом, а не лекарствами" },
};

const printOf = (slug: string, color?: string | null) => (slug === "tshirt" && color ? PRINTS[color] : undefined);

/** Название вещи в выбранном цвете. */
export const itemTitle = (p: { slug: string; title: string }, color?: string | null) => {
  const print = printOf(p.slug, color);
  return print ? `Футболка ${print.name}` : p.title;
};

/** Подпись-перевод в кавычках; null у вещей без изречения. */
export const itemMotto = (slug: string, color?: string | null) => {
  const print = printOf(slug, color);
  return print ? `«${print.motto}»` : null;
};

/** Первая коллекция: OSSA — от латинского «кости», основа бренда. Футболки, обувь и аксессуары в неё не входят. */
// в названии коллекции заказчика тире; в текстах сайта тире не используем
export const COLLECTION = { full: "OSSA, Collection 01", line: "Коллекция OSSA", slugs: ["anorak", "joggers", "halat", "dokerka"] };
export const inCollection = (slug: string) => COLLECTION.slugs.includes(slug);
