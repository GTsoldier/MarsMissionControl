#!/usr/bin/env python3
"""
Scanned rocks (Poly Haven, CC0) resampled for the game's rock field.

Each scan is seen from its centre: for every direction, how far the surface is, its colour and its normal. The maps are
octahedral (the whole sphere on a square, +Y in the middle, so the seams fall on the buried side). The game rebuilds the
rock at any level of detail from the same sphere mesh, and the normals keep the full detail even on the coarse ones.

    public/data/rocks/shape.bin    Uint16, one 128 x 128 map of radii per rock (0..RADIUS_MAX)
    public/data/rocks/colour.jpg   3 x 2 maps: colour with the average removed (mid grey), contact shadows included
    public/data/rocks/normal.jpg   3 x 2 maps: normals in the rock's own axes

Scans are resized to stand as high and as wide as the generated rocks they replace, on which physics and missions were
tuned.

Usage: tools/.venv/Scripts/python tools/prepare-rocks.py data-raw/polyhaven
"""
import argparse
import concurrent.futures
import json
import pathlib

import numpy as np
from PIL import Image

SIZE, SHAPE, RADIUS_MAX = 1024, 128, 2.0
# name, turn about the vertical axis (degrees), height above the centre and mean horizontal radius: those of the generated
# rock with the same number, paired by proportions.
ROCKS = [
    ("namaqualand_boulder_05", 0, 0.40, 0.72),
    ("namaqualand_boulder_04", 40, 0.60, 0.78),
    ("moon_rock_02", 0, 0.65, 0.75),
    ("namaqualand_boulder_06", 0, 0.53, 0.76),
    ("rock_07", 0, 0.49, 0.78),
    ("namaqualand_boulder_03", 0, 0.48, 1.02),
]


def load(folder):
    name = folder.name
    g = json.loads((folder / f"{name}.gltf").read_text())
    raw = (folder / g["buffers"][0]["uri"]).read_bytes()

    def read(i):
        a = g["accessors"][i]
        v = g["bufferViews"][a["bufferView"]]
        kind = {5126: "<f4", 5125: "<u4", 5123: "<u2", 5121: "u1"}[a["componentType"]]
        width = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        start = v.get("byteOffset", 0) + a.get("byteOffset", 0)
        d = np.frombuffer(raw, kind, a["count"] * width, start)
        return d.reshape(-1, width) if width > 1 else d

    node = next(n for n in g["nodes"] if "mesh" in n)
    prim = g["meshes"][node["mesh"]]["primitives"][0]
    at = prim["attributes"]
    p, n, uv = (read(at[k]).astype(np.float64) for k in ("POSITION", "NORMAL", "TEXCOORD_0"))
    images = {}
    for f in (folder / "textures").glob("*.jpg"):
        key = next(k for k in ("diff", "nor_gl", "arm") if f"_{k}_" in f.name)
        images[key] = np.asarray(Image.open(f).convert("RGB"), np.float32) / 255
    print(f"{name}: {len(p)} vertices, {len(g['nodes'])} nodes, box {np.ptp(p, 0).round(2)}, transform {[k for k in node if k in ('rotation', 'scale', 'matrix')]}")
    return p, n, uv, read(prim["indices"]).reshape(-1, 3).astype(np.int64), images


def octa(d):
    """Directions to map coordinates 0..1."""
    d = d / np.abs(d).sum(1, keepdims=True)
    x, z = d[:, 0], d[:, 2]
    low = d[:, 1] < 0
    sx, sz = np.where(x >= 0, 1, -1), np.where(z >= 0, 1, -1)
    return np.stack([np.where(low, (1 - np.abs(z)) * sx, x), np.where(low, (1 - np.abs(x)) * sz, z)], 1) * 0.5 + 0.5


def directions(n):
    c = (np.arange(n) + 0.5) / n * 2 - 1
    x, z = np.meshgrid(c, c)
    y = 1 - np.abs(x) - np.abs(z)
    t = np.maximum(-y, 0)
    d = np.stack([x - np.sign(x) * t, y, z - np.sign(z) * t], -1)
    return d / np.linalg.norm(d, axis=-1, keepdims=True)


