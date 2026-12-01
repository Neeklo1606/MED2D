/**
 * Слой фото-примерочной -> товар каталога. SKU в каталоге пока нет (до этапа БД),
 * поэтому вариант товара = slug + цвет каталога, как в корзине и в ссылке образа.
 * Цвет слоя «green» в каталоге называется «darkgreen».
 *
 * Несопоставленных слоёв нет. Цвета каталога без слоя (брюки голубые, футболка чёрная)
 * остаются выбираемыми и покупаемыми, на модели вместо них плашка «скоро».
 */
export interface LayerSku { slug: string; color: string }

export const LAYER_TO_SKU: Record<string, LayerSku> = {
  anorak_navy: { slug: "anorak", color: "navy" },
  anorak_pink: { slug: "anorak", color: "pink" },
  anorak_blue: { slug: "anorak", color: "blue" },
  anorak_emerald: { slug: "anorak", color: "emerald" },
  anorak_green: { slug: "anorak", color: "darkgreen" },
  anorak_lightblue: { slug: "anorak", color: "lightblue" },
  tshirt_white: { slug: "tshirt", color: "white" },
  joggers_navy: { slug: "joggers", color: "navy" },
  joggers_pink: { slug: "joggers", color: "pink" },
  joggers_blue: { slug: "joggers", color: "blue" },
  joggers_emerald: { slug: "joggers", color: "emerald" },
  joggers_green: { slug: "joggers", color: "darkgreen" },
  halat_white: { slug: "halat", color: "white" },
};

/** Обратная таблица: "anorak.darkgreen" -> "anorak_green". */
export const SKU_TO_LAYER: Record<string, string> = Object.fromEntries(
  Object.entries(LAYER_TO_SKU).map(([id, s]) => [`${s.slug}.${s.color}`, id]),
);
