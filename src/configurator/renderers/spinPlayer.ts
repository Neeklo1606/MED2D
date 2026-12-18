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
export interface SpinSource { key: string; frames: number; v: number; w: number; h: number; rest?: number }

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

export class SpinPlayer {
  private spin: SpinSource | null = null;
  private url: (key: string, i: number, v: number) => string;
  private cb: SpinCallbacks;
  private imgs: (HTMLImageElement | null)[] = [];
  private ready = 0;
  private loading = false;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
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
    // кадры прошлого образа отпускаем: 72 раскодированных кадра — около 170 МБ памяти
    if (this.spin) { const old = this.spin; for (let i = 0; i < old.frames; i++) cache.delete(this.url(old.key, i, old.v)); }
    this.spin = spin;
    this.imgs = spin ? new Array(spin.frames).fill(null) : [];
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

  attach(canvas: HTMLCanvasElement | null) {
    this.canvas = canvas;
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
    const pump = () => {
      if (this.spin !== spin || next >= order.length) return;
      const i = order[next++];
      void loadImage(this.url(spin.key, i, spin.v)).then((img) => {
        if (this.spin !== spin) return;
        if (img && !this.imgs[i]) {
          this.imgs[i] = img;
          this.ready++;
          this.cb.onProgress(this.ready, n, this.coarseReady);
          this.drawnKey = "";
          this.render();
        }
        pump();
      });
    };
    for (let k = 0; k < 6; k++) pump();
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
    this.spin = null;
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

  /** Рисует текущее положение. false — рисовать нечего (кадры ещё не пришли). */
  private draw(): boolean {
    const { ctx, canvas, spin } = this;
    if (!ctx || !canvas || !spin || !this.ready) return false;
    const n = spin.frames, p = this.wrap(this.cur);
    // ближайшие загруженные кадры снизу и сверху (пока точных нет — смешиваем дальние)
    let lo = Math.floor(p), hi = lo + 1, dl = 0, dh = 0;
    while (!this.imgs[((lo % n) + n) % n] && dl < n) { lo--; dl++; }
    while (!this.imgs[hi % n] && dh < n) { hi++; dh++; }
    const A = this.imgs[((lo % n) + n) % n], B = this.imgs[hi % n];
    if (!A && !B) return false;
    let f = hi > lo ? (p - lo) / (hi - lo) : 0;
    f = f * f * (3 - 2 * f); // S-кривая: у краёв почти чистый кадр, «двоение» только в середине перехода
    if (f < 0.01) f = 0;
    if (f > 0.99) f = 1;
    const key = `${spin.key}|${lo}|${hi}|${f.toFixed(3)}`;
    if (key === this.drawnKey) return true;
    this.drawnKey = key;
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
