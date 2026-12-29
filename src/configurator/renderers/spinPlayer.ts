/**
 * Плавный 360°: положение модели — дробный номер кадра, а не целый.
 *
 * - Между соседними кадрами рисуется точное смешивание (A·(1−f) + B·f на холсте), поэтому поворот
 *   идёт непрерывно, а не скачками по 5–10°.
 * - Палец/мышь задают цель, картинка догоняет её с лёгким сглаживанием; после отпускания модель
 *   докручивается по инерции и мягко встаёт на ближайший целый кадр (в покое без смешивания).
 * - Кадры грузятся от грубого к точному: сначала каждый 8-й, потом 4-й, 2-й, все. Пока точных нет,
 *   смешиваются ближайшие загруженные: крутить можно сразу.
 */
export interface SpinSource { key: string; frames: number; v: number; w: number; h: number; rest?: number; tint?: SpinTint;
  /** Контуры модели по кадрам (tools/looks/spin-mask.mjs): ими рисуется подложка под моделью. */
  mask?: string }

/**
 * Обзор, собранный на лету: подложка (модель без цвета ткани) + слои ткани, покрашенные в цвета каталога.
 * Файлы собирает tools/looks/spin-tint.mjs. Так любые верх × брюки × убор крутятся без отдельного ролика.
 */
export interface SpinTint {
  /** Набор кадров; при смене одних цветов кадры не перезагружаются. */
  sheet: string;
  base: (i: number) => string;
  layers: (i: number) => string;
  /** Части ткани в порядке рисования: [x, y, ширина, высота в кадре, y в файле слоёв] и цвет. */
  parts: { rect: readonly [number, number, number, number, number]; hex: string }[];
  /** Аксессуары: лист со всеми кадрами вещи и карта [x, y на листе, ширина, высота, x, y в кадре] или 0. */
  acc?: { slug: string; src: string; map: string; hex?: string }[];
}
type Cell = readonly [number, number, number, number, number, number] | 0;
interface AccSheet { img: HTMLImageElement; map: Cell[] }
type Frame = HTMLImageElement | HTMLCanvasElement;
/** 255 в слое = 1.08 яркости светлой ткани (MAX_SHADE в spin-tint.mjs). */
const MAX_SHADE = 1.08;
/** Белая ткань: тени светлее и чуть теплее, как на фото образов (tools/looks/recolor.mjs). */
const WHITE = "#F4F4F2", WHITE_LIFT = 0.12, WARM = [1, 0.997, 0.99];
/** Лист контуров: ячейка w × h, cols в ряд; ячейка — столбцы left..left+w кадра, уменьшенного до frameW × h. */
const MASK = { w: 145, h: 300, cols: 9, left: 40, frameW: 225 };
/** Сколько собранных кадров держать: два соседних для смешивания и запас на ход назад. */
const COMPOSED = 6;

export interface SpinCallbacks {
  /** Модель повёрнута (виден холст) или стоит прямо (видно фото). */
  onActive: (active: boolean) => void;
  /** Ближайший целый кадр (для data-frame и тестов). */
  onFrame: (i: number, canvas: HTMLCanvasElement | null) => void;
  onProgress: (ready: number, total: number, coarse: boolean) => void;
}

const SMOOTH_MS = 45; // догоняние пальца: меньше — жёстче, больше — «мягче»
const FRICTION_MS = 320; // затухание инерции
const MIN_VEL = 0.0015; // кадров/мс: ниже — останавливаемся и встаём на целый кадр

/** Одна попытка: загрузка + decode(); Safari может отклонить decode() у загруженной картинки, кадр всё равно годен. */
function loadOnce(src: string): Promise<HTMLImageElement | null> {
  const img = new Image();
  img.decoding = "async";
  const loaded = new Promise<boolean>((res) => { img.onload = () => res(true); img.onerror = () => res(false); });
  img.src = src;
  return img.decode().then(() => img, () => loaded.then((ok) => (ok || (img.complete && img.naturalWidth > 0) ? img : null)));
}

