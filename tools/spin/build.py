"""360° образа из видео поворота модели (Kling, Magnific Video и т.п.).

Видео: модель стоит и делает один полный оборот на месте, камера неподвижна, фон студийный.
Скрипт сам находит конец оборота (кадр, похожий на первый), берёт 36 кадров через равные углы,
выравнивает их под фото примерочной этого образа (масштаб и положение по силуэту, цвет по телу)
и пишет public/looks/spin/<ключ>/00.webp..35.webp и запись в public/looks/spin/index.json.

Ключ образа: <верх>.<брюки или none>[.halat], id слоёв как в public/looks/f_front/manifest.json:
    python tools/spin/build.py video.mp4 --top anorak_navy --bottom joggers_pink
    python tools/spin/build.py video.mp4 --top tshirt_white --bottom joggers_navy --coat
Флаги: --frames 36, --reverse (если модель крутится против часовой), --full (видео ровно один оборот),
--start/--end (секунды), --dry (только отчёт и превью кадров, без записи в public).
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

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
LOOKS = os.path.join(ROOT, "public", "looks", "f_front")
OUT = os.path.join(ROOT, "public", "looks", "spin")
W, H = 896, 1200          # кадр фото примерочной
OW, OH = 672, 900         # кадр 360° (на экране модель до ~450 px шириной: хватает и для ретины)


def rgb(path: str) -> np.ndarray:
    return np.asarray(Image.open(path).convert("RGB")).astype(np.float32) / 255


def rgba(path: str) -> np.ndarray:
    return np.asarray(Image.open(path).convert("RGBA")).astype(np.float32) / 255


def compose(top: str | None, bottom: str | None, coat: bool) -> np.ndarray:
    """Фото образа как в примерочной: база + брюки + верх (под халатом обрезанный) + халат."""
    man = json.load(open(os.path.join(LOOKS, "manifest.json")))
    by = {l["id"]: l for l in man["layers"]}
    img = rgb(os.path.join(LOOKS, by["base"]["src"]))
    order = []
    if bottom:
        order.append(by[bottom]["src"])
    if top:
        order.append(by[top].get("src_under_coat") if coat and by[top].get("src_under_coat") else by[top]["src"])
    if coat:
        order.append(by["halat_white"]["src"])
    for f in order:
        lay = rgba(os.path.join(LOOKS, f))
        a = lay[..., 3:4]
        img = img * (1 - a) + lay[..., :3] * a
    return img


_depth = None


def depth(img: np.ndarray) -> np.ndarray:
    """Глубина (Depth Anything V2 Small, Apache-2.0, CPU): больше = ближе к камере."""
    global _depth
    import torch
    from transformers import AutoImageProcessor, AutoModelForDepthEstimation
    if _depth is None:
        name = "depth-anything/Depth-Anything-V2-Small-hf"
        torch.set_num_threads(os.cpu_count() or 4)
        _depth = (AutoImageProcessor.from_pretrained(name), AutoModelForDepthEstimation.from_pretrained(name).eval())
    proc, model = _depth
    h, w, _ = img.shape
    inp = proc(images=Image.fromarray((img * 255).astype(np.uint8)), return_tensors="pt", size={"height": 518, "width": 392}, do_resize=True, keep_aspect_ratio=False)
    with torch.no_grad():
        d = model(**inp).predicted_depth[None]
    return torch.nn.functional.interpolate(d, size=(h, w), mode="bilinear", align_corners=False)[0, 0].numpy()


def person_mask(img: np.ndarray) -> np.ndarray:
    """Силуэт: по глубине (модель ближе стены); у пола (он тоже близко) только под ногами и по цвету."""
    h, w, _ = img.shape
    d = depth(img)
    n = (d - np.percentile(d, 2)) / (np.percentile(d, 99.5) - np.percentile(d, 2) + 1e-6)
    m = n > 0.42
    edge = max(8, w // 25)
    bg = np.median(np.concatenate([img[:, :edge], img[:, -edge:]], axis=1), axis=1)
    diff = np.abs(img - bg[:, None, :]).sum(-1)
    rows = np.where(m.any(1))[0]
    if len(rows):
        y_feet = int(rows.min() + (rows.max() - rows.min()) * 0.86)
        legs = ndimage.binary_dilation(m[y_feet], iterations=max(4, w // 70))
        floor = np.zeros_like(m)
        floor[y_feet:] = True
        m = np.where(floor, m & (diff > 0.10) & legs[None, :], m)
        # глубина теряет мелкое (голова, кисти), если генератор сделал фон «близким»: добавляем области,
        # заметно отличные от фона по цвету и касающиеся силуэта, выше линии стоп (без тени на полу)
        col = diff > 0.2
        col[y_feet:] = False
        lab, k = ndimage.label(col)
        touch = np.unique(lab[ndimage.binary_dilation(m, iterations=6) & col])
        m = m | np.isin(lab, touch[touch > 0])
    m = ndimage.binary_opening(m, iterations=2)
    lab, k = ndimage.label(m)
    if k > 1:
        sizes = ndimage.sum(m, lab, range(1, k + 1))
        m = lab == (1 + int(np.argmax(sizes)))
    return ndimage.binary_fill_holes(m)


def ref_mask(top: str | None, bottom: str | None, coat: bool) -> np.ndarray:
    """Силуэт фото примерочной: маска базы (tools/relief) и слои вещей."""
    base = np.asarray(Image.open(os.path.join(LOOKS, "relief", "base-alpha.webp")).convert("L").resize((W, H), Image.BILINEAR)) > 127
    man = json.load(open(os.path.join(LOOKS, "manifest.json")))
    by = {l["id"]: l for l in man["layers"]}
    for lid in [top, bottom] + (["halat_white"] if coat else []):
        if lid:
            base |= rgba(os.path.join(LOOKS, by[lid]["src"]))[..., 3] > 0.5
    return base


def bbox(m: np.ndarray):
    """Верх головы, низ стоп и центр корпуса (по верхним 60% силуэта: тень у пола не сдвигает центр)."""
    ys, xs = np.where(m)
    y0, y1 = np.percentile(ys, 0.3), np.percentile(ys, 99.7)
    band = (ys > y0) & (ys < y0 + 0.6 * (y1 - y0))
    return y0, y1, float(np.median(xs[band]))


def bg_field(img: np.ndarray, person: np.ndarray, sigma: float = 40) -> np.ndarray:
    """Плавный цвет фона под всем кадром: фон без человека, «размазанный» нормированной свёрткой."""
    keep = (~ndimage.binary_dilation(person, iterations=12)).astype(np.float32)
    w = ndimage.gaussian_filter(keep, sigma) + 1e-4
    return np.stack([ndimage.gaussian_filter(img[..., c] * keep, sigma) / w for c in range(3)], -1)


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
    ap.add_argument("--frames", type=int, default=36)
    ap.add_argument("--reverse", action="store_true")
    ap.add_argument("--full", action="store_true", help="видео ровно один оборот, конец не искать")
    ap.add_argument("--start", type=float)
    ap.add_argument("--end", type=float)
    ap.add_argument("--fps", type=int, default=24)
    ap.add_argument("--dry", action="store_true")
    args = ap.parse_args()
    if not args.top and not args.bottom:
        sys.exit("нужен хотя бы --top или --bottom")

    key = ".".join([args.top or "none", args.bottom or "none"] + (["halat"] if args.coat else []))
    ref = compose(args.top, args.bottom, args.coat)
    if args.export:
        Image.fromarray((ref * 255).round().astype(np.uint8)).save(args.export)
        print(f"{key}: фото образа -> {args.export}", file=sys.stderr)
        return
    if not args.video:
        sys.exit("нужно видео или --export")
    rm = ref_mask(args.top, args.bottom, args.coat)
    ry0, ry1, rcx = bbox(rm)

    tmp = tempfile.mkdtemp(prefix="spin-")
    try:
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
        vm = person_mask(v0)
        vy0, vy1, vcx = bbox(vm)
        # масштаб по росту, положение по стопам и центру силуэта (камера неподвижна: одно преобразование на все кадры)
        s = (ry1 - ry0) / (vy1 - vy0)
        tx = rcx - s * vcx
        ty = ry1 - s * vy1
        # цвет: по телу первого кадра к фото (генератор видео слегка смещает тон)

        def warp(img: np.ndarray) -> np.ndarray:
            pil = Image.fromarray((img * 255).astype(np.uint8))
            # обратное аффинное: точка выхода (x, y) -> вход ((x - tx) / s, (y - ty) / s)
            out = pil.transform((W, H), Image.AFFINE, (1 / s, 0, -tx / s, 0, 1 / s, -ty / s), resample=Image.BICUBIC,
                                fillcolor=tuple(int(c * 255) for c in ref[5, 5]))
            return np.asarray(out).astype(np.float32) / 255

        def warp_mask(m: np.ndarray) -> np.ndarray:
            pil = Image.fromarray((m * 255).astype(np.uint8))
            out = pil.transform((W, H), Image.AFFINE, (1 / s, 0, -tx / s, 0, 1 / s, -ty / s), resample=Image.BILINEAR, fillcolor=0)
            return np.asarray(out).astype(np.float32) / 255

        warp0 = warp(v0)
        wm0 = warp_mask(vm) > 0.5
        both = rm & wm0
        gain = np.median(ref[both], axis=0) / np.maximum(np.median(warp0[both], axis=0), 1e-3)
        gain = np.clip(gain, 0.85, 1.18)
        # фон: камера неподвижна, поэтому одна плавная поправка тона на все кадры (без вырезания человека:
        # маска на каждом кадре на боковых ракурсах ненадёжна, а потерять модель хуже, чем чуть другой фон)
        offset = bg_field(ref, rm) - bg_field(warp0 * gain, wm0)
        iou = (rm & wm0).sum() / max(1, (rm | wm0).sum())
        print(f"  масштаб {s:.3f}, сдвиг ({tx:.0f}, {ty:.0f}), цвет x{np.round(gain, 3)}, совпадение силуэта с фото {iou:.2f}", file=sys.stderr)
        if iou < 0.8:
            print("  ВНИМАНИЕ: первый кадр видео заметно отличается от фото (поза или кадр). "
                  "Переход фото -> 360° будет с рывком.", file=sys.stderr)

        dst = os.path.join(OUT, key) if not args.dry else os.path.join(tmp, "out")
        if os.path.exists(dst):
            shutil.rmtree(dst)
        os.makedirs(dst)
        order = idx if not args.reverse else [idx[0]] + idx[1:][::-1]
        for n, i in enumerate(order):
            fr = warp(rgb(paths[i])) * gain + offset
            im = Image.fromarray((np.clip(fr, 0, 1) * 255).round().astype(np.uint8)).resize((OW, OH), Image.LANCZOS)
            im.save(os.path.join(dst, f"{n:02d}.webp"), quality=74, method=6)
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
        json.dump(dict(sorted(index.items())), open(idx_path, "w"), indent=2)
        print(f"  index.json: {len(index)} образов с 360°", file=sys.stderr)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
