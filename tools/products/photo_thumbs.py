"""Фото товаров для карточек: вещь на модели из фото-слоёв примерочной (public/looks/f_front).

Кадр — фото модели (база + слой вещи), кадрированное по вещи в квадрат 640x640, как on-model фото
в модных магазинах. Цвета без своего слоя (футболка чёрная, верх и брюки голубые) перекрашиваются
из слоя той же вещи только по пикселям ткани: тон из каталога, складки и тени из яркости фото.

python tools/products/photo_thumbs.py    -> public/products/photo/<slug>-<color>.webp, index.json
"""
import json
import os

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
SRC = os.path.join(ROOT, "public", "looks", "f_front")
OUT = os.path.join(ROOT, "public", "products", "photo")
SIZE = 640

# каталог (src/catalog/data.ts): цвета вещей и HEX; цвет слоя «green» в каталоге «darkgreen»
SCRUB = ["navy", "blue", "emerald", "darkgreen", "lightblue", "pink"]
ITEMS = {"anorak": SCRUB, "joggers": SCRUB, "tshirt": ["white", "black"], "halat": ["white"]}
HEX = {"white": "#F4F4F2", "lightblue": "#81A1D2", "navy": "#1F2B5F", "emerald": "#244F56", "darkgreen": "#28382E",
       "blue": "#2738A2", "pink": "#E5B2BB", "black": "#1B1B1D"}
LAYER_COLOR = {"green": "darkgreen"}
RECOLOR_FROM = {("anorak", "lightblue"): "blue", ("joggers", "lightblue"): "blue", ("tshirt", "black"): "white"}
# что ещё надето на кадре (чтобы верх не был на голых ногах): брюки нейтрального цвета под верхом
UNDER = {"anorak": None, "tshirt": None, "joggers": None, "halat": None}
# кадр по высоте: доля роста модели (строки фото), чтобы все карточки вещи были в одном масштабе
ROWS = {"anorak": (205, 640), "tshirt": (205, 650), "joggers": (480, 1185), "halat": (185, 905)}


def load(f: str) -> np.ndarray:
    fixed = os.path.join(SRC, "relief", "color", f)  # слои с закрытыми дырами маски (tools/relief/build.py)
    return np.asarray(Image.open(fixed if os.path.exists(fixed) else os.path.join(SRC, f)).convert("RGBA")).astype(np.float32) / 255


def srgb_to_lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin_to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def fabric_mask(rgba: np.ndarray) -> np.ndarray:
    """Пиксели ткани в слое: без кожи (руки) и без серых носков; белая ткань — по яркости."""
    a = rgba[..., 3] > 0.5
    rgb = rgba[..., :3]
    skin = (rgb[..., 0] - rgb[..., 2] > 0.07) & (rgb[..., 0] >= rgb[..., 1])
    chroma = rgb.max(-1) - rgb.min(-1)
    med = np.median(rgb[a], axis=0)
    if med.max() - med.min() < 0.06:  # белая или серая ткань
        m = a & ~skin & (rgb.mean(-1) > 0.45)
    else:
        m = a & ~skin & (chroma > 0.06)
    m = ndimage.binary_fill_holes(ndimage.binary_opening(m, iterations=1))
    return ndimage.gaussian_filter(m.astype(np.float32), 0.6)


def recolor(rgb: np.ndarray, mask: np.ndarray, hex_: str) -> np.ndarray:
    lin = srgb_to_lin(rgb)
    lum = lin @ np.array([0.2126, 0.7152, 0.0722])
    shade = lum / max(np.median(lum[mask > 0.5]), 1e-4)
    shade = ndimage.median_filter(shade, 5)  # без тонких линий от швов маски
    if lum.mean() > 0.5 and np.mean(srgb_to_lin(np.array([int(hex_[i:i + 2], 16) / 255 for i in (1, 3, 5)]))) < 0.05:
        # светлая ткань в тёмный цвет: мелкие перепады яркости (швы закрытой дыры) видны как линии,
        # оставляем только крупные складки
        shade = ndimage.gaussian_filter(shade, 4)
    shade = np.clip(shade, 0, 2.2) ** 0.85  # тени мягче: тёмная ткань не проваливается в чёрное
    tgt = srgb_to_lin(np.array([int(hex_[i:i + 2], 16) / 255 for i in (1, 3, 5)]))
    new = lin_to_srgb(tgt[None, None, :] * shade[..., None])
    return rgb * (1 - mask[..., None]) + new * mask[..., None]


