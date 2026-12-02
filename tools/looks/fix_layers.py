"""Правка слоёв примерочной: халат (прозрачный разрез, верх под халатом) и плечи футболки.

Футболка: слой уже плеч базы, выше плечевого шва видны бежевые «полумесяцы» кожи. Дорисовываем ткань
футболки на эти пиксели (цвет ближайшей ткани), так плечо закрыто, как на настоящей футболке.

Халат:

Слой халата вырезан со снимка, где модель была в майке и леггинсах, и в разрезе халата (грудь, полоса до
подола, нога под правой полой) непрозрачно «зашиты» майка и серые леггинсы. Поэтому с халатом брюки
и верх в разрезе не видны: видна база. Скрипт:
  1) делает разрез халата прозрачным (контур разреза задан вручную по фото, плюс серые пиксели леггинсов
     у подола);
  2) пересобирает top_*__coat.webp: полный слой верха, видимый только в разрезе (под халатом).
Запуск один раз после смены исходных слоёв: python tools/looks/fix_layers.py --src-dir <папка с исходными слоями>
(по умолчанию правит файлы в public/looks/f_front на месте; повторный запуск на уже исправленных безопасен).
"""
import argparse
import json
import os

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
L = os.path.join(ROOT, "public", "looks", "f_front")

# контур разреза (896x1200): левая пола по пуговицам, правая по краю планки; внизу правая пола заходит влево
OPENING = [
    (412, 236), (494, 236), (483, 300), (479, 450), (478, 650), (479, 760), (480, 850),
    (441, 850), (439, 700), (431, 650), (430, 560), (428, 380), (414, 300),
]
GREY_BOXES = [(442, 640, 482, 865), (482, 836, 540, 900)]  # леггинсы в разрезе и нога под правой полой
NOTCHES = (500, 690, 585, 860)  # зубцы по внешнему краю правой полы (на исходнике там была кисть)


def opening_mask(coat: np.ndarray) -> np.ndarray:
    h, w = coat.shape[:2]
    im = Image.new("L", (w, h), 0)
    ImageDraw.Draw(im).polygon(OPENING, fill=255)
    m = np.asarray(im) > 127
    rgb = coat[..., :3]
    v, sat = rgb.mean(-1), rgb.max(-1) - rgb.min(-1)
    grey = (v < 0.84) & (sat < 0.08) & (coat[..., 3] > 0.5)
    for x0, y0, x1, y1 in GREY_BOXES:
        box = np.zeros_like(m)
        box[y0:y1, x0:x1] = True
        m |= ndimage.binary_dilation(grey & box, iterations=2) & box
    # крошки ткани по краю полы после удаления серого: закрываем разрез и убираем мелкие островки халата
    m = ndimage.binary_closing(m, iterations=3) | m
    rest = (coat[..., 3] > 0.5) & ~m
    lab, n = ndimage.label(rest)
    if n > 1:
        sizes = ndimage.sum(rest, lab, range(1, n + 1))
        m |= np.isin(lab, 1 + np.where(sizes < 400)[0])
    return m


def close_notches(coat: np.ndarray) -> np.ndarray:
    """Зубцы по краю полы: закрываем контур и закрашиваем ближайшим цветом ткани."""
    x0, y0, x1, y1 = NOTCHES
    a = coat[..., 3] > 0.5
    box = np.zeros_like(a)
    box[y0:y1, x0:x1] = True
    closed = ndimage.binary_closing(np.pad(a, 20), iterations=9)[20:-20, 20:-20]
    add = closed & ~a & box
    if not add.any():
        return coat
    _, (iy, ix) = ndimage.distance_transform_edt(~a, return_indices=True)
    out = coat.copy()
    out[add, :3] = coat[iy[add], ix[add], :3]
    out[add, 3] = 1
    return out


