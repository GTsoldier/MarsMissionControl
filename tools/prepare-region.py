#!/usr/bin/env python3
"""
Surroundings of the 2x2 km play area: everything the camera sees beyond the 1 m heightmap.

Two nested square maps, both centred on the play area (same crop centre as prepare-dtm.py), row 0 = north:
    region.relief/json   12.3 km wide,  8 m/px   real HiRISE DTM where the strip covers it
    far.relief/json     110.6 km wide, 64 m/px   Jezero crater, its rim and the mountain beyond it
    region-ortho.jpg  brightness of the region map from the HiRISE orthoimage

The HiRISE strip (about 8 x 21 km) is real data. Outside it, --basin gives the heights measured by CTX at 20 m
(USGS, "Mars 2020 Science Investigation CTX DEM Mosaic", public domain, please cite the authors): the whole crater, its
rim, the valleys and the mountain to the south-east. Only what lies more than 29 km to the west, or 46 km to the south, behind the rim, is not covered:
there the ground is SYNTHETIC. Without --basin everything outside the strip is synthetic.

Everything is lowered by the curvature of the planet, as seen from the play area.

Heights are 16-bit, packed by relief.py, in the same absolute elevation as heightmap.json.

Usage:
    tools/.venv/Scripts/python tools/prepare-region.py data-raw/DTEEC_....IMG --ortho data-raw/ESP_..._ORTHO.JP2 \
        --center-x 3776 --center-y 9920 --basin data-raw/usgs/M20_JezeroCrater_CTXDEM_20m.tif
"""
import argparse
import json
import math
import pathlib

import numpy as np
import rasterio
from PIL import Image
from rasterio.enums import Resampling
from rasterio.windows import Window, from_bounds

from relief import pack

MARS_R = 3394840.0
# Jezero crater centre (IAU gazetteer, rounded) and mean rim radius.
JEZERO_LAT, JEZERO_LON, JEZERO_RADIUS = 18.41, 77.69, 23500.0


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


class Noise:
    """Gradient noise on world metres, so every map samples the same field."""

    def __init__(self, seed):
        rng = np.random.default_rng(seed)
        self.perm = rng.permutation(4096)
        a = rng.random(4096) * 2 * math.pi
        self.gx, self.gy = np.cos(a), np.sin(a)

    def _g(self, ix, iy, fx, fy):
        h = self.perm[(self.perm[ix & 4095] + iy) & 4095]
        return self.gx[h] * fx + self.gy[h] * fy

    def __call__(self, x, y):
        ix, iy = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
        fx, fy = x - ix, y - iy
        u = fx**3 * (fx * (fx * 6 - 15) + 10)
        v = fy**3 * (fy * (fy * 6 - 15) + 10)
        a = self._g(ix, iy, fx, fy) * (1 - u) + self._g(ix + 1, iy, fx - 1, fy) * u
        b = self._g(ix, iy + 1, fx, fy - 1) * (1 - u) + self._g(ix + 1, iy + 1, fx - 1, fy - 1) * u
        return (a * (1 - v) + b * v) * 1.5

    def fbm(self, x, y, octaves, gain=0.5):
        s, amp, norm = 0, 1.0, 0
        for i in range(octaves):
            s = s + self(x + i * 37.7, y - i * 91.3) * amp
            norm += amp
            amp *= gain
            x, y = x * 2.03, y * 2.03
        return s / norm

    def ridged(self, x, y, octaves):
        s, amp, w, norm = 0, 1.0, 1.0, 0
        for i in range(octaves):
            n = (1 - np.abs(self(x + i * 17.1, y + i * 53.9))) ** 2 * w
            s = s + n * amp
            norm += amp
            w = np.clip(n * 1.6, 0, 1)
            amp *= 0.5
            x, y = x * 2.07, y * 2.07
        return s / norm