/** Хостинг изредка отвечает 502 на отдельный файл: две повторные попытки с паузой. */
const cache = new Map<string, Promise<HTMLImageElement | null>>();
function loadImage(src: string): Promise<HTMLImageElement | null> {
  let p = cache.get(src);
  if (!p) {
    p = (async () => {
      for (const wait of [0, 400, 1200]) {
        if (wait) await new Promise((r) => setTimeout(r, wait));
        const img = await loadOnce(src);
        if (img) return img;
      }
      cache.delete(src);
      return null;
    })();
    cache.set(src, p);
  }
  return p;
}

/** Карты вещей лёгкие (2 КБ), держим все виденные; листы картинок живут, пока вещь на модели. */
const maps = new Map<string, Promise<Cell[] | null>>();
function loadMap(url: string): Promise<Cell[] | null> {
  let p = maps.get(url);
  if (!p) {
    p = fetch(url).then((r) => (r.ok ? (r.json() as Promise<Cell[]>) : null)).catch(() => null);
    maps.set(url, p);
    void p.then((m) => { if (!m) maps.delete(url); });
  }
  return p;
}

export class SpinPlayer {
  private spin: SpinSource | null = null;
  private url: (key: string, i: number, v: number) => string;
  private cb: SpinCallbacks;
  private imgs: (HTMLImageElement | null)[] = [];
  private ready = 0;
  private loading = false;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  /** Холст подложки: силуэт модели цветом фона страницы (цвет берётся из CSS color холста). */
  private under: HTMLCanvasElement | null = null;
  private mask: HTMLImageElement | null = null;
  /** Текущее и целевое положение в кадрах (без деления по модулю: так нет рывка через 0). */
  private cur = 0;
  private target = 0;
  private vel = 0;
  private mode: "idle" | "drag" | "coast" | "tween" = "idle";
  private tween: { from: number; to: number; t0: number; dur: number } | null = null;
  private dragHist: { t: number; x: number }[] = [];
  private raf = 0;
  private last = 0;
  private active = false;
  private shownFrame = 0;
  private drawnKey = "";
  /** Слои ткани к кадрам imgs (только у собираемых обзоров) и последние собранные кадры. */
  private layers: (HTMLImageElement | null)[] = [];
  private composed = new Map<number, HTMLCanvasElement>();
  private scratch: HTMLCanvasElement | null = null;
  /** Загруженные листы аксессуаров текущего обзора. */
  private acc = new Map<string, AccSheet>();

  constructor(url: (key: string, i: number, v: number) => string, cb: SpinCallbacks) {
    this.url = url;
    this.cb = cb;
  }

  get n() { return this.spin?.frames ?? 1; }
  /** Шаг кадров, на которых модель может стоять (полноразмерные). */
  private get rest() { return this.spin?.rest ?? 1; }
  private snap(p: number) { return Math.round(p / this.rest) * this.rest; }
  get frame() { return this.shownFrame; }
  /** Загружен грубый набор (каждый 2-й кадр): можно показывать оборот без заметных скачков. */
  get coarseReady() {
    if (!this.spin) return false;
    for (let i = 0; i < this.n; i += 2) if (!this.imgs[i]) return false;
    return true;
  }

  setSpin(spin: SpinSource | null) {
    if (spin?.key === this.spin?.key && spin?.v === this.spin?.v) return;
    this.composed.clear();
    // тот же набор кадров, другие цвета: перекрашиваем на месте, модель не возвращается к виду спереди
    if (spin?.tint && this.spin?.tint?.sheet === spin.tint.sheet) {
      this.spin = spin;
      this.loadAcc();
      this.drawnKey = "";
      this.render();
      return;
    }
    // кадры прошлого образа отпускаем: 72 раскодированных кадра — около 170 МБ памяти
    if (this.spin) this.forget(this.spin);
    this.spin = spin;
    this.loadMask();
    this.loadAcc();
    this.imgs = spin ? new Array(spin.frames).fill(null) : [];
    this.layers = [];
    this.ready = 0;
    this.loading = false;
    this.cur = this.target = this.vel = 0;
    this.mode = "idle";
    this.tween = null;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.setActive(false);
    this.setFrame(0);
    if (spin) this.cb.onProgress(0, spin.frames, false);
  }

