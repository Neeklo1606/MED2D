"""3D-рельеф примерочной из фото-слоёв (public/looks/f_front).

Для базы и каждого слоя: карта глубины (Depth Anything V2 Small, Apache-2.0, CPU) по фото
«база + слой» -> высота поверхности. Силуэт «надувается» по расстоянию до края (края плавно уходят
назад, без «занавесок» при повороте); вещь всегда лежит над телом и над нижними слоями.

Выход в public/looks/f_front/relief/: <имя слоя>.webp — высота, 8 бит (0 = плоскость фото),
base-alpha.webp — маска силуэта базы, relief.json — масштаб.

python tools/relief/build.py            (нужны torch, transformers, scipy, pillow, numpy)
"""
import json
import os
import sys

import numpy as np
import torch
from PIL import Image
from scipy import ndimage
from transformers import AutoImageProcessor, AutoModelForDepthEstimation

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
SRC = os.path.join(ROOT, "public", "looks", "f_front")
OUT = os.path.join(SRC, "relief")
MODEL = "depth-anything/Depth-Anything-V2-Small-hf"

W, H = 896, 1200
SCALE = 2           # карта высот в половинном разрешении (448x600)
R = 70              # px: на каком расстоянии от края поверхность выходит на полную толщину
THICK = 95          # px: толщина тела по центру силуэта (~ 13 см при росте модели ~1125 px = 1.68 м)
RELIEF = 55         # px: вклад нейросетевой глубины (лицо, грудь, складки)
OFF = 5             # px: зазор между слоями (база < брюки < верх < халат)
LEVEL = {"base": 0, "bottom": 1, "top": 2, "coat": 3}

torch.set_num_threads(os.cpu_count() or 4)
proc = AutoImageProcessor.from_pretrained(MODEL)
model = AutoModelForDepthEstimation.from_pretrained(MODEL).eval()


def depth(rgb: Image.Image) -> np.ndarray:
    inp = proc(images=rgb, return_tensors="pt", size={"height": 1036, "width": 770}, do_resize=True, keep_aspect_ratio=False)
    with torch.no_grad():
        d = model(**inp).predicted_depth[None]
    return torch.nn.functional.interpolate(d, size=(H, W), mode="bicubic", align_corners=False)[0, 0].numpy()


def rgba(name: str) -> np.ndarray:
    return np.asarray(Image.open(os.path.join(SRC, name)).convert("RGBA")).astype(np.float32) / 255


def over(bottom: np.ndarray, top: np.ndarray) -> np.ndarray:
    a = top[..., 3:4]
    return bottom[..., :3] * (1 - a) + top[..., :3] * a


def profile(mask: np.ndarray) -> np.ndarray:
    """0 на краю силуэта, 1 в глубине: окружность в сечении (как у цилиндра)."""
    d = ndimage.distance_transform_edt(mask)
    t = np.clip(d / R, 0, 1)
    return np.sqrt(1 - (1 - t) ** 2)


def base_mask(base: np.ndarray, d: np.ndarray) -> np.ndarray:
    """Силуэт модели на студийном фоне: по глубине; у пола (он тоже «близко») — по цвету."""
    n = (d - np.percentile(d, 2)) / (np.percentile(d, 99.5) - np.percentile(d, 2))
    m = n > 0.42
    bg = np.median(np.concatenate([base[:, :40, :3], base[:, -40:, :3]], axis=1), axis=1)  # фон по строкам
    diff = np.abs(base[..., :3] - bg[:, None, :]).sum(-1)
    floor = np.zeros_like(m)
    floor[int(H * 0.8):] = True
    # у пола: только под ногами (колонки ног чуть выше пола), без тени на полу
    legs = ndimage.binary_dilation(m[int(H * 0.78)], iterations=12)
    m = np.where(floor, (diff > 0.10) & (n > 0.3) & legs[None, :], m)
    m = ndimage.binary_opening(m, iterations=2)
    lab, k = ndimage.label(m)
    if k > 1:  # только самая большая область: модель
        sizes = ndimage.sum(m, lab, range(1, k + 1))
        m = lab == (1 + int(np.argmax(sizes)))
    return ndimage.binary_fill_holes(m)


