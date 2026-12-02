"""Чистые фото образов: фото из слоёв (база + вещи) ретушируется нейросетью в цельное студийное фото.

Слои вырезаны из разных снимков, поэтому на стыках бывают огрехи: кожа на плечах, «ступеньки» по краю,
под халатом видны леггинсы базы. Редактор изображений (Replicate, google/nano-banana) получает фото из
слоёв и правит только огрехи: та же модель, поза, кадр, фон и вещи. Результат совмещается с фото из
слоёв (масштаб и сдвиг по совпадению картинок, как в tools/spin/build.py) и пишется в
public/looks/clean/<ключ>.webp (896x1200) + index.json. Примерочная показывает такое фото вместо слоёв.

    python tools/looks/clean.py --all                 # сочетания с халатом и футболкой, готовые пропускаются
    python tools/looks/clean.py --key tshirt_white.joggers_navy.halat --force
    python tools/looks/clean.py --sheet out.png       # лист превью: слои | чистое

Ключ: <верх|none>.<брюки|none>[.halat], id слоёв из public/looks/f_front/manifest.json.
Флаг CACHE_ONLY=1: только перепроверить уже сгенерированные попытки (без новых запросов).
Проверка: кадр (совпадение с фото из слоёв >= 0.9), цвет вещей, контуры каждой вещи (карманы, швы,
корреляция >= 0.45: нейросеть иногда «перерисовывает» брюки без карманов). До 3 попыток, иначе образ
остаётся на слоях и попадает в отчёт.
"""
import argparse
import base64
import io
import json
import os
import sys
import time
import urllib.error
import urllib.request

import numpy as np
from PIL import Image
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..", "..")
sys.path.insert(0, os.path.join(ROOT, "tools", "spin"))
from build import LOOKS, W, H, compose, register  # noqa: E402

OUT = os.path.join(ROOT, "public", "looks", "clean")
CACHE = os.path.join(HERE, "cache")
MODEL = "google/nano-banana"
UA = "medform-looks/1.0"

PROMPT = (
    "This studio photo was assembled from cut-out layers and has retouching defects: visible seams, wrong skin patches "
    "at the shoulders, a grey strip or gaps where garments overlap, notches at garment edges, leggings showing through. "
    "Retouch it into a clean, natural, photorealistic studio photo. Keep EVERYTHING else exactly the same: the same "
    "woman, face, hair, pose, body proportions, position and size in the frame, the same plain light grey background "
    "and lighting, the same garments with the same colours, cut, pockets and seams. Garments sit naturally on the body; "
    "layers overlap like real clothing. Do not redesign the garments: keep the large cargo pockets on the sides of the "
    "trousers, the drawstring cuffs at the ankles, the V-neck, chest pocket and front pocket of the top, the lapels and "
    "buttons of the coat exactly as they are. Do not crop, zoom or move the camera."
)
STRUCT_MIN = 0.45  # корреляция контуров (карманы, швы) по каждой вещи с фото из слоёв: ниже — вещь «перерисована»
ATTEMPTS = 3


def layer_ids() -> tuple[list[str], list[str]]:
    man = json.load(open(os.path.join(LOOKS, "manifest.json")))
    tops = [l["id"] for l in man["layers"] if l["slot"] == "top"]
    bottoms = [l["id"] for l in man["layers"] if l["slot"] == "bottom"]
    return tops, bottoms


def needed(key: str) -> bool:
    """Огрехи слоёв видны с халатом (леггинсы, стыки) и с футболкой (плечи); верх + брюки из слоёв чистые."""
    return key.endswith(".halat") or key.startswith("tshirt_")


def all_keys() -> list[str]:
    tops, bottoms = layer_ids()
    keys = []
    for coat in (False, True):
        for t in tops + ["none"]:
            for b in bottoms + ["none"]:
                if t == "none" and b == "none":
                    continue
                keys.append(".".join([t, b] + (["halat"] if coat else [])))
    return keys