  private urls(spin: SpinSource, i: number) { return spin.tint ? [spin.tint.base(i), spin.tint.layers(i)] : [this.url(spin.key, i, spin.v)]; }

  private forget(spin: SpinSource) {
    for (let i = 0; i < spin.frames; i++) for (const u of this.urls(spin, i)) cache.delete(u);
    if (spin.mask) cache.delete(spin.mask);
  }

  private loadMask() {
    this.mask = null;
    const src = this.spin?.mask;
    if (src) void loadImage(src).then((img) => {
      if (this.spin?.mask !== src) return;
      this.mask = img;
      this.drawnKey = "";
      this.render();
    });
  }

  /** Листы вещей нового образа; снятые вещи отпускаются. Вещь появляется на модели, как только пришёл её лист. */
  private loadAcc() {
    const want = this.spin?.tint?.acc ?? [];
    for (const src of [...this.acc.keys()]) if (!want.some((a) => a.src === src)) { this.acc.delete(src); cache.delete(src); }
    for (const a of want) {
      if (this.acc.has(a.src)) continue;
      void Promise.all([loadImage(a.src), loadMap(a.map)]).then(([img, map]) => {
        if (!img || !map || !this.spin?.tint?.acc?.some((x) => x.src === a.src)) return;
        this.acc.set(a.src, { img, map });
        this.composed.clear();
        this.drawnKey = "";
        this.render();
      });
    }
  }

  /** Аксессуар под точкой текущего кадра (x, y в долях кадра), верхний слой важнее. pad — запас под палец. */
  hit(x: number, y: number, pad = 0.012): string | null {
    const { spin } = this;
    if (!spin?.tint?.acc) return null;
    const X = x * spin.w, Y = y * spin.h, p = pad * spin.w, at = this.wrap(Math.round(this.cur));
    for (const a of [...spin.tint.acc].reverse()) {
      const c = this.acc.get(a.src)?.map[at];
      if (c && X >= c[4] - p && X <= c[4] + c[2] + p && Y >= c[5] - p && Y <= c[5] + c[3] + p) return a.slug;
    }
    return null;
  }

  attach(canvas: HTMLCanvasElement | null, under: HTMLCanvasElement | null = null) {
    this.canvas = canvas;
    this.under = under;
    this.ctx = canvas?.getContext("2d") ?? null;
    this.drawnKey = "";
    this.draw();
  }

  /** Порядок загрузки: шаг 8, 4, 2, 1, внутри шага — от фронтального кадра в обе стороны. */
  load() {
    const spin = this.spin;
    if (!spin || this.loading) return;
    this.loading = true;
    const n = spin.frames, seen = new Set<number>(), order: number[] = [];
    for (const step of [8, 4, 2, 1]) {
      const part: number[] = [];
      for (let i = 0; i < n; i += step) if (!seen.has(i)) { seen.add(i); part.push(i); }
      part.sort((a, b) => Math.min(a, n - a) - Math.min(b, n - b));
      order.push(...part);
    }
    // не больше 6 запросов сразу: грубые кадры приходят первыми, а не вперемешку с точными
    let next = 0;
    // смена одних цветов заменяет this.spin, набор кадров тот же: загрузку продолжаем
    const same = () => this.spin === spin || (!!spin.tint && this.spin?.tint?.sheet === spin.tint.sheet);
    const pump = () => {
      if (!same() || next >= order.length) return;
      const i = order[next++];
      void Promise.all(this.urls(spin, i).map(loadImage)).then(([img, layer]) => {
        if (!same()) return;
        if (img && (layer || !spin.tint) && !this.imgs[i]) {
          if (layer) this.layers[i] = layer;
          this.imgs[i] = img;
          this.ready++;
          this.cb.onProgress(this.ready, n, this.coarseReady);
          this.drawnKey = "";
          this.render();
        }
        pump();
      });
    };
    for (let k = 0; k < (spin.tint ? 4 : 6); k++) pump();
  }

