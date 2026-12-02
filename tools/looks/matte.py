"""Модель без студийного фона: вырезается нейросетью (BiRefNet), фон прозрачный, тень у ступней полупрозрачная.

На сайте у примерочной нет «карточки»: модель стоит прямо на фоне страницы, за ней фирменный знак
(макет). Кромка очищается от серого (цвет переднего плана восстанавливается), мягкая тень под
ступнями сохраняется.

    python tools/looks/matte.py --layers base_orig.webp --base base_orig.webp   # слои и база public/looks/f_front/
    python tools/looks/matte.py --spin             # кадры 360° всех образов (public/looks/spin/*)
    python tools/looks/matte.py --spin --key anorak_navy.joggers_pink
    python tools/looks/matte.py --file in.png out.png

Слоям вещей нужна исходная база (со студийным фоном), поэтому --layers идёт до --base. tools/spin/build.py вызывает
matte_frame() для новых кадров сам. Нужны torch, torchvision, transformers, timm, kornia, einops.
"""
import argparse
import json
import os
import sys
import time

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
LOOKS = os.path.join(ROOT, "public", "looks", "f_front")
SPIN = os.path.join(ROOT, "public", "looks", "spin")
BG = np.array([0xF3, 0xF3, 0xF3], np.float32) / 255  # --color-bg (src/styles/tokens.css)

_model = None