def make_basin(east, north, floor, jx, jy):
    """Synthetic Jezero basin. east/north: metres from the play area centre; jx, jy: crater centre."""
    n = Noise(1985)
    warp = 900 * n.fbm(east / 5200, north / 5200, 3)
    dx, dy = east - jx, north - jy
    r = np.hypot(dx, dy) + warp
    az = np.degrees(np.arctan2(dx, dy)) % 360  # clockwise from north

    crest = 640 + 190 * n.fbm(east / 9000 + 5, north / 9000, 3)
    # Valley breaches: Neretva Vallis (west-north-west inlet), Sava Vallis (north inlet), Pliva Vallis (east outlet).
    for a0, width, depth in ((288, 3.5, 0.62), (338, 4.0, 0.55), (76, 3.0, 0.6)):
        d = np.abs((az - a0 + 180) % 360 - 180)
        crest = crest * (1 - depth * np.exp(-((d / width) ** 2)))

    t = r / JEZERO_RADIUS
    wall = smooth(0.76, 1.0, t)
    outer = 1 - 0.55 * smooth(1.0, 1.35, t)  # plains outside stand well above the crater floor
    base = crest * wall * outer
    # Erosion: spurs and gullies grow with height on the wall, hummocks on the plains.
    wx = east + 1500 * n.fbm(east / 4000 + 9, north / 4000, 4)
    wy = north + 1500 * n.fbm(east / 4000, north / 4000 + 9, 4)
    ridges = 0.55 * n.ridged(wx / 5200, wy / 5200, 6) + 0.6 * n.fbm(wx / 2600, wy / 2600, 6) - 0.25
    relief = base + ridges * (60 + 330 * wall * outer) * smooth(0.7, 0.95, t)
    floor_relief = 14 * n.fbm(east / 2600, north / 2600, 5) + 5 * n.fbm(east / 420, north / 420, 4)
    return floor + relief + floor_relief * (1 - 0.5 * wall) - drop(east, north)


def drop(east, north):
    return (east**2 + north**2) / (2 * MARS_R)  # curvature: 240 m at 40 km


def align(strip, mask, basin):
    """Shift (columns, rows) that lays basin over strip, and the height to add to it. Same grid, edges may be empty."""
    def fine(a, m):
        return (a - box(a * m, 25) / np.maximum(box(m, 25), 1e-3)) * m

    inner = (box(mask, 3) > 0.995).astype(np.float64)
    a, b = fine(strip, inner), fine(basin, np.ones_like(basin))
    link = np.fft.irfft2(np.conj(np.fft.rfft2(b)) * np.fft.rfft2(a), a.shape)
    reach = 60
    window = np.roll(link, (reach, reach), (0, 1))[:2 * reach + 1, :2 * reach + 1]
    row, col = np.unravel_index(window.argmax(), window.shape)
    dy, dx = row - reach, col - reach
    moved = np.roll(basin, (dy, dx), (0, 1))
    r = np.corrcoef(a[inner > 0], np.roll(b, (dy, dx), (0, 1))[inner > 0])[0, 1]
    up = float(np.median((strip - moved)[inner > 0]))
    left = (strip - moved)[inner > 0] - up
    print(f"CTX over HiRISE: {dx} columns, {dy} rows, {up:+.1f} m; correlation {r:.2f}, left over {left.std():.1f} m")
    return dx, dy, up