def fit(d: np.ndarray, ref: np.ndarray, where: np.ndarray) -> np.ndarray:
    """Привести глубину композита к шкале базы по неизменившимся пикселям."""
    a, b = np.polyfit(d[where].ravel()[::7], ref[where].ravel()[::7], 1)
    return a * d + b


def save_height(name: str, z: np.ndarray, zmax: float):
    img = Image.fromarray(np.clip(z / zmax * 255, 0, 255).round().astype(np.uint8))
    img = img.resize((W // SCALE, H // SCALE), Image.BILINEAR)
    img.save(os.path.join(OUT, name), lossless=True)


def main():
    os.makedirs(OUT, exist_ok=True)
    man = json.load(open(os.path.join(SRC, "manifest.json")))
    base = rgba("base.webp")
    d0 = depth(Image.fromarray((base[..., :3] * 255).astype(np.uint8)))
    mask = base_mask(base, d0)
    inside = d0[mask]
    lo, hi = np.percentile(inside, 3), np.percentile(inside, 97)
    rel = lambda d: np.clip((d - lo) / (hi - lo), 0, 1)
    zb = profile(mask) * (THICK + RELIEF * rel(d0))
    zb[~mask] = 0
    zmax = THICK + RELIEF + 4 * OFF + 10
    heights = {"base.webp": zb}
    save_height("base.webp", zb, zmax)
    # маска чуть шире тела (захватывает студийный фон): в 3D на боку это светлый ореол, поэтому ужимаем
    a = ndimage.gaussian_filter(ndimage.binary_erosion(mask, iterations=3).astype(np.float32), 0.8)
    Image.fromarray((a * 255).astype(np.uint8)).resize((W // SCALE, H // SCALE), Image.BILINEAR).save(os.path.join(OUT, "base-alpha.webp"), lossless=True)

    # снизу вверх: брюки, верх, халат; каждый слой лежит над огибающей всех нижних слоёв
    order = {"bottom": 0, "top": 1, "coat": 2}
    files = []
    for l in sorted(man["layers"], key=lambda l: order.get(l["slot"], -1)):
        if l["slot"] == "base":
            continue
        files.append((l["slot"], l["src"]))
        if l.get("src_under_coat"):
            files.append((l["slot"], l["src_under_coat"]))
    envelope = {lvl: zb.copy() for lvl in range(4)}  # огибающая слоёв ниже уровня lvl
    fixed = []
    os.makedirs(os.path.join(OUT, "color"), exist_ok=True)
    for slot, f in files:
        lay = rgba(f)
        al = lay[..., 3] > 0.5
        # дыры в маске слоя (белая футболка на белой майке вырезана с дырой на груди): в анфас там видна база,
        # в 3D это щель до тела. Для 3D закрываем дыру пикселями базы: в анфас картинка та же.
        holes = ndimage.binary_fill_holes(al) & ~al
        holes = ndimage.binary_opening(holes, iterations=1)
        if holes.sum() > 200:
            lay = lay.copy()
            lay[holes, :3] = base[holes, :3]
            lay[holes, 3] = 1
            al = al | holes
            Image.fromarray((lay * 255).round().astype(np.uint8), "RGBA").save(os.path.join(OUT, "color", f), quality=90)
            fixed.append(f)
        comp = over(base, lay)
        d = fit(depth(Image.fromarray((comp * 255).astype(np.uint8))), d0, mask & (lay[..., 3] < 0.02))
        own = profile(al) * (THICK + RELIEF * rel(d))
        lvl = LEVEL[slot]
        z = np.maximum(own, envelope[lvl]) + OFF
        # обрыв высоты (стенка до тела) уводим за край вещи на 2-3 ячейки сетки: там слой прозрачный,
        # иначе стенка попадает в ячейку с тканью и край выглядит «лесенкой»
        z[~ndimage.binary_dilation(al, iterations=10)] = 0
        for up in range(lvl + 1, 4):
            envelope[up] = np.maximum(envelope[up], np.where(al, z, 0))
        heights[f] = z
        save_height(f, z, zmax)
        print(f, "ok", file=sys.stderr)

    json.dump({"width": W, "height": H, "zmax_px": zmax, "map_scale": SCALE, "fixed_color": fixed,
               "model": MODEL, "R": R, "thick": THICK, "relief": RELIEF, "off": OFF},
              open(os.path.join(OUT, "relief.json"), "w"), indent=2)
    print("done", len(heights))


if __name__ == "__main__":
    main()
