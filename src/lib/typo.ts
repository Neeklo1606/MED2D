/**
 * Типографика: короткие слова не висят в конце строки.
 * Пробел после предлогов, союзов и частиц, перед тире и между числом и единицей
 * заменяется неразрывным (U+00A0). Текст и его смысл не меняются.
 */
const NB = " ";
const SHORT = "в|во|и|с|со|к|ко|на|по|за|от|до|из|о|об|обо|у|а|но|не|ни|для|при|без|под|над|про|как|что|или|же|ли|бы|то|их|ее|её|мы|вы|он|я";
const AFTER_SHORT = new RegExp(`(^|[\\s(«"—])(${SHORT}) (?=\\S)`, "giu");
const BEFORE = / (—|–|₽|руб\.|мск|см|кг|г\.|шт\.|%)(?=$|[\s.,;:!?)»])/gu;
const NUM_WORD = /(\d) (?=[а-яёa-z₽%])/giu;
const PARTICLE = / (же|ли|бы)(?=$|[\s.,;:!?)»])/giu;

export function typo(s: string): string {
  if (!s || s.length < 3) return s;
  let out = s;
  // дважды: «и в работе» — оба коротких слова подряд
  out = out.replace(AFTER_SHORT, `$1$2${NB}`).replace(AFTER_SHORT, `$1$2${NB}`);
  return out.replace(BEFORE, `${NB}$1`).replace(NUM_WORD, `$1${NB}`).replace(PARTICLE, `${NB}$1`);
}
