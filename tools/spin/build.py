"""360° образа из видео поворота модели (Kling, Magnific Video и т.п.).

Видео: модель стоит и делает один полный оборот на месте, камера неподвижна, фон студийный.
Скрипт сам находит конец оборота (кадр, похожий на первый), берёт 72 кадра через равные углы (5°),
выравнивает их под фото примерочной этого образа (масштаб и положение по совпадению первого кадра с фото, цвет)
и пишет public/looks/spin/<ключ>/00.webp..71.webp и запись в public/looks/spin/index.json.

Ключ образа: <верх>.<брюки или none>[.halat], id слоёв как в public/looks/f_front/manifest.json:
    python tools/spin/build.py video.mp4 --top anorak_navy --bottom joggers_pink
    python tools/spin/build.py video.mp4 --top tshirt_white --bottom joggers_navy --coat
Флаги: --frames 72 (5°; плеер смешивает соседние кадры), --reuse (готовые кадры -> чётные, напр. 72 -> 144), --light-odd (нечётные в 2/3 размера, в покое только чётные), --reverse (если модель крутится против часовой), --full (видео ровно один оборот),
--start/--end (секунды), --keep-bg (оставить студийный фон, без вырезания), --dry (только отчёт и превью кадров, без записи в public).
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "looks"))
from matte import matte_frame  # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
LOOKS = os.path.join(ROOT, "public", "looks", "f_front")
OUT = os.path.join(ROOT, "public", "looks", "spin")
W, H = 896, 1200          # кадр фото примерочной
OW, OH = 672, 900         # кадр 360° (на экране модель до ~450 px шириной: хватает и для ретины)


def save_frame(im: Image.Image, path: str):
    """Кадр 360° в webp. У прозрачного кадра почти прозрачные и почти непрозрачные пиксели прижаты к 0/255,
    канал прозрачности сжат проще: кадр ~12 КБ вместо ~22 при том же виде."""
    if im.mode != "RGBA":
        im.save(path, quality=74, method=6)
        return
    a = np.asarray(im).copy()
    a[a[..., 3] < 10] = 0
    a[a[..., 3] > 245, 3] = 255
    Image.fromarray(a, "RGBA").save(path, quality=74, alpha_quality=50, method=6)


def rgb(path: str) -> np.ndarray:
    return np.asarray(Image.open(path).convert("RGB")).astype(np.float32) / 255


def rgba(path: str) -> np.ndarray:
    return np.asarray(Image.open(path).convert("RGBA")).astype(np.float32) / 255


def compose(top: str | None, bottom: str | None, coat: bool) -> np.ndarray:
    """Фото образа как в примерочной: база + брюки + верх (под халатом обрезанный) + халат."""
    man = json.load(open(os.path.join(LOOKS, "manifest.json")))
    by = {l["id"]: l for l in man["layers"]}
    base = rgba(os.path.join(LOOKS, by["base"]["src"]))  # база прозрачная: кладём на фон страницы
    img = base[..., :3] * base[..., 3:] + np.array([0xF3, 0xF3, 0xF3], np.float32) / 255 * (1 - base[..., 3:])
    order = []
    if bottom:
        order.append(by[bottom].get("src_under_coat") if coat and by[bottom].get("src_under_coat") else by[bottom]["src"])
    if top:
        order.append(by[top].get("src_under_coat") if coat and by[top].get("src_under_coat") else by[top]["src"])
    if coat:
        order.append(by["halat_white"]["src"])
    for f in order:
        lay = rgba(os.path.join(LOOKS, f))
        a = lay[..., 3:4]
        img = img * (1 - a) + lay[..., :3] * a
    return img


CLEAN = os.path.join(ROOT, "public", "looks", "clean")


def look_photo(top: str | None, bottom: str | None, coat: bool) -> np.ndarray:
    """Фото образа, которое видит покупатель: чистое (tools/looks/clean.py), если есть, иначе из слоёв."""
    key = ".".join([top or "none", bottom or "none"] + (["halat"] if coat else []))
    path = os.path.join(CLEAN, f"{key}.webp")
    return rgb(path) if os.path.exists(path) else compose(top, bottom, coat)


def _gray(img: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    g = np.asarray(Image.fromarray((img * 255).astype(np.uint8)).convert("L").resize(size, Image.BILINEAR)).astype(np.float32)
    return (g - g.mean()) / (g.std() + 1e-6)


def register(frame: np.ndarray, ref: np.ndarray) -> tuple[float, float, float, float]:
    """Масштаб и сдвиг кадра видео к фото примерочной: первый кадр image-to-video почти совпадает с исходником.
    Старт: исходник вписан по ширине и по центру по высоте (как при дополнении до 9:16), затем перебор
    масштаба и сдвига по корреляции уменьшенных кадров. Возвращает s, tx, ty и корреляцию 0..1."""
    fh, fw, _ = frame.shape
    k = 4  # работаем в 1/4 размера фото
    rw, rh = W // k, H // k
    r = _gray(ref, (rw, rh))
    s0 = W / fw
    ty0 = (H - fh * s0) / 2
    best = (-1.0, s0, 0.0, ty0)
    pil = Image.fromarray((frame * 255).astype(np.uint8)).convert("L")

    def corr(s: float, tx: float, ty: float) -> float:
        im = pil.transform((rw, rh), Image.AFFINE, (1 / (s / k), 0, -tx / s, 0, 1 / (s / k), -ty / s), resample=Image.BILINEAR)
        g = np.asarray(im).astype(np.float32)
        g = (g - g.mean()) / (g.std() + 1e-6)
        return float((g * r).mean())

    for scale in np.linspace(0.85, 1.15, 31):
        s = s0 * scale
        for dx in range(-48, 49, 8):
            for dy in range(-48, 49, 8):
                tx, ty = (W - fw * s) / 2 + dx, (H - fh * s) / 2 + dy
                c = corr(s, tx, ty)
                if c > best[0]:
                    best = (c, s, tx, ty)
    c, s, tx, ty = best
    for step in (4, 2, 1):  # уточнение сдвига и масштаба
        for ds in (-0.004, 0, 0.004):
            for dx in (-step, 0, step):
                for dy in (-step, 0, step):
                    cc = corr(s * (1 + ds), tx + dx, ty + dy)
                    if cc > c:
                        c, s, tx, ty = cc, s * (1 + ds), tx + dx, ty + dy
    return s, tx, ty, c


def extract(video: str, tmp: str, start: float | None, end: float | None, fps: int) -> list[str]:
    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error"]
    if start is not None:
        cmd += ["-ss", str(start)]
    cmd += ["-i", video]
    if end is not None:
        cmd += ["-t", str(end - (start or 0))]
    cmd += ["-vf", f"fps={fps}", os.path.join(tmp, "%05d.png")]
    subprocess.run(cmd, check=True)
    return sorted(os.path.join(tmp, f) for f in os.listdir(tmp) if f.endswith(".png"))


def motion_range(video: str, thr: float = 0.35) -> tuple[float, float]:
    """Секунды начала и конца движения (генераторы стоят на месте первые и последние ~1 с)."""
    out = subprocess.run(["ffmpeg", "-v", "error", "-i", video, "-vf", "fps=24,scale=90:160,format=gray", "-f", "rawvideo", "-"],
                         check=True, capture_output=True).stdout
    d = np.frombuffer(out, np.uint8).reshape(-1, 160, 90).astype(np.float32)
    m = ndimage.uniform_filter1d(np.abs(np.diff(d, axis=0)).mean((1, 2)), 5)
    moving = np.where(m > thr)[0]
    if not len(moving):
        return 0.0, len(d) / 24
    return max(0.0, moving[0] / 24 - 0.05), (moving[-1] + 2) / 24


def small(path: str) -> np.ndarray:
    im = Image.open(path).convert("L").resize((64, 96), Image.BILINEAR)
    a = np.asarray(im).astype(np.float32) / 255
    return (a - a.mean()) / (a.std() + 1e-6)


def loop_end(paths: list[str]) -> tuple[int, float]:
    """Конец оборота: самый похожий на первый кадр во второй половине видео."""
    f0 = small(paths[0])
    n = len(paths)
    best, score = n, -1.0
    for i in range(int(n * 0.55), n):
        s = float((small(paths[i]) * f0).mean())
        if s > score:
            best, score = i, s
    return best, score


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video", nargs="?")
    ap.add_argument("--export", metavar="PNG", help="сохранить фото образа (исходный кадр для генератора видео) и выйти")
    ap.add_argument("--top")
    ap.add_argument("--bottom")
    ap.add_argument("--coat", action="store_true")
    ap.add_argument("--frames", type=int, default=72)
    ap.add_argument("--reverse", action="store_true")
    ap.add_argument("--full", action="store_true", help="видео ровно один оборот, конец не искать")
    ap.add_argument("--trim", action="store_true", help="обрезать неподвижные начало и конец (с --full: видео с концом = началом)")
    ap.add_argument("--start", type=float)
    ap.add_argument("--end", type=float)
    ap.add_argument("--fps", type=int, default=24)
    ap.add_argument("--dry", action="store_true")
    ap.add_argument("--keep-bg", action="store_true")
    ap.add_argument("--reuse", action="store_true", help="взять готовые кадры (их вдвое меньше) как чётные")
    ap.add_argument("--light-odd", action="store_true",
                    help="нечётные кадры в 2/3 размера (видны только в движении): 144 кадра без двойной памяти")
    args = ap.parse_args()
    if not args.top and not args.bottom:
        sys.exit("нужен хотя бы --top или --bottom")

    key = ".".join([args.top or "none", args.bottom or "none"] + (["halat"] if args.coat else []))
    ref = look_photo(args.top, args.bottom, args.coat)
    if args.export:
        Image.fromarray((ref * 255).round().astype(np.uint8)).save(args.export)
        print(f"{key}: фото образа -> {args.export}", file=sys.stderr)
        return
    if not args.video:
        sys.exit("нужно видео или --export")

    tmp = tempfile.mkdtemp(prefix="spin-")
    try:
        if args.trim and args.start is None and args.end is None:
            args.start, args.end = motion_range(args.video)
            print(f"{key}: движение {args.start:.2f}–{args.end:.2f} с", file=sys.stderr)
        paths = extract(args.video, tmp, args.start, args.end, args.fps)
        if len(paths) < args.frames:
            sys.exit(f"мало кадров в видео: {len(paths)}")
        if args.full:
            end, score = len(paths), 1.0
        else:
            end, score = loop_end(paths)
        print(f"{key}: кадров {len(paths)}, оборот до {end} (сходство с первым {score:.2f})", file=sys.stderr)
        if score < 0.6:
            print("  ВНИМАНИЕ: последний кадр оборота мало похож на первый: модель повернулась не полностью "
                  "или сместилась. Проверьте превью; можно задать --end или --full.", file=sys.stderr)
        idx = [round(i * end / args.frames) for i in range(args.frames)]

        v0 = rgb(paths[0])
        s, tx, ty, score0 = register(v0, ref)
        # цвет: генератор слегка смещает тон; одна поправка по всему первому кадру (он совпадает с фото)

        def warp(img: np.ndarray) -> np.ndarray:
            pil = Image.fromarray((img * 255).astype(np.uint8))
            # обратное аффинное: точка выхода (x, y) -> вход ((x - tx) / s, (y - ty) / s)
            out = pil.transform((W, H), Image.AFFINE, (1 / s, 0, -tx / s, 0, 1 / s, -ty / s), resample=Image.BICUBIC,
                                fillcolor=tuple(int(c * 255) for c in ref[5, 5]))
            return np.asarray(out).astype(np.float32) / 255

        warp0 = warp(v0)
        # тон по модели (фон фото — ровный цвет страницы, у видео свой)
        body = np.abs(ref - ref[5, 5]).max(-1) > 0.05
        gain = np.clip(np.median(ref[body], 0) / np.maximum(np.median(warp0[body], 0), 1e-3), 0.9, 1.1)
        err = float(np.abs(warp0 * gain - ref).mean())
        print(f"  масштаб {s:.3f}, сдвиг ({tx:.0f}, {ty:.0f}), цвет x{np.round(gain, 3)}, "
              f"совпадение с фото {score0:.2f}, средняя разница {err * 255:.1f}/255", file=sys.stderr)
        if score0 < 0.85:
            print("  ВНИМАНИЕ: первый кадр видео заметно отличается от фото (поза или кадр). "
                  "Переход фото -> 360° будет с рывком.", file=sys.stderr)

        dst = os.path.join(OUT, key) if not args.dry else os.path.join(tmp, "out")
        # --reuse: прежние кадры (вдвое реже) становятся чётными, считаются только промежуточные
        reuse: dict[int, bytes] = {}
        old_dir = os.path.join(OUT, key)
        idx_old = os.path.join(OUT, "index.json")
        if args.reuse and os.path.isdir(old_dir) and os.path.exists(idx_old):
            prev = json.load(open(idx_old)).get(key, {}).get("frames")
            if prev and prev * 2 == args.frames:
                for k in range(prev):
                    reuse[2 * k] = open(os.path.join(old_dir, f"{k:02d}.webp"), "rb").read()
                print(f"  {prev} прежних кадров -> чётные, считаем {args.frames - prev} промежуточных", file=sys.stderr)
        if os.path.exists(dst):
            shutil.rmtree(dst)
        os.makedirs(dst)
        order = idx if not args.reverse else [idx[0]] + idx[1:][::-1]
        for n, i in enumerate(order):
            if n in reuse:
                open(os.path.join(dst, f"{n:02d}.webp"), "wb").write(reuse[n])
                continue
            fr = warp(rgb(paths[i])) * gain
            if not args.keep_bg:  # модель на прозрачном фоне, как фото примерочной (tools/looks/matte.py)
                fr = matte_frame(np.clip(fr, 0, 1))
            size = (OW, OH) if not (args.light_odd and n % 2) else (OW * 2 // 3, OH * 2 // 3)
            im = Image.fromarray((np.clip(fr, 0, 1) * 255).round().astype(np.uint8)).resize(size, Image.LANCZOS)
            save_frame(im, os.path.join(dst, f"{n:02d}.webp"))
        size = sum(os.path.getsize(os.path.join(dst, f)) for f in os.listdir(dst))
        print(f"  {args.frames} кадров, {size / 1024:.0f} КБ -> {dst}", file=sys.stderr)
        if args.dry:
            sheet = Image.new("RGB", (OW // 4 * 9, OH // 4 * ((args.frames + 8) // 9)), "white")
            for n in range(args.frames):
                im = Image.open(os.path.join(dst, f"{n:02d}.webp")).resize((OW // 4, OH // 4))
                sheet.paste(im, ((n % 9) * OW // 4, (n // 9) * OH // 4))
            prev = os.path.splitext(args.video)[0] + "-spin-preview.png"
            sheet.save(prev)
            print(f"  превью: {prev}", file=sys.stderr)
            return
        idx_path = os.path.join(OUT, "index.json")
        index = json.load(open(idx_path)) if os.path.exists(idx_path) else {}
        index[key] = {"frames": args.frames, "w": OW, "h": OH, "v": int(os.path.getmtime(dst))}
        if args.light_odd:
            index[key]["rest"] = 2  # в покое модель встаёт только на чётный (полноразмерный) кадр
        json.dump(dict(sorted(index.items())), open(idx_path, "w"), indent=2)
        print(f"  index.json: {len(index)} образов с 360°", file=sys.stderr)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