def alpha_of(img: np.ndarray) -> np.ndarray:
    """Маска модели 0..1 того же размера (BiRefNet, вход 1024x1024)."""
    global _model
    import torch
    if _model is None:
        from transformers import AutoModelForImageSegmentation
        _model = AutoModelForImageSegmentation.from_pretrained("ZhengPeng7/BiRefNet", trust_remote_code=True).float().eval()
        torch.set_num_threads(os.cpu_count() or 4)
    h, w = img.shape[:2]
    x = np.asarray(Image.fromarray((img * 255).round().astype(np.uint8)).resize((1024, 1024), Image.BICUBIC), np.float32) / 255
    x = (x - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
    t = torch.from_numpy(x.transpose(2, 0, 1)[None].astype(np.float32))
    with torch.no_grad():
        out = _model(t)[-1].sigmoid()[0, 0].numpy()
    return np.asarray(Image.fromarray(out).resize((w, h), Image.BICUBIC)).clip(0, 1)


def _blur_masked(img: np.ndarray, m: np.ndarray, sigma: float) -> np.ndarray:
    num = np.stack([ndimage.gaussian_filter(img[..., c] * m, sigma) for c in range(3)], -1)
    den = ndimage.gaussian_filter(m, sigma)[..., None]
    return num / np.maximum(den, 1e-4)


def cutout(img: np.ndarray, a: np.ndarray) -> np.ndarray:
    """img (HxWx3, 0..1) и маска -> RGBA: модель на прозрачном фоне, тень под ступнями полупрозрачная.
    На сайте за моделью виден фон страницы и фирменный знак (макет)."""
    h, w = a.shape
    hard = ndimage.binary_dilation(a > 0.04, iterations=6)
    bg_old = _blur_masked(img, (~hard).astype(np.float32), 24)  # студийный фон под моделью (оценка)
    # передний план без серой кромки: I = F*a + B*(1-a)  =>  F = (I - B*(1-a)) / a
    am = a[..., None]
    fg = np.where(am > 0.03, (img - bg_old * (1 - am)) / np.maximum(am, 0.03), img).clip(0, 1)
    # тень: насколько пол темнее фона рядом; только у ступней, остальной фон ровный
    lum = lambda x: x @ np.array([0.299, 0.587, 0.114], np.float32)  # noqa: E731
    ratio = ndimage.gaussian_filter(lum(img) / np.maximum(lum(bg_old), 1e-3), 2)
    shade = np.clip(1 - ratio - 0.015, 0, 0.35)
    ys, xs = np.nonzero(a > 0.5)
    floor = np.zeros((h, w), np.float32)
    if len(ys):
        y0 = ys.max() - 0.04 * h
        x0, x1 = xs.min() - 0.08 * w, xs.max() + 0.08 * w
        yy, xx = np.mgrid[0:h, 0:w]
        floor = np.clip((yy - y0) / (0.03 * h), 0, 1) ** 2 * np.clip(np.minimum(xx - x0, x1 - xx) / (0.05 * w), 0, 1)
    shade = ndimage.gaussian_filter(np.minimum(shade, 0.22) * floor, 6)
    # модель поверх тени: тень = чёрный с прозрачностью shade
    alpha = a + shade * (1 - a)
    rgb = fg * am / np.maximum(alpha[..., None], 1e-4)
    return np.dstack([rgb.clip(0, 1), alpha.clip(0, 1)])


def onto_page(img: np.ndarray, a: np.ndarray) -> np.ndarray:
    """То же на ровном фоне страницы (RGB)."""
    c = cutout(img, a)
    return c[..., :3] * c[..., 3:] + BG[None, None] * (1 - c[..., 3:])


def load(path: str) -> np.ndarray:
    return np.asarray(Image.open(path).convert("RGB"), np.float32) / 255


def save(img: np.ndarray, path: str, quality: int = 88):
    """RGB или RGBA (4 канала) в webp; у RGBA прозрачные пиксели без мусора в цвете (меньше файл)."""
    a = (img * 255).round().astype(np.uint8)
    if a.shape[-1] == 4:
        a[a[..., 3] < 10] = 0
        a[a[..., 3] > 245, 3] = 255
        Image.fromarray(a, "RGBA").save(path, quality=quality, alpha_quality=70, method=6)
    else:
        Image.fromarray(a).save(path, quality=quality, method=6)


def matte_frame(img: np.ndarray) -> np.ndarray:
    """Кадр -> RGBA, модель на прозрачном фоне."""
    return cutout(img, alpha_of(img))


def do_base(src: str):
    """src — база со студийным фоном (исходник)."""
    out = matte_frame(load(src))
    dst = os.path.join(LOOKS, "base.webp")
    save(out, dst, 90)
    Image.open(dst).resize((448, 600), Image.LANCZOS).save(os.path.join(LOOKS, "base-m.webp"), quality=86, alpha_quality=90, method=6)
    print("base.webp, base-m.webp", file=sys.stderr)


def do_layers(base_src: str):
    """Слои вещей: в некоторых «зашит» кусок студийного пола (непрозрачный серый у ступней).
    Слой кладётся на исходную базу, модель вырезается, у слоя остаётся только то, что на модели;
    кромка очищается от серого. base_src — база со студийным фоном (до do_base)."""
    base = load(base_src)
    man = json.load(open(os.path.join(LOOKS, "manifest.json")))
    files = sorted({l["src"] for l in man["layers"] if l["slot"] != "base"} |
                   {l["src_under_coat"] for l in man["layers"] if l.get("src_under_coat")})
    for f in files:
        p = os.path.join(LOOKS, f)
        lay = np.asarray(Image.open(p).convert("RGBA"), np.float32) / 255
        la = lay[..., 3:]
        comp = lay[..., :3] * la + base * (1 - la)
        a = alpha_of(comp)
        hard = ndimage.binary_dilation(a > 0.04, iterations=6)
        bg_old = _blur_masked(comp, (~hard).astype(np.float32), 24)
        am = a[..., None]
        fg = np.where(am > 0.03, (comp - bg_old * (1 - am)) / np.maximum(am, 0.03), comp).clip(0, 1)
        na = la[..., 0] * np.clip(a * 1.15, 0, 1)  # внутри модели слой как был, снаружи прозрачный
        rgb = np.where(am < 0.97, fg, lay[..., :3])
        out = np.dstack([rgb, na])
        Image.fromarray((out * 255).round().astype(np.uint8), "RGBA").save(p, quality=90, method=6)
        print(f, file=sys.stderr, flush=True)


def do_spin(keys: list[str]):
    idx_path = os.path.join(SPIN, "index.json")
    idx = json.load(open(idx_path))
    for key in keys or list(idx):
        d = os.path.join(SPIN, key)
        t0 = time.time()
        for f in sorted(x for x in os.listdir(d) if x.endswith(".webp")):
            p = os.path.join(d, f)
            save(matte_frame(load(p)), p, 82)
        idx[key]["v"] = int(time.time())
        json.dump(idx, open(idx_path, "w"), indent=2)
        print(f"{key}: {time.time() - t0:.0f} с", file=sys.stderr, flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", metavar="BASE_ORIG", help="база со студийным фоном")
    ap.add_argument("--spin", action="store_true")
    ap.add_argument("--layers", metavar="BASE_ORIG", help="слои вещей; база со студийным фоном (до --base)")
    ap.add_argument("--key", action="append", default=[])
    ap.add_argument("--file", nargs=2)
    args = ap.parse_args()
    if args.file:
        save(matte_frame(load(args.file[0])), args.file[1])
    if args.layers:
        do_layers(args.layers)
    if args.base:
        do_base(args.base)
    if args.spin:
        do_spin(args.key)


if __name__ == "__main__":
    main()
