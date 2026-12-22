#!/usr/bin/env python3
"""
Scanned ground (Poly Haven, CC0) turned into relief and shade for the terrain material.

    public/data/soil.jpg    2 x 2 maps: fine sand, gravel, stony crust, bedrock

Red and green are slopes (dh/dx, dh/dz with z towards the bottom of the picture; 0.5 = flat, SLOPE = end of the scale),
blue is light and dark with the contact shadows (0.5 = average). Colours are left out on purpose: they come from the
HiRISE orthoimage and the game's palette. What is larger than a fifth of a tile is removed, so repeats do not show.

Usage: tools/.venv/Scripts/python tools/prepare-soil.py data-raw/polyhaven
"""
import argparse
import pathlib

import numpy as np
from PIL import Image

SIZE, SLOPE = 2048, 1.2
LAYERS = ["sandy_gravel_02", "gravelly_sand", "dry_ground_rocks", "worn_rock_natural_01"]
# Twigs in the scans: centre and half size of the patch to cover, as fractions, and where to copy from (offset).
# Mud cracks tell of recent water: in this scan everything but the stones is flattened.
CRACKED = {"dry_ground_rocks"}
PATCHES = {"gravelly_sand": [(0.145, 0.41, 0.045, 0.3, 0.33)]}


def smooth(a, sigma):
    """Gaussian blur that wraps around the edges, through the Fourier transform."""
    f = np.fft.fftfreq(a.shape[0])[:, None], np.fft.rfftfreq(a.shape[1])[None]
    return np.fft.irfft2(np.fft.rfft2(a) * np.exp(-2 * (np.pi * sigma) ** 2 * (f[0] ** 2 + f[1] ** 2)), a.shape)


def cover(a, patches):
    n = a.shape[0]
    y, x = np.mgrid[0:n, 0:n] / n
    for cx, cy, half, dx, dy in patches:
        d = np.maximum(np.abs(x - cx), np.abs(y - cy)) / half
        w = np.clip((1 - d) / 0.35, 0, 1)
        a = a * (1 - w) + np.roll(a, (int(-dy * n), int(-dx * n)), (0, 1)) * w
    return a


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("source")
    ap.add_argument("--out", default="public/data")
    a = ap.parse_args()
    atlas = np.zeros((SIZE * 2, SIZE * 2, 3), np.uint8)
    for i, name in enumerate(LAYERS):
        read = lambda kind: np.asarray(Image.open(pathlib.Path(a.source) / name / f"{kind}.jpg").convert("RGB"), np.float32) / 255
        normal, colour, ao = read("nor_gl") * 2 - 1, read("Diffuse") ** 2.2, read("AO")[..., 0]
        nz = np.maximum(normal[..., 2], 0.3)
        light = colour @ np.array([0.35, 0.5, 0.15]) * ao
        maps = [-normal[..., 0] / nz, normal[..., 1] / nz, light]  # +y of the normal map is up in the picture, -z
        maps = [cover(m, PATCHES.get(name, [])) for m in maps]
        sx, sz = (m - smooth(m, SIZE / 5) for m in maps[:2])
        light = maps[2] / smooth(maps[2], SIZE / 5)
        if name in CRACKED:
            height = read("Displacement")[..., 0]
            stones = np.clip(smooth((height - smooth(height, 60) > 0.055).astype(np.float32), 7) * 3, 0, 1)
            sx, sz = sx * (0.16 + 0.84 * stones), sz * (0.16 + 0.84 * stones)
            light = np.where(light < 1, 1 - (1 - light) * (0.1 + 0.6 * stones), light)
            light /= light.mean()
        print(f"{name}: slopes {sx.std():.3f} {sz.std():.3f}, light {light.std():.3f}")
        out = np.stack([sx / SLOPE / 2 + 0.5, sz / SLOPE / 2 + 0.5, light / 2], -1)
        y, x = (i // 2) * SIZE, (i % 2) * SIZE
        atlas[y:y + SIZE, x:x + SIZE] = np.round(np.clip(out, 0, 1) * 255)
    path = pathlib.Path(a.out) / "soil.jpg"
    Image.fromarray(atlas).save(path, quality=80, subsampling=0)
    print(f"{path}: {path.stat().st_size / 1e6:.1f} MB")
    Image.fromarray(atlas).resize((1200, 1200)).save("shots/soil-atlas.jpg")


if __name__ == "__main__":
    main()