def fix_tee_shoulders(src_dir: str):
    """Бежевые полумесяцы кожи базы над плечами футболки -> ткань футболки."""
    base = np.asarray(Image.open(os.path.join(L, "base.webp")).convert("RGB")).astype(np.float32) / 255
    for f in ("top_tshirt_white.webp",):
        lay = np.asarray(Image.open(os.path.join(src_dir, f)).convert("RGBA")).astype(np.float32) / 255
        a = lay[..., 3] > 0.5
        r, g, b = base[..., 0], base[..., 1], base[..., 2]
        skin = (r - b > 0.05) & (r > g) & ~a
        band = np.zeros_like(a)
        band[225:310] = True
        xs = np.arange(a.shape[1])
        band &= (np.abs(xs - 460) > 72)[None, :]
        near = ndimage.binary_dilation(a, iterations=22)
        add = ndimage.binary_closing(skin & band & near, iterations=2) & band & near & ~a
        _, (iy, ix) = ndimage.distance_transform_edt(~a, return_indices=True)
        out = lay.copy()
        out[add, :3] = lay[iy[add], ix[add], :3]
        out[add, 3] = 1
        Image.fromarray((out * 255).round().astype(np.uint8), "RGBA").save(os.path.join(L, f), quality=90, method=6)
        print(f, "плечи:", int(add.sum()), "px")


def cover_coat_shoulders():
    """Плечи базы (кожа) шире халата: по верхнему краю плеч халата видна бежевая полоска. Халат
    дорисовывается на эти пиксели цветом ближайшей ткани (только плечи, не шея)."""
    p = os.path.join(L, "coat_halat_white.webp")
    coat = np.asarray(Image.open(p).convert("RGBA")).astype(np.float32) / 255
    base = np.asarray(Image.open(os.path.join(L, "base.webp")).convert("RGB")).astype(np.float32)
    a = coat[..., 3]
    solid = a > 0.92
    near = ndimage.binary_dilation(a > 0.5, iterations=7) & ~solid
    skin = (base[..., 0] - base[..., 2] > 8) & (base[..., 0] > 120)
    yy, xx = np.mgrid[0:a.shape[0], 0:a.shape[1]]
    zone = (yy > 200) & (yy < 420) & ((xx < 380) | (xx > 518))
    fill = ndimage.binary_dilation(near & skin & zone, iterations=1) & ~solid
    _, (iy, ix) = ndimage.distance_transform_edt(~solid, return_indices=True)
    out = coat.copy()
    out[fill, :3] = coat[iy[fill], ix[fill], :3]
    out[fill, 3] = 1
    Image.fromarray((out * 255).round().astype(np.uint8), "RGBA").save(p, quality=90, method=6)
    print("плечи халата:", int(fill.sum()), "px")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src-dir", default=L, help="папка с исходными слоями (халат и футболка)")
    ap.add_argument("--coat-shoulders", action="store_true", help="только закрыть кожу по краю плеч халата")
    args = ap.parse_args()
    if args.coat_shoulders:
        cover_coat_shoulders()
        return
    fix_tee_shoulders(args.src_dir)
    coat = np.asarray(Image.open(os.path.join(args.src_dir, "coat_halat_white.webp")).convert("RGBA")).astype(np.float32) / 255
    coat = close_notches(coat)
    m = opening_mask(coat)
    soft = ndimage.gaussian_filter(m.astype(np.float32), 1.2)
    out = coat.copy()
    out[..., 3] = coat[..., 3] * (1 - soft)
    Image.fromarray((out * 255).round().astype(np.uint8), "RGBA").save(os.path.join(L, "coat_halat_white.webp"), quality=90, method=6)
    # верх под халатом: виден только в разрезе (немного шире, чтобы не было щели по краю полы)
    under = ndimage.gaussian_filter(ndimage.binary_dilation(m, iterations=4).astype(np.float32), 1.2)
    man = json.load(open(os.path.join(L, "manifest.json")))
    for l in man["layers"]:
        if l["slot"] == "top" and l.get("src_under_coat"):
            top = np.asarray(Image.open(os.path.join(L, l["src"])).convert("RGBA")).astype(np.float32) / 255
            t = top.copy()
            t[..., 3] = top[..., 3] * under
            Image.fromarray((t * 255).round().astype(np.uint8), "RGBA").save(os.path.join(L, l["src_under_coat"]), quality=90, method=6)
    print("разрез:", int(m.sum()), "px")


if __name__ == "__main__":
    main()