  /* ---------- управление ---------- */

  dragStart(x: number) {
    this.tween = null;
    this.vel = 0;
    this.mode = "drag";
    this.dragHist = [{ t: performance.now(), x }];
    this.kick();
  }

  /** x — координата пальца, framesPerPx — сколько кадров на пиксель; startTarget — цель в момент касания. */
  dragTo(x: number, startX: number, startTarget: number, framesPerPx: number) {
    this.target = startTarget - (x - startX) * framesPerPx;
    const now = performance.now();
    this.dragHist.push({ t: now, x });
    while (this.dragHist.length > 2 && now - this.dragHist[0].t > 90) this.dragHist.shift();
    this.kick();
  }

  dragEnd(framesPerPx: number) {
    const h = this.dragHist, a = h[0], b = h[h.length - 1];
    const dt = b && a ? b.t - a.t : 0;
    // инерция только от «броска»: если палец остановился перед отпусканием, модель тоже стоит
    const fresh = b ? performance.now() - b.t < 60 : false;
    this.vel = dt > 8 && fresh ? (-(b.x - a.x) * framesPerPx) / dt : 0;
    this.vel = Math.max(-0.06, Math.min(0.06, this.vel)); // не больше ~1 оборота в секунду на 72 кадрах
    this.mode = "coast";
    this.kick();
  }

  get targetPos() { return this.target; }

  /** Сдвиг на frames кадров с плавным доворотом (стрелки клавиатуры, rotate()). */
  nudge(frames: number) {
    this.tween = null;
    this.vel = 0;
    this.target = this.snap(this.target + frames);
    this.mode = "coast";
    this.kick();
  }

  /** Полный оборот (или turns оборотов) с плавным разгоном и торможением. */
  play(turns = 1, dur = 3200) {
    if (!this.spin) return;
    const from = this.snap(this.cur);
    this.tween = { from, to: from + turns * this.n, t0: performance.now(), dur };
    this.mode = "tween";
    this.kick();
  }

  stop() {
    this.tween = null;
    this.vel = 0;
    this.target = this.cur;
    this.mode = "coast";
    this.kick();
  }

  reset() {
    this.tween = null;
    this.vel = 0;
    this.cur = this.target = 0;
    this.mode = "idle";
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.render();
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.composed.clear();
    this.acc.clear();
    this.scratch = null;
    this.mask = null;
    const old = this.spin;
    this.spin = null;
    // раскодированные кадры живут в общем кеше модуля: без этого они остаются в памяти после ухода со страницы
    if (old) this.forget(old);
  }

  /* ---------- цикл ---------- */

