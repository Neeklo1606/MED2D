/**
 * Кадры первого экрана: сжатые файлы лежат в памяти все, раскодированы только соседи текущего кадра.
 *
 * Раньше раскодированными держались все кадры (150 × 8 МБ): Safari терял их и показывал каждый второй.
 * Теперь окно ±AHEAD кадров плюс редкая сетка на случай быстрого пролистывания: памяти в 6 раз меньше,
 * а движение идёт полной частотой кадров в любом браузере.
 */
const AHEAD = 10;
const GRID = 12;

export class HeroFrames {
  private blobs: (Blob | null)[];
  private bitmaps = new Map<number, ImageBitmap>();
  private busy = new Set<number>();
  private alive = true;
  private at = 0;

  constructor(private count: number, private url: (i: number) => string, private step: number, private onReady: () => void) {
    this.blobs = new Array(count).fill(null);
  }

  /** Грубо → точно: каждый 12-й, 4-й, 2-й, затем остальные. Неудачный файл пробуем ещё раз. */
  load(threads = 5) {
    const order: number[] = [], seen = new Set<number>();
    for (const s of [GRID, 4, 2, 1]) {
      if (s < this.step) break;
      for (let i = 0; i < this.count; i += s) if (!seen.has(i)) { seen.add(i); order.push(i); }
    }
    if (!seen.has(this.count - 1)) order.splice(1, 0, this.count - 1);
    let next = 0;
    const worker = async () => {
      while (this.alive && next < order.length) {
        const i = order[next++];
        for (let k = 0; k < 2 && this.alive && !this.blobs[i]; k++) {
          try { const r = await fetch(this.url(i)); if (r.ok) this.blobs[i] = await r.blob(); } catch { /* вторая попытка */ }
        }
        if (this.blobs[i] && this.wanted(i)) void this.decode(i);
      }
    };
    for (let k = 0; k < threads; k++) void worker();
  }

  private wanted(i: number) { return i % GRID === 0 || i === this.count - 1 || Math.abs(i - this.at) <= AHEAD; }

  private async decode(i: number) {
    const blob = this.blobs[i];
    if (!blob || this.busy.has(i) || this.bitmaps.has(i)) return;
    this.busy.add(i);
    try {
      const bmp = await createImageBitmap(blob);
      if (!this.alive || !this.wanted(i)) bmp.close();
      else { this.bitmaps.set(i, bmp); this.onReady(); }
    } catch { /* битый кадр пропускаем: рисуется соседний */ } finally { this.busy.delete(i); }
  }

  /** Раскодированный кадр, ближайший к i; соседей готовит заранее, дальние отпускает. */
  near(i: number): { i: number; bmp: ImageBitmap } | null {
    this.at = i;
    for (const [k, b] of this.bitmaps) if (!this.wanted(k)) { b.close(); this.bitmaps.delete(k); }
    for (let d = 0; d <= AHEAD; d++) for (const k of d ? [i + d, i - d] : [i]) if (k >= 0 && k < this.count) void this.decode(k);
    for (let d = 0; d < this.count; d++) for (const k of d ? [i - d, i + d] : [i]) { const b = this.bitmaps.get(k); if (b) return { i: k, bmp: b }; }
    return null;
  }

  destroy() {
    this.alive = false;
    for (const b of this.bitmaps.values()) b.close();
    this.bitmaps.clear();
    this.blobs = [];
  }
}
