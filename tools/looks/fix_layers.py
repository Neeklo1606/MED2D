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


V_NECK = [(412, 236), (496, 236), (455, 447)]
SS = 4  # вырез рисуется с запасом разрешения: ровный сглаженный край  # вырез халата до первой пуговицы (ниже халат застёгнут)
LEFT_BUTTONS = [(421, 447), (421, 528), (421, 607)]  # пуговицы на левой поле: под правой полой их не видно


def close_front():
    """Халат застёгнут: в исходнике полы не сходились, и щель шла от ворота до подола (в ней были видны
    брюки, «халат нараспашку»). Щель ниже выреза закрывается тканью левой полы (сдвиг строки), край
    правой полы с пуговицами ложится сверху с мягкой тенью. Верх под халатом виден только в V-вырезе."""
    p = os.path.join(L, "coat_halat_white.webp")
    coat = np.asarray(Image.open(p).convert("RGBA")).astype(np.float32) / 255
    out = coat.copy()
    a = coat[..., 3] > 0.5
    _, (iy, ix) = ndimage.distance_transform_edt(~a, return_indices=True)
    for bx, by in LEFT_BUTTONS:  # пуговицы левой полы закрашиваем тканью строкой выше/ниже
        for y in range(by - 7, by + 8):
            out[y, bx - 6:bx + 6, :3] = coat[by - 10 if y < by else by + 10, bx - 6:bx + 6, :3]
    vim = Image.new("L", (coat.shape[1] * SS, coat.shape[0] * SS), 0)
    ImageDraw.Draw(vim).polygon([(x * SS, y * SS) for x, y in V_NECK], fill=255)
    vsoft = np.asarray(vim.resize((coat.shape[1], coat.shape[0]), Image.BOX)).astype(np.float32) / 255
    v = vsoft > 0.5
    filled = np.zeros(a.shape, bool)
    for y in range(240, coat.shape[0]):
        row = out[y, :, 3] > 0.5
        xs = np.nonzero(row[380:540])[0] + 380
        if len(xs) < 2:
            continue
        gaps = np.nonzero(~row[xs.min():xs.max()])[0] + xs.min()
        gaps = gaps[(gaps > 410) & (gaps < 500)]
        if not len(gaps):
            continue
        xl, xr = gaps.min() - 1, gaps.max() + 1  # последний пиксель левой полы, первый правой
        w = xr - xl - 1
        for x in range(xl + 1, xr):
            if vsoft[y, x] > 0.98:
                continue
            sx = x - w - 2  # ткань левой полы левее щели
            out[y, x] = out[y, sx]
            out[y, x, 3] = 1 - vsoft[y, x]  # сглаженный край выреза
            filled[y, x] = True
        # тень от края правой полы на левую
        for k, d in enumerate((0.10, 0.06, 0.03)):
            x = xr - 1 - k
            if filled[y, x]:
                out[y, x, :3] *= 1 - d
    # тень лацкана на верхе: ткань у края выреза чуть темнее
    ring = ndimage.binary_dilation(v, iterations=3) & ~v & filled
    out[ring, :3] *= 0.97
    Image.fromarray((out * 255).round().astype(np.uint8), "RGBA").save(p, quality=82, alpha_quality=70, method=6)
    # верх под халатом: виден только в вырезе (чуть шире, чтобы не было щели по краю лацкана)
    under = ndimage.gaussian_filter(ndimage.binary_dilation(v & ~(out[..., 3] > 0.5), iterations=5).astype(np.float32), 1.2)
    man = json.load(open(os.path.join(L, "manifest.json")))
    for l in man["layers"]:
        if l["slot"] == "top" and l.get("src_under_coat"):
            top = np.asarray(Image.open(os.path.join(L, l["src"])).convert("RGBA")).astype(np.float32) / 255
            t = top.copy()
            t[..., 3] = top[..., 3] * under
            Image.fromarray((t * 255).round().astype(np.uint8), "RGBA").save(os.path.join(L, l["src_under_coat"]), quality=82, alpha_quality=70, method=6)
    # брюки под халатом: выше подола их не видно (широкие карго иначе торчат сбоку из-под халата)
    ca = out[..., 3] > 0.5
    h, w = ca.shape
    cols = np.nonzero(ca.any(0))[0]
    hem = np.full(w, -1)
    for x in cols:
        hem[x] = np.nonzero(ca[:, x])[0].max()
    for x in range(w):  # за краем халата — подол ближайшего столбца
        if hem[x] < 0 and len(cols):
            hem[x] = hem[cols[np.abs(cols - x).argmin()]] if abs(cols - x).min() < 60 else -1
    # рукав кончается выше подола: у боковых столбцов берётся подол соседей (иначе брюки торчат сбоку)
    hem = np.where(hem >= 0, ndimage.maximum_filter1d(hem, 81), hem)
    yy = np.arange(h)[:, None]
    keep =(hem[None, :] < 0) | (yy >= hem[None, :] - 4)
    keep = ndimage.gaussian_filter(keep.astype(np.float32), 1.0)
    man = json.load(open(os.path.join(L, "manifest.json")))
    for l in man["layers"]:
        if l["slot"] == "bottom":
            b = np.asarray(Image.open(os.path.join(L, l["src"])).convert("RGBA")).astype(np.float32) / 255
            b[..., 3] *= keep
            l["src_under_coat"] = l["src"].replace(".webp", "__coat.webp")
            Image.fromarray((b * 255).round().astype(np.uint8), "RGBA").save(os.path.join(L, l["src_under_coat"]), quality=82, alpha_quality=70, method=6)
    json.dump(man, open(os.path.join(L, "manifest.json"), "w"), indent=2, ensure_ascii=False)
    print("халат застёгнут:", int(filled.sum()), "px")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src-dir", default=L, help="папка с исходными слоями (халат и футболка)")
    ap.add_argument("--coat-shoulders", action="store_true", help="только закрыть кожу по краю плеч халата")
    ap.add_argument("--close-front", action="store_true", help="застегнуть халат ниже выреза (на текущих слоях)")
    args = ap.parse_args()
    if args.close_front:
        close_front()
        return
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