  private kick() {
    if (this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.raf = 0;
    const dt = Math.min(64, Math.max(1, now - this.last));
    this.last = now;
    let more = true;
    if (this.mode === "tween" && this.tween) {
      const k = Math.min(1, (now - this.tween.t0) / this.tween.dur);
      const e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2; // easeInOutCubic
      this.cur = this.target = this.tween.from + (this.tween.to - this.tween.from) * e;
      if (k >= 1) { this.tween = null; this.mode = "idle"; this.cur = this.target = this.wrap(this.snap(this.cur)); more = false; }
    } else if (this.mode === "drag") {
      this.cur += (this.target - this.cur) * (1 - Math.exp(-dt / SMOOTH_MS));
    } else if (this.mode === "coast") {
      if (Math.abs(this.vel) > MIN_VEL) {
        this.target += this.vel * dt;
        this.vel *= Math.exp(-dt / FRICTION_MS);
      } else {
        this.vel = 0;
        this.target = this.snap(this.target); // в покое — целый полноразмерный кадр, без смешивания
      }
      this.cur += (this.target - this.cur) * (1 - Math.exp(-dt / (SMOOTH_MS * 1.6)));
      if (this.vel === 0 && Math.abs(this.target - this.cur) < 0.004) {
        this.cur = this.target = this.wrap(this.target);
        this.mode = "idle";
        more = false;
      }
    } else {
      more = false;
    }
    this.render();
    if (more) this.raf = requestAnimationFrame(this.tick);
  };

  private wrap(p: number) {
    const n = this.n;
    return ((p % n) + n) % n;
  }

  private render() {
    const p = this.wrap(this.cur);
    const near = Math.round(p) % this.n;
    this.setActive(this.draw());
    this.setFrame(near);
  }

  /** Кадр i для рисования: готовый файл или подложка со слоями ткани в выбранных цветах. */
  private frameAt(i: number): Frame | null {
    const img = this.imgs[i], tint = this.spin?.tint, layer = this.layers[i];
    if (!img || !tint || !layer) return img ?? null;
    const hit = this.composed.get(i);
    if (hit) { this.composed.delete(i); this.composed.set(i, hit); return hit; }
    // самый старый собранный кадр отдаёт свой холст новому
    let out: HTMLCanvasElement | undefined;
    if (this.composed.size >= COMPOSED) { const old = this.composed.keys().next().value!; out = this.composed.get(old); this.composed.delete(old); }
    out ??= document.createElement("canvas");
    if (out.width !== this.spin!.w || out.height !== this.spin!.h) { out.width = this.spin!.w; out.height = this.spin!.h; }
    const c = out.getContext("2d"), s = (this.scratch ??= document.createElement("canvas")), p = s.getContext("2d");
    if (!c || !p) return img;
    c.drawImage(img, 0, 0, out.width, out.height);
    /** Слой, покрашенный в цвет: картинка (серая яркость + маска) -> место в кадре. */
    const paint = (src: HTMLImageElement, sx: number, at: number, w: number, h: number, x: number, y: number, hex: string) => {
      const white = hex.toUpperCase() === WHITE;
      const rgb = [1, 3, 5].map((k, n) => parseInt(hex.slice(k, k + 2), 16) * (white ? WARM[n] : 1));
      s.width = w; s.height = h; // заодно очищает холст
      p.drawImage(src, sx, at, w, h, 0, 0, w, h);
      p.globalCompositeOperation = "multiply";
      p.fillStyle = `rgb(${rgb.map((v) => Math.min(255, Math.round(v * MAX_SHADE))).join(",")})`;
      p.fillRect(0, 0, w, h);
      if (white) {
        p.globalCompositeOperation = "source-atop";
        p.globalAlpha = WHITE_LIFT;
        p.fillStyle = `rgb(${rgb.map(Math.round).join(",")})`;
        p.fillRect(0, 0, w, h);
        p.globalAlpha = 1;
      }
      p.globalCompositeOperation = "destination-in"; // маска слоя: заливка видна только на ткани
      p.drawImage(src, sx, at, w, h, 0, 0, w, h);
      p.globalCompositeOperation = "source-over";
      c.drawImage(s, x, y);
    };
    const acc = (tint.acc ?? []).flatMap((a) => { const m = this.acc.get(a.src), cell = m?.map[i]; return m && cell ? [{ img: m.img, cell, hex: a.hex }] : []; });
    // обувь под штанинами, вещи в руках и на шее поверх одежды
    for (const { img: im, cell: [sx, sy, w, h, x, y], hex } of acc) if (hex) paint(im, sx, sy, w, h, x, y, hex);
    for (const { rect: [x, y, w, h, at], hex } of tint.parts) paint(layer, 0, at, w, h, x, y, hex);
    for (const { img: im, cell: [sx, sy, w, h, x, y], hex } of acc) if (!hex) c.drawImage(im, sx, sy, w, h, x, y, w, h);
    this.composed.set(i, out);
    return out;
  }

  /** Рисует текущее положение. false — рисовать нечего (кадры ещё не пришли). */
  private draw(): boolean {
    const { ctx, canvas, spin } = this;
    if (!ctx || !canvas || !spin || !this.ready) return false;
    const n = spin.frames, p = this.wrap(this.cur);
    // ближайшие загруженные кадры снизу и сверху (пока точных нет — смешиваем дальние)
    let lo = Math.floor(p), hi = lo + 1, dl = 0, dh = 0;
    while (!this.imgs[((lo % n) + n) % n] && dl < n) { lo--; dl++; }
    while (!this.imgs[hi % n] && dh < n) { hi++; dh++; }
    const ia = ((lo % n) + n) % n, ib = hi % n;
    if (!this.imgs[ia] && !this.imgs[ib]) return false;
    let f = hi > lo ? (p - lo) / (hi - lo) : 0;
    f = f * f * (3 - 2 * f); // S-кривая: у краёв почти чистый кадр, «двоение» только в середине перехода
    if (f < 0.01) f = 0;
    if (f > 0.99) f = 1;
    const key = `${spin.key}|${lo}|${hi}|${f.toFixed(3)}`;
    if (key === this.drawnKey) return true;
    this.drawnKey = key;
    const A = f === 1 ? null : this.frameAt(ia), B = f === 0 && A ? null : this.frameAt(ib);
    this.drawUnder(ia, ib, f);
    if (canvas.width !== spin.w) canvas.width = spin.w;
    if (canvas.height !== spin.h) canvas.height = spin.h;
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!A || f === 1) { ctx.drawImage((B ?? A)!, 0, 0, canvas.width, canvas.height); return true; }
    if (!B || f === 0) { ctx.drawImage(A, 0, 0, canvas.width, canvas.height); return true; }
    // точное смешивание с прозрачностью: в холсте цвета хранятся умноженными на альфу, «lighter» их складывает
    ctx.globalAlpha = 1 - f;
    ctx.drawImage(A, 0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = f;
    ctx.drawImage(B, 0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    return true;
  }

  /** Подложка к текущему положению: контуры тех же двух кадров и вещей на модели, смешанные в той же доле. */
  private drawUnder(ia: number, ib: number, f: number) {
    const { under, mask, spin } = this, c = under?.getContext("2d");
    if (!under || !c || !spin) return;
    // вдвое меньше кадра: контур мягкий, лишние пиксели не видны
    const w = spin.w / 2, h = spin.h / 2;
    if (under.width !== w || under.height !== h) { under.width = w; under.height = h; }
    c.globalCompositeOperation = "source-over";
    c.clearRect(0, 0, w, h);
    if (!mask) return;
    const k = w / MASK.frameW;
    for (const [i, alpha] of [[ia, 1 - f], [ib, f]]) {
      if (!alpha) continue;
      c.globalAlpha = alpha;
      c.drawImage(mask, (i % MASK.cols) * MASK.w, Math.floor(i / MASK.cols) * MASK.h, MASK.w, MASK.h, MASK.left * k, 0, MASK.w * k, h);
      for (const { img, map } of this.acc.values()) {
        const cell = map[i];
        if (cell) { const [sx, sy, cw, ch, x, y] = cell; c.drawImage(img, sx, sy, cw, ch, x / 2, y / 2, cw / 2, ch / 2); }
      }
      c.globalCompositeOperation = "lighter"; // доли двух кадров складываются, как и у самих кадров
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = "source-in";
    c.fillStyle = getComputedStyle(under).color;
    c.fillRect(0, 0, w, h);
  }

  private setActive(a: boolean) {
    if (a === this.active) return;
    this.active = a;
    this.cb.onActive(a);
  }

  private setFrame(i: number) {
    if (i === this.shownFrame) return;
    this.shownFrame = i;
    this.cb.onFrame(i, this.canvas);
  }
}
