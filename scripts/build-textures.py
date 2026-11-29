#!/usr/bin/env python3
"""Builds the tiered WebP texture set used by the app.

Reads the pinned sources from .cache/sources (see scripts/fetch-sources.mjs) and writes
public/textures/<body>/<map>.<width>.webp plus public/textures/manifest.json.

Every map gets a 1024 px placeholder tier, a 4096 px tier and the native
resolution (up to 8192 px) so the app can stream progressively. Earth's maps
are packed: day colour + ocean specular mask in alpha, night lights + clouds in alpha.
"""
import json
import os
import sys
from pathlib import Path

from PIL import Image

Image.MAX_IMAGE_PIXELS = None
ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / ".cache/sources"
OUT = ROOT / "public/textures"
T = SRC / "textures"

QUALITY = {"color": 86, "normal": 92, "packed": 86, "ring": 95, "sky": 88}

# body -> map -> (kind, source file(s))
MAPS = {
    "sun": {"color": ("color", "8k_sun.jpg")},
    "mercury": {"color": ("color", "8k_mercury.jpg")},
    "venus": {"color": ("color", "4k_venus_atmosphere.jpg"), "surface": ("color", "8k_venus_surface.jpg")},
    "earth": {
        "day": ("packed", ("8k_earth_daymap.jpg", "8k_earth_specular_map.jpg")),
        "night": ("packed", ("8k_earth_nightmap.jpg", "8k_earth_clouds.jpg")),
        "normal": ("normal", "8k_earth_normal_map.jpg"),
    },
    "moon": {"color": ("color", "8k_moon.jpg")},
    "mars": {"color": ("color", "8k_mars.jpg")},
    "jupiter": {"color": ("color", "cs_jupiter.jpg")},
    "saturn": {"color": ("color", "8k_saturn.jpg"), "ring": ("ring", "8k_saturn_ring_alpha.png")},
    "uranus": {"color": ("color", "2k_uranus.jpg")},
    "neptune": {"color": ("color", "2k_neptune.jpg")},
}
for m in "io europa ganymede callisto mimas enceladus tethys dione rhea titan iapetus miranda ariel umbriel titania oberon triton charon phobos deimos ceres vesta pluto".split():
    MAPS[m] = {"color": ("color", f"cs_{m}.jpg")}


def tiers_for(width):
    top = min(width, 8192)
    tiers = {top}
    if top > 1024:
        tiers.add(1024)
    if top > 4096:
        tiers.add(4096)
    return sorted(tiers)


def save(img, path, quality, alpha_quality=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    kw = dict(quality=quality, method=4 if img.width >= 8192 else 6)
    if alpha_quality is not None:
        kw["alpha_quality"] = alpha_quality
        kw["exact"] = True  # keep RGB under transparent pixels (packed maps use alpha as data)
    img.save(path, "WEBP", **kw)
    return path.stat().st_size


def resize(img, w, h=None, method=Image.LANCZOS):
    size = (w, h or max(1, round(img.height * w / img.width)))
    if img.size == size:
        return img
    if img.mode == "RGBA":
        # Pillow premultiplies alpha when resizing RGBA, which would wipe the colour
        # under transparent pixels; our alpha channels carry data, so resize separately.
        rgb = img.convert("RGB").resize(size, method)
        a = img.getchannel("A").resize(size, method)
        rgb.putalpha(a)
        return rgb
    return img.resize(size, method)


def build_map(body, name, kind, src, manifest):
    if kind == "packed":
        rgb = Image.open(T / src[0]).convert("RGB")
        a = Image.open(T / src[1]).convert("L").resize(rgb.size, Image.LANCZOS)
        img = rgb.copy()
        img.putalpha(a)
    elif kind == "ring":
        img = Image.open(T / src).convert("RGBA")
        # The strip is constant along its short axis: average it to a thin band.
        img = resize(img, 4096, 8, Image.BOX)
    else:
        img = Image.open(T / src).convert("RGB")
    tiers = [img.width] if kind == "ring" else tiers_for(img.width)
    total = 0
    for w in tiers:
        out = OUT / body / f"{name}.{w}.webp"
        if out.exists() and "--force" not in sys.argv:
            total += out.stat().st_size
            continue
        q = QUALITY[kind]
        total += save(resize(img, w), out, q, alpha_quality=90 if kind in ("packed", "ring") else None)
    manifest.setdefault(body, {})[name] = {"tiers": tiers, "aspect": img.width / img.height}
    print(f"{body:9s} {name:8s} {tiers} {total / 1e6:6.2f} MB", flush=True)
    return total


def build_sky(manifest):
    """Tone-maps NASA SVS Deep Star Maps 2020 (Milky Way layer, linear EXR) to sRGB WebP."""
    import numpy as np
    import OpenEXR

    exr = SRC / "sky/milkyway_2020_8k.exr"
    with OpenEXR.File(str(exr)) as f:
        ch = f.channels()
        if "RGB" in ch:
            rgb = np.asarray(ch["RGB"].pixels, dtype=np.float32)
        else:
            rgb = np.stack([np.asarray(ch[c].pixels, dtype=np.float32) for c in ("R", "G", "B")], axis=-1)
    rgb = np.nan_to_num(np.clip(rgb, 0, None))
    # Exposure chosen so the bright galactic core sits near white without clipping the
    # dust lanes; then a gentle filmic curve and sRGB encode.
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    ref = np.percentile(lum, 99.7)
    x = rgb / max(ref, 1e-12) * 0.9
    x = x / (1 + x)  # Reinhard
    x = np.where(x <= 0.0031308, 12.92 * x, 1.055 * np.power(x, 1 / 2.4) - 0.055)
    img = Image.fromarray(np.clip(x * 255 + 0.5, 0, 255).astype(np.uint8), "RGB")
    total = 0
    tiers = [2048, 4096, img.width]
    for w in tiers:
        out = OUT / "sky" / f"milkyway.{w}.webp"
        if out.exists() and "--force" not in sys.argv:
            total += out.stat().st_size
            continue
        total += save(resize(img, w), out, QUALITY["sky"])
    manifest.setdefault("sky", {})["milkyway"] = {"tiers": tiers, "aspect": img.width / img.height, "refLuminance": float(ref)}
    print(f"sky milkyway {tiers} {total / 1e6:.2f} MB", flush=True)
    return total


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    manifest_path = OUT / "manifest.json"
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}
    only = [a for a in sys.argv[1:] if not a.startswith("--")]
    total = 0
    for body, maps in MAPS.items():
        if only and body not in only:
            continue
        for name, (kind, src) in maps.items():
            total += build_map(body, name, kind, src, manifest)
    if not only or "sky" in only:
        total += build_sky(manifest)
    manifest_path.write_text(json.dumps(manifest, indent=1, sort_keys=True))
    print(f"total {total / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