def parse(key: str) -> tuple[str | None, str | None, bool]:
    p = key.split(".")
    return (None if p[0] == "none" else p[0]), (None if p[1] == "none" else p[1]), len(p) > 2


def api(method: str, url: str, body: dict | None = None) -> dict:
    token = os.environ.get("REPLICATE_API_TOKEN", "proxy-injected")
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body else None,
                                 headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json", "User-Agent": UA})
    for attempt in range(10):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < 9:
                time.sleep(11)
                continue
            raise RuntimeError(f"Replicate {e.code}: {e.read().decode()[:300]}")
    raise RuntimeError("Replicate: слишком много попыток")


def edit(src: Image.Image) -> Image.Image:
    buf = io.BytesIO()
    src.save(buf, "PNG")
    uri = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
    p = api("POST", f"https://api.replicate.com/v1/models/{MODEL}/predictions",
            {"input": {"prompt": PROMPT, "image_input": [uri], "aspect_ratio": "match_input_image", "output_format": "png"}})
    while p["status"] not in ("succeeded", "failed", "canceled"):
        time.sleep(3)
        p = api("GET", f"https://api.replicate.com/v1/predictions/{p['id']}")
    if p["status"] != "succeeded":
        raise RuntimeError(f"{p['status']}: {p.get('error')}")
    o = p["output"][0] if isinstance(p["output"], list) else p["output"]
    with urllib.request.urlopen(urllib.request.Request(o, headers={"User-Agent": UA}), timeout=120) as r:
        return Image.open(io.BytesIO(r.read())).convert("RGB")


def garment_mask(top: str | None, bottom: str | None, coat: bool) -> np.ndarray:
    man = json.load(open(os.path.join(LOOKS, "manifest.json")))
    by = {l["id"]: l for l in man["layers"]}
    m = np.zeros((H, W), bool)
    for lid in [x for x in (top, bottom) if x] + (["halat_white"] if coat else []):
        a = np.asarray(Image.open(os.path.join(LOOKS, by[lid]["src"])).convert("RGBA"))[..., 3] > 200
        m |= a
    return m


def _edges(x: np.ndarray) -> np.ndarray:
    y = ndimage.gaussian_filter(x.mean(-1), 1.5)
    return np.hypot(ndimage.sobel(y, 0), ndimage.sobel(y, 1))


def check(out: Image.Image, ref: np.ndarray, top: str | None, bottom: str | None, coat: bool):
    """Совмещение с фото из слоёв и проверки: кадр, цвет вещей, контуры каждой вещи (карманы, швы)."""
    s, tx, ty, score = register(np.asarray(out).astype(np.float32) / 255, ref)
    warped = out.transform((W, H), Image.AFFINE, (1 / s, 0, -tx / s, 0, 1 / s, -ty / s), resample=Image.BICUBIC,
                           fillcolor=tuple(int(c * 255) for c in ref[5, 5]))
    w = np.asarray(warped).astype(np.float32) / 255
    ga, gb = _edges(ref), _edges(w)
    dcol = 0.0
    man = json.load(open(os.path.join(LOOKS, "manifest.json")))
    by = {l["id"]: l for l in man["layers"]}
    st = {}
    for lid in [x for x in (top, bottom) if x] + (["halat_white"] if coat else []):
        m = np.asarray(Image.open(os.path.join(LOOKS, by[lid]["src"])).convert("RGBA"))[..., 3] > 200
        m = ndimage.binary_erosion(m, iterations=8)
        st[lid] = float(np.corrcoef(ga[m], gb[m])[0, 1])
        # цвет по каждой вещи отдельно (медиана по смеси белой футболки и тёмных брюк неустойчива)
        dcol = max(dcol, float(np.abs(np.median(w[m], 0) - np.median(ref[m], 0)).max()) * 255)
    ok = score >= 0.9 and dcol <= 18 and min(st.values()) >= STRUCT_MIN
    note = f"совпадение {score:.2f}, цвет ±{dcol:.0f}, контуры " + " ".join(f"{k.split('_')[0]} {v:.2f}" for k, v in st.items())
    return ok, warped, note