def fill(values, mask):
    """Holes take the average of what surrounds them, coarser and coarser."""
    n = values.shape[0]
    if n == 1 or mask.all():
        return values
    m = mask.reshape(n // 2, 2, n // 2, 2)
    count = m.sum((1, 3))
    v = (values * mask[..., None]).reshape(n // 2, 2, n // 2, 2, -1).sum((1, 3)) / np.maximum(count, 1)[..., None]
    up = fill(v, count > 0).repeat(2, 0).repeat(2, 1)
    return np.where(mask[..., None], values, up)


def look_up(image, uv):
    h, w = image.shape[:2]
    return image[(uv[:, 1] % 1 * h).astype(int) % h, (uv[:, 0] % 1 * w).astype(int) % w]


def bake(folder, turn, height, width):
    p, nrm, uv, tri, img = load(folder)
    a = np.radians(turn)
    spin = np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]])
    p, nrm = p @ spin.T, nrm @ spin.T
    lo, hi = p.min(0), p.max(0)
    centre = (lo + hi) / 2
    centre[1] = lo[1] + (hi[1] - lo[1]) * 0.45
    p = p - centre
    flat = (hi[0] - lo[0] + hi[2] - lo[2]) / 4
    scale = np.array([width / flat, height / p[:, 1].max(), width / flat])
    print(f"   height squeezed by {scale[1] / scale[0]:.2f}")
    p, nrm = p * scale, nrm / scale

    # Tangent frames, for the normal map.
    a, b, c = (p[tri[:, k]] for k in range(3))
    ua, ub, uc = (uv[tri[:, k]] for k in range(3))
    e1, e2, d1, d2 = b - a, c - a, ub - ua, uc - ua
    det = d1[:, 0] * d2[:, 1] - d2[:, 0] * d1[:, 1]
    det = np.where(np.abs(det) < 1e-14, 1e-14, det)[:, None]
    tangent = (e1 * d2[:, 1:] - e2 * d1[:, 1:]) / det
    bitangent = -(e2 * d1[:, :1] - e1 * d2[:, :1]) / det  # v grows downwards in glTF, up in the normal map

    # Points on every triangle, close enough to touch every map cell; the outermost one wins.
    away = np.linalg.norm((a + b + c) / 3, axis=1)
    longest = np.max([np.linalg.norm(e, axis=1) for e in (e1, e2, c - b)], axis=0) / np.maximum(away, 0.05) * SIZE / 2.2
    steps = 2 ** np.ceil(np.log2(np.clip(longest * 1.3, 1, 64))).astype(int)
    far = np.zeros(SIZE * SIZE, np.float32)
    owner = np.full(SIZE * SIZE, -1, np.int64)
    weight = np.zeros((SIZE * SIZE, 3), np.float32)
    for k in np.unique(steps):
        ids = np.nonzero(steps == k)[0]
        i, j = np.meshgrid(np.arange(k), np.arange(k))
        up = i + j < k
        w1 = np.concatenate([(i[up] + 1 / 3) / k, (i[i + j < k - 1] + 2 / 3) / k])
        w2 = np.concatenate([(j[up] + 1 / 3) / k, (j[i + j < k - 1] + 2 / 3) / k])
        chunk = max(1, 3_000_000 // len(w1))
        for s in range(0, len(ids), chunk):
            t = ids[s:s + chunk]
            q = (a[t][:, None] + e1[t][:, None] * w1[None, :, None] + e2[t][:, None] * w2[None, :, None]).reshape(-1, 3)
            r = np.linalg.norm(q, axis=1).astype(np.float32)
            cell = np.minimum((octa(q) * SIZE).astype(int), SIZE - 1)
            cell = cell[:, 1] * SIZE + cell[:, 0]
            order = np.argsort(r)  # the last write to a cell is the farthest point
            cell, r = cell[order], r[order]
            best = np.zeros(SIZE * SIZE, np.int64) - 1
            best[cell] = np.arange(len(cell))
            on = np.nonzero(best >= 0)[0]
            pick = best[on]
            win = r[pick] > far[on]
            on, pick = on[win], pick[win]
            src = order[pick]
            far[on] = r[pick]
            owner[on] = t[src // len(w1)]
            weight[on, 1], weight[on, 2] = w1[src % len(w1)], w2[src % len(w1)]
    hit = owner >= 0
    t, w = owner[hit], weight[hit]
    w[:, 0] = 1 - w[:, 1] - w[:, 2]
    n = sum(nrm[tri[t, k]] * w[:, k:k + 1] for k in range(3))
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    tex = sum(uv[tri[t, k]] * w[:, k:k + 1] for k in range(3))
    tx = tangent[t] - n * (tangent[t] * n).sum(1, keepdims=True)
    tx /= np.linalg.norm(tx, axis=1, keepdims=True) + 1e-9
    bx = bitangent[t] - n * (bitangent[t] * n).sum(1, keepdims=True)
    bx /= np.linalg.norm(bx, axis=1, keepdims=True) + 1e-9
    m = look_up(img["nor_gl"], tex) * 2 - 1
    n = tx * m[:, :1] + bx * m[:, 1:2] + n * m[:, 2:]
    n /= np.linalg.norm(n, axis=1, keepdims=True)

    out = np.zeros((SIZE * SIZE, 7), np.float32)
    out[hit, 0] = far[hit]
    out[hit, 1:4] = n
    linear = look_up(img["diff"], tex) ** 2.2
    out[hit, 4:7] = linear * (0.45 + 0.55 * look_up(img["arm"], tex)[:, :1])  # undersides are baked black
    mask = hit.reshape(SIZE, SIZE)
    print(f"   seen {mask.mean() * 100:.1f}% of the directions")
    out = fill(out.reshape(SIZE, SIZE, 7), mask)
    radius = out[..., 0].reshape(SHAPE, SIZE // SHAPE, SHAPE, SIZE // SHAPE).mean((1, 3))
    # The buried side has no scan: there the filled normals mean little, so take the direction itself.
    normal = np.where(mask[..., None], out[..., 1:4], directions(SIZE))
    colour = out[..., 4:7]
    average = np.median(colour[mask], 0)
    grey = colour.mean(-1, keepdims=True) / average.mean()
    colour = (colour / average) * 0.45 + grey * 0.55  # half of the terrestrial tints, the rest is light and dark
    return radius, normal, np.clip(colour * 0.214, 0, 1) ** (1 / 2.2)  # 0.214 linear = mid grey


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("source")
    ap.add_argument("--out", default="public/data/rocks")
    a = ap.parse_args()
    out = pathlib.Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    colours, normals = (np.zeros((SIZE * 2, SIZE * 3, 3), np.uint8) for _ in range(2))
    shapes = []
    with concurrent.futures.ProcessPoolExecutor(3) as pool:
        baked = list(pool.map(bake, *zip(*[(pathlib.Path(a.source) / name, *how) for name, *how in ROCKS])))
    for i, (radius, normal, colour) in enumerate(baked):
        shapes.append(radius)
        y, x = (i // 3) * SIZE, (i % 3) * SIZE
        colours[y:y + SIZE, x:x + SIZE] = np.round(colour * 255)
        normals[y:y + SIZE, x:x + SIZE] = np.round((normal * 0.5 + 0.5) * 255)
    np.round(np.clip(np.array(shapes) / RADIUS_MAX, 0, 1) * 65535).astype("<u2").tofile(out / "shape.bin")
    Image.fromarray(colours).save(out / "colour.jpg", quality=85, subsampling=0)
    Image.fromarray(normals).save(out / "normal.jpg", quality=88, subsampling=0)
    for f in out.iterdir():
        print(f"{f.name}: {f.stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
