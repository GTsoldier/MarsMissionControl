#!/usr/bin/env python3
"""
Scan a HiRISE DTM and propose crop areas for the game (ridges, crater rims, scarps).

Writes to data-raw/previews/ (not shipped):
    overview.png        hillshade of the whole DTM with the candidate boxes numbered
    candidate_N.png     hillshade of each candidate (2x2 km by default), sun low from the west
    candidates.json     pixel centers to pass to prepare-dtm.py (--center-x / --center-y)

Usage:
    tools/.venv/Scripts/python tools/dtm-overview.py data-raw/DTEEC_....IMG [--size 2000] [--count 4]
"""
import argparse
import json
import pathlib

import numpy as np
import rasterio
from PIL import Image, ImageDraw
from rasterio.enums import Resampling
from rasterio.windows import Window

NODATA_LIMIT = -1e6


def read_scaled(src, step, window=None):
    """Read band 1 decimated by `step` (average), NaN where nodata."""
    w = window or Window(0, 0, src.width, src.height)
    shape = (max(1, int(w.height // step)), max(1, int(w.width // step)))
    a = src.read(1, window=w, out_shape=shape, resampling=Resampling.average, masked=True)
    a = np.ma.filled(a.astype(np.float64), np.nan)
    a[a < NODATA_LIMIT] = np.nan
    return a


def hillshade(dem, cell, azimuth=270.0, altitude=20.0):
    """Classic hillshade; low sun from the west reads ridges the way the dusk shot will."""
    filled = np.where(np.isnan(dem), np.nanmean(dem), dem)
    gy, gx = np.gradient(filled, cell)
    slope = np.arctan(np.hypot(gx, gy))
    aspect = np.arctan2(-gx, gy)
    az, alt = np.radians(360.0 - azimuth + 90.0), np.radians(altitude)
    hs = np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect)
    hs = np.clip(hs, 0, 1)
    hs[np.isnan(dem)] = 0
    return hs


def to_img(a):
    lo, hi = np.nanpercentile(a, [1, 99])
    return Image.fromarray((np.clip((a - lo) / max(hi - lo, 1e-9), 0, 1) * 255).astype(np.uint8))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("dtm")
    ap.add_argument("--size", type=float, default=2000, help="crop size in meters")
    ap.add_argument("--count", type=int, default=4)
    ap.add_argument("--out", default="data-raw/previews")
    ap.add_argument("--centers", help='hand-picked centers in DTM pixels, "x,y;x,y" (skips the automatic scan)')
    a = ap.parse_args()
    out = pathlib.Path(a.out)
    out.mkdir(parents=True, exist_ok=True)

    with rasterio.open(a.dtm) as src:
        res = abs(src.transform.a)
        print(f"DTM {src.width}x{src.height} px, {res:.2f} m/px, {src.width * res / 1000:.1f} x {src.height * res / 1000:.1f} km")
        step = max(1, int(round(8 / res)))  # ~8 m cells for the scan
        dem = read_scaled(src, step)
        cell = res * step
        crop = int(round(a.size / cell))

        # Score every crop window: relief inside the crop plus how much of it is steep (ridges, rims),
        # rejecting windows that touch nodata (DTM edges).
        filled = np.where(np.isnan(dem), np.nanmean(dem), dem)
        gy, gx = np.gradient(filled, cell)
        slope = np.degrees(np.arctan(np.hypot(gx, gy)))
        stride = max(1, crop // 6)
        cands = []
        for r in range(0, dem.shape[0] - crop, stride):
            for c in range(0, dem.shape[1] - crop, stride):
                win = dem[r:r + crop, c:c + crop]
                if np.isnan(win).mean() > 0.002:
                    continue
                relief = np.nanmax(win) - np.nanmin(win)
                s = slope[r:r + crop, c:c + crop]
                steep = (s > 12).mean()          # interesting terrain
                hazard = (s > 30).mean()         # too much cliff is unplayable
                score = relief * 0.5 + steep * 400 - hazard * 800
                cands.append((score, r, c, relief, steep))
        cands.sort(reverse=True)

        picked = []
        if a.centers:
            # Hand-picked: convert DTM pixel centers to scan-grid windows and score them for the report.
            cands = []
            for pair in a.centers.split(";"):
                x, y = (int(v) for v in pair.split(","))
                r, c = max(0, y // step - crop // 2), max(0, x // step - crop // 2)
                win = dem[r:r + crop, c:c + crop]
                s = slope[r:r + crop, c:c + crop]
                picked.append((0, r, c, float(np.nanmax(win) - np.nanmin(win)), float((s > 12).mean())))
        for cand in cands:
            _, r, c, *_ = cand
            if all(abs(r - pr) > crop * 0.8 or abs(c - pc) > crop * 0.8 for _, pr, pc, *_ in picked):
                picked.append(cand)
            if len(picked) == a.count:
                break

        # Overview with boxes.
        ov = to_img(hillshade(dem, cell)).convert("RGB")
        scale = 900 / ov.height
        ov = ov.resize((max(1, int(ov.width * scale)), 900), Image.LANCZOS)
        d = ImageDraw.Draw(ov)
        result = []
        for i, (score, r, c, relief, steep) in enumerate(picked, 1):
            x0, y0 = c * scale, r * scale
            x1, y1 = (c + crop) * scale, (r + crop) * scale
            d.rectangle([x0, y0, x1, y1], outline=(255, 140, 40), width=3)
            d.text((x0 + 5, y0 + 4), str(i), fill=(255, 220, 120))
            cx, cy = int((c + crop / 2) * step), int((r + crop / 2) * step)
            # Detailed preview at ~2 m.
            dstep = max(1, int(round(2 / res)))
            full = int(a.size / res)
            sub = read_scaled(src, dstep, Window(cx - full // 2, cy - full // 2, full, full))
            to_img(hillshade(sub, res * dstep)).save(out / f"candidate_{i}.png")
            result.append({
                "id": i, "center_x": cx, "center_y": cy,
                "relief_m": round(float(relief), 1), "steep_fraction": round(float(steep), 3),
            })
            print(f"#{i}: center ({cx}, {cy}) px  relief {relief:.0f} m  steep {steep * 100:.0f}%")
        ov.save(out / "overview.png")
        (out / "candidates.json").write_text(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
