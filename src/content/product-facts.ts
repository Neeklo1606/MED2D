/**
 * Фактические сведения о товарах для карточки, микроразметки и llms.txt.
 * Источник: таблица заказчика «МедФорм для сайта» (assets/drive/sheets/medform-dlya-saita.csv, docs/drive-inventory.md).
 * Состав ткани в таблице не заполнен: TBD до данных фабрики. Каталог (цены, цвета, размеры) остаётся в src/catalog/data.ts.
 */
import type { Product } from "@/catalog/data";
import { sizeRange } from "@/catalog/variants";
import { isTbd, TBD } from "./seller";

export interface ProductFacts {
  /** Полное название из таблицы заказчика */
  fullName: string;
  description: string;
  features: string[];
  composition: string;
  care: string;
  /** Размерный ряд по таблице заказчика */
  sizes: string;
}

const CARE = "Машинная стирка до 40 °C, лёгкая глажка.";

export const PRODUCT_FACTS: Record<string, ProductFacts> = {
  anorak: {
    fullName: "Анорак SCAPULA, рубашка медицинская хирургическая",
    description: "Хирургическая рубашка прямого кроя в стиле анорак без застёжки: надевается через голову, свободный силуэт не сковывает движений в операционной и на приёме.",
    features: ["Пол: унисекс", "Силуэт: прямой, свободный", "Застёжка: без застёжки, надевается через голову", "Рукав: короткий", "Вырез: V-образный", "Карманы: большой карман-кенгуру и нагрудный"],
    composition: TBD, care: CARE, sizes: "S-M, L-XL",
  },
  joggers: {
    fullName: "Джоггеры FEMUR, брюки медицинские хирургические",
    description: "Медицинские брюки-джоггеры унисекс с эластичным поясом и регулировочным шнуром, низ на резинке со стоппером.",
    features: ["Пол: унисекс", "Силуэт: прямой", "Пояс: эластичный, с регулировочным шнуром", "Низ: на эластичной резинке со стоппером", "Карманы: 2 глубоких боковых и 2 набедренных карго"],
    composition: TBD, care: CARE, sizes: "S-M, L-XL",
  },
  halat: {
    fullName: "Халат оверсайз COLUMNA, медицинский унисекс",
    description: "Медицинский халат прямого силуэта на кнопках по лекалам унисекс: одинаково садится на мужскую и женскую фигуру.",
    features: ["Пол: унисекс", "Силуэт: прямой, свободный", "Застёжка: центральная на кнопках", "Рукав: длинный, втачной", "Воротник: классический отложной (английский)", "Карманы: 2 нижних и нагрудный, боковые прорези для доступа к карманам брюк"],
    composition: TBD, care: CARE, sizes: "XS, S-M, L-XL",
  },
  tshirt: {
    fullName: "Футболка оверсайз: MODUS VIVENDI, SAPIENTI SAT, MEDICA MENTE",
    description: "Футболка прямого свободного силуэта с круглым вырезом, подходит как нижний слой под медицинский костюм.",
    features: ["Силуэт: прямой, свободный", "Рукав: короткий", "Вырез: круглый"],
    composition: TBD, care: CARE, sizes: "one size",
  },
  cap: {
    fullName: "Шапочка медицинская",
    description: "Медицинская шапочка анатомической формы с регулировкой объёма, универсальный размер.",
    features: ["Форма: анатомическая", "Регулировка объёма", "Размер: универсальный"],
    composition: TBD, care: CARE, sizes: "one size",
  },
  dokerka: {
    fullName: "Докерка TEMPORALE, головной убор медицинский",
    description: "Докерка без козырька плотно сидит по окружности головы, жёсткий отворот впитывает пот в зоне лба.",
    features: ["Без козырька", "Плотная посадка по окружности головы", "Жёсткий отворот, впитывает пот в зоне лба", "Размер: универсальный"],
    composition: TBD, care: "Ручная стирка до 30 °C.", sizes: "one size",
  },
  sabo: {
    fullName: "Сабо MEDFORM",
    description: "Лёгкие влагостойкие сабо из резины, легко моются.",
    features: ["Материал: резина", "Лёгкие и влагостойкие", "Легко моются"],
    composition: "Резина", care: "Легко чистятся и быстро сохнут.", sizes: "36-45",
  },
  lanyard: {
    fullName: "Шнурок для телефона и пропуска",
    description: "Плетёный шнурок из паракорда с регулируемой длиной, фирменным брелоком и металлическим держателем для чехла телефона.",
    features: ["Материал: паракорд 4 мм", "Длина: регулируется", "В комплекте: фирменный брелок и металлический держатель для чехла"],
    composition: "Паракорд", care: TBD, sizes: "one size",
  },
  shopper: {
    fullName: "Шопер",
    description: "Вместительная непромокаемая сумка для смены: молния, три внутренних кармана, усиленные ручки.",
    features: ["Материал: непромокаемый полипропилен", "Размер: 50×35×15 см", "Застёжка: молния", "Три внутренних кармана", "Усиленные ручки"],
    composition: "Полипропилен", care: "Протирать влажной салфеткой.", sizes: "one size",
  },
  mug: {
    fullName: "Термокружка",
    description: "Термокружка из пищевой нержавеющей стали с двойными стенками и вакуумной изоляцией: тепло до 4 часов, холод до 8 часов.",
    features: ["Материал: пищевая нержавеющая сталь, пищевой пластик", "Двойные стенки с вакуумной изоляцией", "Тепло до 4 часов, холод до 8 часов", "Корпус не нагревается и не запотевает", "В комплекте многоразовая трубочка"],
    composition: "Нержавеющая сталь, пищевой пластик", care: TBD, sizes: "one size",
  },
};

/** Сведения о товаре для страницы, FAQ и llms.txt: непустые поля из админки поверх таблицы заказчика. Неизвестное = null. */
export interface ProductInfo { fullName: string; description: string; features: string[]; composition: string | null; care: string | null; sizes: string }

export function productInfo(p: Pick<Product, "slug" | "title" | "short" | "sizes" | "description" | "composition" | "care">): ProductInfo {
  const f = PRODUCT_FACTS[p.slug];
  const known = (...v: (string | null | undefined)[]) => v.map((x) => x?.trim()).find((x): x is string => !!x && !isTbd(x)) ?? null;
  return {
    fullName: f?.fullName ?? p.title,
    description: known(p.description, f?.description) ?? p.short,
    features: f?.features ?? [],
    composition: known(p.composition, f?.composition),
    care: known(p.care, f?.care),
    // размеры из каталога (их правят в админке) важнее таблицы заказчика
    sizes: p.sizes.length ? sizeRange(p.sizes) : "универсальный",
  };
}