def process(key: str, force: bool) -> tuple[str, str]:
    dst = os.path.join(OUT, f"{key}.webp")
    if os.path.exists(dst) and not force:
        return key, "есть"
    top, bottom, coat = parse(key)
    ref = compose(top, bottom, coat)
    src = Image.fromarray((ref * 255).round().astype(np.uint8))
    os.makedirs(CACHE, exist_ok=True)
    notes = []
    for n in range(ATTEMPTS):
        raw = os.path.join(CACHE, f"{key}.png" if n == 0 else f"{key}.{n}.png")
        if os.path.exists(raw) and not force:
            out = Image.open(raw).convert("RGB")
        elif os.environ.get("CACHE_ONLY"):
            break
        else:
            out = edit(src)
            out.save(raw)
        ok, warped, note = check(out, ref, top, bottom, coat)
        notes.append(note)
        if ok:
            os.makedirs(OUT, exist_ok=True)
            warped.save(dst, quality=86, method=6)
            return key, f"{note} (попытка {n + 1})"
    return key, "БРАК: " + " | ".join(notes)


def write_index():
    keys = sorted(f[:-5] for f in os.listdir(OUT) if f.endswith(".webp") and not f.endswith("-m.webp"))
    for k in keys:  # половинный размер для телефонов (модель там ~260 px шириной)
        m = os.path.join(OUT, f"{k}-m.webp")
        if not os.path.exists(m) or os.path.getmtime(m) < os.path.getmtime(os.path.join(OUT, f"{k}.webp")):
            Image.open(os.path.join(OUT, f"{k}.webp")).resize((W // 2, H // 2), Image.LANCZOS).save(m, quality=82, method=6)
    v = int(max(os.path.getmtime(os.path.join(OUT, f"{k}.webp")) for k in keys)) if keys else 0
    json.dump({"v": v, "keys": keys}, open(os.path.join(OUT, "index.json"), "w"), indent=1)
    print(f"index.json: {len(keys)} чистых фото", file=sys.stderr)


def sheet(path: str, keys: list[str]):
    tw, th = 150, 200
    keys = [k for k in keys if os.path.exists(os.path.join(OUT, f"{k}.webp"))]
    s = Image.new("RGB", (tw * 2 * 6, th * ((len(keys) + 5) // 6)), "white")
    for i, k in enumerate(keys):
        t, b, c = parse(k)
        a = Image.fromarray((compose(t, b, c) * 255).astype(np.uint8)).resize((tw, th))
        cl = Image.open(os.path.join(OUT, f"{k}.webp")).convert("RGB").resize((tw, th))
        x, y = (i % 6) * tw * 2, (i // 6) * th
        s.paste(a, (x, y))
        s.paste(cl, (x + tw, y))
    s.save(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--key", action="append", default=[])
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--workers", type=int, default=1)
    ap.add_argument("--sheet")
    args = ap.parse_args()
    keys = [k for k in all_keys() if needed(k)] if args.all else args.key
    if args.sheet:
        sheet(args.sheet, keys or all_keys())
        return
    from concurrent.futures import ThreadPoolExecutor
    bad = []
    with ThreadPoolExecutor(args.workers) as ex:
        futs = [(k, ex.submit(process, k, args.force)) for k in keys]
        for k, f in futs:
            try:
                _, note = f.result()
            except Exception as e:  # noqa: BLE001
                note = f"ошибка: {e}"
            print(f"{k}: {note}", file=sys.stderr, flush=True)
            if note.startswith(("БРАК", "ошибка")):
                bad.append(k)
    write_index()
    if bad:
        print(f"не готово: {len(bad)}", file=sys.stderr)


if __name__ == "__main__":
    main()