def push_pull(values, mask):
    """Fill the holes of values (mask 0) with progressively coarser averages: a smooth extension of the data."""
    if values.shape[0] <= 2 or mask.min() > 0.999:
        return values
    h, w = values.shape
    ph, pw = h + h % 2, w + w % 2
    v = np.pad(values * mask, ((0, ph - h), (0, pw - w)))
    m = np.pad(mask, ((0, ph - h), (0, pw - w)))
    vs = v.reshape(ph // 2, 2, pw // 2, 2).sum((1, 3))
    ms = m.reshape(ph // 2, 2, pw // 2, 2).sum((1, 3))
    coarse = np.where(ms > 0, vs / np.maximum(ms, 1e-9), 0)
    filled = push_pull(coarse, np.minimum(ms, 1.0))
    up = np.asarray(Image.fromarray(filled.astype(np.float32)).resize((pw, ph), Image.BILINEAR))[:h, :w]
    return values * mask + up * (1 - mask)


def box(a, radius):
    """Separable box blur, applied twice (tent filter)."""
    k = 2 * radius + 1
    for _ in range(2):
        for axis in (0, 1):
            pad = [(0, 0), (0, 0)]
            pad[axis] = (radius + 1, radius)
            c = np.cumsum(np.pad(a, pad, mode="edge"), axis=axis)
            a = (np.take(c, range(k, c.shape[axis]), axis) - np.take(c, range(0, c.shape[axis] - k), axis)) / k
    return a


def read_square(src, cx, cy, half, px, resampling, nodata_below=None, squeeze=1.0):
    """Square of px samples, half metres to each side of (cx, cy); samples are pixel centres. Returns data, mask.
    squeeze: metres east in the file for one metre of the play area's projection."""
    win = from_bounds(cx - half * squeeze, cy - half, cx + half * squeeze, cy + half, src.transform)
    d = src.read(1, window=win, out_shape=(px, px), resampling=resampling, boundless=True, masked=True)
    data = np.ma.filled(d.astype(np.float64), np.nan)
    if nodata_below is not None:
        data[data < nodata_below] = np.nan
    mask = np.isfinite(data).astype(np.float64)
    return np.nan_to_num(data), mask


def write_height(out, name, h, half, res):
    lo, hi = float(h.min()), float(h.max())
    (out / f"{name}.relief").write_bytes(pack(np.round((h - lo) / (hi - lo) * 65535)))
    meta = {"width": h.shape[1], "height": h.shape[0], "minHeight": lo, "maxHeight": hi,
            "metersPerPixel": res, "halfSize": half}
    (out / f"{name}.json").write_text(json.dumps(meta, indent=2))
    print(f"{name}: {h.shape[1]} px, {res} m/px, {lo:.0f}..{hi:.0f} m")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("dtm")
    ap.add_argument("--ortho")
    ap.add_argument("--center-x", type=int, required=True)
    ap.add_argument("--center-y", type=int, required=True)
    ap.add_argument("--basin")
    ap.add_argument("--out", default="public/data")
    a = ap.parse_args()
    out = pathlib.Path(a.out)

    with rasterio.open(a.dtm) as src:
        # Same window as prepare-dtm.py (2000 m crop), to share its exact centre.
        px = int(2000 / abs(src.transform.a))
        b = src.window_bounds(Window(a.center_x - px // 2, a.center_y - px // 2, px, px))
        cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
        deg = MARS_R * math.pi / 180
        lat = cy / deg
        lon = 77.53 + cx / (deg * math.cos(math.radians(15)))
        jx = (JEZERO_LON - lon) * deg * math.cos(math.radians(lat))
        jy = (JEZERO_LAT - lat) * deg
        print(f"play area {lat:.3f} N {lon:.3f} E, crater centre {jx/1000:.1f} km E, {jy/1000:.1f} km N")
        maps = {}
        for name, half, res in (("region", 6144, 8), ("far", 55296, 64)):
            n = int(2 * half / res)
            data, mask = read_square(src, cx, cy, half, n, Resampling.average, -1e6)
            maps[name] = (half, res, data, mask)
        near = read_square(src, cx, cy, 10240, 1024, Resampling.average, -1e6)

    measured = {}
    if a.basin:
        with rasterio.open(a.basin) as src:
            deg = 3396190.0 * math.pi / 180
            k = math.cos(math.radians(18.4663))
            bx, by, squeeze = lon * deg * k, lat * deg, k / math.cos(math.radians(15)) * 3396190.0 / MARS_R
            dx, dy, up = align(*near, read_square(src, bx, by, 10240, 1024, Resampling.bilinear, -1e6, squeeze)[0])
            bx, by = bx - dx * 20 * squeeze, by + dy * 20
            for name, (half, res, _, _) in maps.items():
                d, m = read_square(src, bx, by, half, int(2 * half / res), Resampling.average if res > 20 else Resampling.cubic, -1e6, squeeze)
                measured[name] = (d + up, m)

    half, res, data, mask = maps["region"]
    floor = float(np.median(data[mask > 0]))
    print(f"floor {floor:.0f} m, strip covers {mask.mean()*100:.0f}% of the region map")

    for name, (half, res, data, mask) in maps.items():
        n = data.shape[0]
        c = (np.arange(n) + 0.5) * res - half
        east, north = np.meshgrid(c, -c)
        syn = make_basin(east, north, floor, jx, jy)
        data = data - drop(east, north)
        if name in measured:
            ctx, seen = measured[name]
            seen = (box(seen, 2) > 0.995).astype(np.float64)
            ctx = ctx - drop(east, north)
            if res < 20:  # what 20 m samples cannot show
                nz = Noise(77)
                ctx = ctx + 0.5 * nz.fbm(east / 110, north / 110, 4)
            else:
                nz = Noise(77)
                away = 1 - box(seen, 8)  # rough ground where nothing was measured
                ctx = ctx * seen + (push_pull(ctx, seen) + 160 * nz.fbm(east / 3000, north / 3000, 6) * away) * (1 - seen)
            syn = ctx
        feather = max(2, int(200 / res))
        # The stereo match is unreliable along the strip edges (false cliffs): drop the outer 160 m.
        mask = (box(mask, max(1, int(80 / res))) > 0.995).astype(np.float64)
        # Erode then blur the mask: the strip edge melts into the synthetic ground over a few hundred metres.
        w = smooth(0.55, 1.0, box(mask, feather)) * mask
        diff = push_pull(data - syn, mask)
        near = smooth(9000, 2500, np.hypot(east, north) - 0) if name == "region" else smooth(16000, 5000, np.hypot(east, north))
        low = box(diff, feather * 2)
        # Extension of the real data's low frequencies outside the strip, fading back to the pure model far away.
        h = syn + diff * w + low * (1 - w) * near
        write_height(out, name, h, half, res)
        maps[name] = (half, res, h, mask)

    if a.ortho:  # slow step (JPEG 2000 decoding): leave --ortho out when only heights change
        half, n = 6144, 1536
        with rasterio.open(a.ortho) as o:
            ow = o.window(*b)
            crop = o.read(1, window=ow, out_shape=(1024, 1024), resampling=Resampling.average).astype(np.float64)
            lo, hi = np.percentile(crop[crop > 0], [0.5, 99.5])  # same stretch as ortho.jpg
            img, _ = read_square(o, cx, cy, half, n, Resampling.average)
        m = (img > 1).astype(np.float64)
        v = np.clip((img - lo) / (hi - lo), 0, 1)
        c = (np.arange(n) + 0.5) * 8 - half
        east, north = np.meshgrid(c, -c)
        nz = Noise(23)
        syn = np.clip(0.5 + 0.35 * nz.fbm(east / 700, north / 700, 6), 0, 1)
        w = smooth(0.55, 1.0, box(m, 25)) * m
        v = np.clip(v * w + syn * (1 - w), 0, 1)
        Image.fromarray((v * 255).astype(np.uint8)).save(out / "region-ortho.jpg", quality=88)

    # Rim elevation angle by azimuth, to place sunsets.
    half, res, h, _ = maps["far"]
    n = h.shape[0]
    eye = h[n // 2, n // 2] + 10
    for az in range(0, 360, 15):
        d = np.arange(1500, 40000, 60)
        col = ((d * math.sin(math.radians(az)) + half) / res).astype(int).clip(0, n - 1)
        row = ((-d * math.cos(math.radians(az)) + half) / res).astype(int).clip(0, n - 1)
        ang = np.degrees(np.arctan2(h[row, col] - eye, d))
        i = ang.argmax()
        print(f"  az {az:3d}: horizon {ang[i]:4.1f} deg at {d[i]/1000:4.1f} km")
    Image.fromarray(((h - h.min()) / (h.max() - h.min()) * 255).astype(np.uint8)).save("data-raw/previews/far.png")
    _, _, h, _ = maps["region"]
    gy, gx = np.gradient(h, 8)
    Image.fromarray(np.clip(128 + (gx - gy) * 400, 0, 255).astype(np.uint8)).save("data-raw/previews/region.png")


if __name__ == "__main__":
    main()
