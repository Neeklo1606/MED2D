"""Видео поворота образа через Replicate (image-to-video) и сразу кадры 360° для сайта.

Исходник: фото образа из примерочной (чистое, если есть, иначе из слоёв), дополненное фоном до 9:16.
Первый и последний кадр видео задаются одним и тем же фото: генератор обязан сделать полный оборот
и вернуться лицом в камеру. Затем tools/spin/build.py обрезает неподвижные края, выравнивает кадры
по фото и пишет public/looks/spin/<ключ>/.

    REPLICATE_API_TOKEN=... python tools/spin/generate.py --top anorak_navy --bottom joggers_pink
    python tools/spin/generate.py --top tshirt_white --bottom joggers_navy --coat --model seedance
    python tools/spin/generate.py --all          # все образы из LOOKS ниже, уже готовые пропускаются

Ключ берётся из REPLICATE_API_TOKEN (в облачной сессии его подставляет прокси, переменная может быть
любой строкой). Видео сохраняются в tools/spin/videos/ (в git не попадают).
Цена (Replicate, 2026): Kling 2.5 Turbo Pro 10 с ~$0.70, Seedance 1 Pro 1080p 10 с ~$1.50.
"""
import argparse
import base64
import io
import json
import os
import subprocess
import sys
import time
import urllib.request

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from build import OUT, look_photo  # noqa: E402

HERE = os.path.dirname(__file__)
VIDEOS = os.path.join(HERE, "videos")
API = "https://api.replicate.com/v1"
MODELS = {"kling": "kwaivgi/kling-v2.5-turbo-pro", "seedance": "bytedance/seedance-1-pro"}

NAMES = {
    "anorak": "scrub top", "tshirt": "oversized t-shirt", "joggers": "cargo scrub trousers",
}
COLORS = {
    "navy": "navy", "pink": "powder pink", "blue": "royal blue", "emerald": "dark teal", "green": "dark green",
    "lightblue": "light blue", "white": "white",
}
# ходовые образы: монохромные комплекты, контрастные пары, с халатом
LOOKS = [
    ("anorak_navy", "joggers_pink", False), ("anorak_navy", "joggers_navy", False), ("anorak_blue", "joggers_blue", False),
    ("anorak_emerald", "joggers_emerald", False), ("anorak_green", "joggers_green", False), ("anorak_pink", "joggers_pink", False),
    ("anorak_pink", "joggers_navy", False), ("anorak_lightblue", "joggers_navy", False), ("tshirt_white", "joggers_navy", False),
    ("tshirt_white", "joggers_pink", False), ("anorak_navy", "joggers_navy", True), ("anorak_emerald", "joggers_emerald", True),
    ("tshirt_white", "joggers_navy", True),
]


def describe(top: str | None, bottom: str | None, coat: bool) -> str:
    def one(lid: str) -> str:
        slug, color = lid.rsplit("_", 1)
        return f"{COLORS.get(color, color)} {NAMES.get(slug, slug)}"
    parts = [one(x) for x in (top, bottom) if x]
    s = " and ".join(parts)
    return s + (", with a long white open medical coat over them" if coat else "")


def prompt(top: str | None, bottom: str | None, coat: bool) -> str:
    return (
        "A fashion model standing in a photo studio slowly turns around in place a full 360 degrees, like on a turntable: "
        "she turns to her left side, then her back faces the camera, then her right side, and she ends facing the camera "
        "again exactly as at the start. Arms relaxed at her sides, feet stay on the same spot, neutral face. Static "
        "locked-off camera, plain light grey studio background, soft even light, full body from head to feet. The clothes "
        f"stay exactly the same: {describe(top, bottom, coat)}, same pockets and seams."
    )


NEGATIVE = "camera movement, zoom, pan, cut, extra people, changing clothes, walking, text, logo, distorted body"


def start_image(top: str | None, bottom: str | None, coat: bool) -> str:
    ref = look_photo(top, bottom, coat)
    im = Image.fromarray((ref * 255).round().astype(np.uint8))
    w, h = im.size
    bg = tuple(int(v) for v in np.asarray(im)[5:40, 5:40].reshape(-1, 3).mean(0))
    H = int(w * 16 / 9)
    canvas = Image.new("RGB", (w, H), bg)
    canvas.paste(im, (0, (H - h) // 2))
    buf = io.BytesIO()
    canvas.save(buf, "JPEG", quality=92)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()


def call(method: str, url: str, body: dict | None = None) -> dict:
    token = os.environ.get("REPLICATE_API_TOKEN", "proxy-injected")
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body else None,
                                 headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json", "User-Agent": "medform-spin/1.0"})
    for attempt in range(8):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < 7:  # лимит на создание при маленьком балансе
                time.sleep(12)
                continue
            raise SystemExit(f"Replicate {e.code}: {e.read().decode()[:300]}")
    raise SystemExit("Replicate: слишком много попыток")


def generate(top: str | None, bottom: str | None, coat: bool, model: str) -> str:
    key = ".".join([top or "none", bottom or "none"] + (["halat"] if coat else []))
    os.makedirs(VIDEOS, exist_ok=True)
    path = os.path.join(VIDEOS, f"{key}.{model}.mp4")
    if os.path.exists(path):
        print(f"{key}: видео уже есть ({path})", file=sys.stderr)
        return path
    img = start_image(top, bottom, coat)
    if model == "kling":
        inp = {"prompt": prompt(top, bottom, coat), "start_image": img, "end_image": img, "duration": 10,
               "aspect_ratio": "9:16", "negative_prompt": NEGATIVE}
    else:
        inp = {"prompt": prompt(top, bottom, coat), "image": img, "last_frame_image": img, "duration": 10,
               "resolution": "1080p", "aspect_ratio": "9:16", "camera_fixed": True}
    pred = call("POST", f"{API}/models/{MODELS[model]}/predictions", {"input": inp})
    print(f"{key}: {model} {pred['id']} ...", file=sys.stderr)
    while pred["status"] not in ("succeeded", "failed", "canceled"):
        time.sleep(10)
        pred = call("GET", f"{API}/predictions/{pred['id']}")
    if pred["status"] != "succeeded":
        raise SystemExit(f"{key}: {pred['status']} {pred.get('error')}")
    out = pred["output"][0] if isinstance(pred["output"], list) else pred["output"]
    req = urllib.request.Request(out, headers={"User-Agent": "medform-spin/1.0"})
    with urllib.request.urlopen(req, timeout=300) as r, open(path, "wb") as f:
        f.write(r.read())
    print(f"{key}: видео -> {path}", file=sys.stderr)
    return path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--top")
    ap.add_argument("--bottom")
    ap.add_argument("--coat", action="store_true")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--model", choices=list(MODELS), default="kling")
    ap.add_argument("--video-only", action="store_true", help="только видео, без кадров")
    args = ap.parse_args()
    looks = LOOKS if args.all else [(args.top, args.bottom, args.coat)]
    index = json.load(open(os.path.join(OUT, "index.json"))) if os.path.exists(os.path.join(OUT, "index.json")) else {}
    for top, bottom, coat in looks:
        key = ".".join([top or "none", bottom or "none"] + (["halat"] if coat else []))
        if args.all and key in index:
            continue
        video = generate(top, bottom, coat, args.model)
        if args.video_only:
            continue
        cmd = [sys.executable, os.path.join(HERE, "build.py"), video, "--full", "--trim"]
        cmd += (["--top", top] if top else []) + (["--bottom", bottom] if bottom else []) + (["--coat"] if coat else [])
        subprocess.run(cmd, check=True)


if __name__ == "__main__":
    main()