def close_notches(lay: np.ndarray, rows: tuple[int, int]) -> np.ndarray:
    """У футболки на плечах в слое выемки (через них видна кожа): закрываем по контуру в полосе плеч
    цветом ближайшей ткани. Внутренние дыры (грудь) не трогаем: там видна белая майка базы."""
    a = lay[..., 3] > 0.5
    interior = ndimage.binary_fill_holes(a) & ~a
    closed = ndimage.binary_closing(np.pad(a, 40), iterations=28)[40:-40, 40:-40]
    add = closed & ~a & ~interior
    band = np.zeros_like(a)
    band[rows[0]:rows[1]] = True
    add &= band
    if not add.any():
        return lay
    _, (iy, ix) = ndimage.distance_transform_edt(~a, return_indices=True)
    out = lay.copy()
    out[add, :3] = lay[iy[add], ix[add], :3]
    out[add, 3] = 1
    return out


def hide_shoulders(comp: np.ndarray, layer_a: np.ndarray) -> np.ndarray:
    """Плечи базы выше плечевого шва футболки (полумесяцы кожи) закрашиваем фоном; шею не трогаем."""
    r, g, b = comp[..., 0], comp[..., 1], comp[..., 2]
    skin = (r - b > 0.05) & (r > g) & (layer_a < 0.5)
    band = np.zeros_like(skin)
    band[225:310] = True
    cx = 460
    xs = np.arange(skin.shape[1])
    band &= (np.abs(xs - cx) > 72)[None, :]
    m = ndimage.binary_dilation(skin & band, iterations=3) & (layer_a < 0.5)
    soft = ndimage.gaussian_filter(m.astype(np.float32), 1.5)[..., None]
    bg = comp[5:40, 5:40].reshape(-1, 3).mean(0)
    return comp * (1 - soft) + bg * soft


def frame(img: np.ndarray, layer_a: np.ndarray, rows: tuple[int, int]) -> Image.Image:
    y0, y1 = rows
    xs = np.where(layer_a[y0:y1].max(0) > 0.5)[0]
    cx = (xs.min() + xs.max()) / 2
    side = max(y1 - y0, (xs.max() - xs.min()) * 1.1)
    cy = (y0 + y1) / 2
    box = (int(cx - side / 2), int(cy - side / 2), int(cx + side / 2), int(cy + side / 2))
    pil = Image.fromarray((np.clip(img, 0, 1) * 255).round().astype(np.uint8), "RGB")
    bg = tuple(int(v) for v in np.asarray(pil)[5:40, 5:40].reshape(-1, 3).mean(0))
    canvas = Image.new("RGB", (box[2] - box[0], box[3] - box[1]), bg)
    canvas.paste(pil, (-box[0], -box[1]))
    return canvas.resize((SIZE, SIZE), Image.LANCZOS)


def main():
    os.makedirs(OUT, exist_ok=True)
    man = json.load(open(os.path.join(SRC, "manifest.json")))
    base = load("base.webp")
    layers = {}
    for l in man["layers"]:
        if l["slot"] != "base":
            slug, color = l["id"].rsplit("_", 1)
            layers[(slug, LAYER_COLOR.get(color, color))] = l["src"]
    done = []
    for slug, colors in ITEMS.items():
        for color in colors:
            src = layers.get((slug, color)) or layers[(slug, RECOLOR_FROM[(slug, color)])]
            recol = (slug, color) not in layers
            lay = load(src) if recol else np.asarray(Image.open(os.path.join(SRC, src)).convert("RGBA")).astype(np.float32) / 255
            rgb = lay[..., :3]
            if slug == "tshirt":
                lay = close_notches(lay, (180, 380))
                rgb = lay[..., :3]
            a = lay[..., 3:4]
            if recol:
                fm = fabric_mask(lay)
                rgb = recolor(rgb, fm, HEX[color])
                # полупрозрачные края закрытых дыр слоя: на тёмном цвете через них просвечивает база
                a = np.maximum(a, fm[..., None])
            comp = base[..., :3] * (1 - a) + rgb * a
            if slug == "tshirt":
                comp = hide_shoulders(comp, lay[..., 3])
            frame(comp, lay[..., 3], ROWS[slug]).save(os.path.join(OUT, f"{slug}-{color}.webp"), quality=84, method=6)
            done.append(f"{slug}-{color}")
    json.dump(sorted(done), open(os.path.join(OUT, "index.json"), "w"))
    print("done", len(done))


if __name__ == "__main__":
    main()
