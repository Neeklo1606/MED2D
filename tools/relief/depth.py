"""Карта глубины по фото слоя (Depth Anything V2 Small, Apache-2.0, работает на CPU).

python tools/relief/depth.py <in.png|webp> <out.npy> [--size 1036]
Вход: RGB или RGBA. Выход: float32 HxW относительной обратной глубины (больше = ближе), размер как у входа.
"""
import argparse
import numpy as np
import torch
from PIL import Image
from transformers import AutoImageProcessor, AutoModelForDepthEstimation

MODEL = "depth-anything/Depth-Anything-V2-Small-hf"

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("inp"); ap.add_argument("out"); ap.add_argument("--size", type=int, default=1036)
    a = ap.parse_args()
    img = Image.open(a.inp).convert("RGB")
    proc = AutoImageProcessor.from_pretrained(MODEL)
    model = AutoModelForDepthEstimation.from_pretrained(MODEL).eval()
    torch.set_num_threads(4)
    inputs = proc(images=img, return_tensors="pt", size={"height": a.size, "width": round(a.size * img.width / img.height / 14) * 14}, do_resize=True, keep_aspect_ratio=False)
    with torch.no_grad():
        d = model(**inputs).predicted_depth[None]
    d = torch.nn.functional.interpolate(d, size=(img.height, img.width), mode="bicubic", align_corners=False)[0, 0].numpy()
    np.save(a.out, d.astype(np.float32))
    print(a.out, d.shape, float(d.min()), float(d.max()))

if __name__ == "__main__":
    main()
