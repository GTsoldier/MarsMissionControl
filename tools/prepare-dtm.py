#!/usr/bin/env python3
"""
Convert a HiRISE DTM (PDS .IMG or GeoTIFF) and its orthoimage into game assets.

Input  (data-raw/):  the DTM file, e.g. DTEEC_023524_1985_023379_1985_U01.IMG
                     optionally the matching ortho, e.g. ESP_023524_1985_RED_C_01_ORTHO.JP2
Output (public/data/):
    heightmap.relief  16-bit heights packed by relief.py, row-major, 0..65535 mapped to minHeight..maxHeight
    heightmap.json  { width, height, minHeight, maxHeight, metersPerPixel, source }
    ortho.jpg       grayscale orthoimage cropped to the same area (if provided)

Usage:
    pip install rasterio numpy pillow
    python3 tools/prepare-dtm.py data-raw/DTEEC_....IMG --ortho data-raw/ESP_..._ORTHO.JP2 --size 2000 --res 1
    python3 tools/prepare-dtm.py data-raw/DTEEC_....IMG --center-x 1200 --center-y 5400   # pick the crop center in pixels

The crop defaults to the DTM center. Choose an area with a ridge or a crater rim for the hero shot.
"""
import argparse
import json
import pathlib

import numpy as np
import rasterio
from rasterio.enums import Resampling

from relief import pack
from rasterio.windows import Window


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("dtm")
    ap.add_argument("--ortho")
    ap.add_argument("--size", type=float, default=2000, help="crop size in meters")
    ap.add_argument("--res", type=float, default=1.0, help="output meters per pixel")
    ap.add_argument("--center-x", type=int, help="crop center column in DTM pixels")
    ap.add_argument("--center-y", type=int, help="crop center row in DTM pixels")
    ap.add_argument("--out", default="public/data")
    a = ap.parse_args()

    out = pathlib.Path(a.out)
    out.mkdir(parents=True, exist_ok=True)

    with rasterio.open(a.dtm) as src:
        src_res = abs(src.transform.a)
        crop_px = int(a.size / src_res)
        cx = a.center_x if a.center_x is not None else src.width // 2
        cy = a.center_y if a.center_y is not None else src.height // 2
        win = Window(cx - crop_px // 2, cy - crop_px // 2, crop_px, crop_px)
        out_px = int(a.size / a.res) + 1
        dem = src.read(1, window=win, out_shape=(out_px, out_px), resampling=Resampling.bilinear, masked=True)
        bounds = src.window_bounds(win)

    # HiRISE DTMs use a large negative nodata value; fill holes with the local mean so the mesh has no spikes.
    dem = np.ma.filled(dem.astype(np.float64), np.nan)
    dem[dem < -1e6] = np.nan
    if np.isnan(dem).any():
        dem = np.where(np.isnan(dem), np.nanmean(dem), dem)

    lo, hi = float(dem.min()), float(dem.max())
    q = np.round((dem - lo) / max(hi - lo, 1e-6) * 65535).astype("<u2")
    (out / "heightmap.relief").write_bytes(pack(q))
    meta = {
        "width": int(q.shape[1]), "height": int(q.shape[0]),
        "minHeight": lo, "maxHeight": hi, "metersPerPixel": a.res,
        "source": pathlib.Path(a.dtm).name,
    }
    (out / "heightmap.json").write_text(json.dumps(meta, indent=2))
    print(f"heightmap {meta['width']}x{meta['height']}  relief {hi - lo:.1f} m")

    if a.ortho:
        from PIL import Image
        with rasterio.open(a.ortho) as o:
            ow = o.window(*bounds)
            img = o.read(1, window=ow, out_shape=(2048, 2048), resampling=Resampling.lanczos)
        img = img.astype(np.float64)
        lo_i, hi_i = np.percentile(img[img > 0], [0.5, 99.5])
        img = np.clip((img - lo_i) / (hi_i - lo_i), 0, 1)
        Image.fromarray((img * 255).astype(np.uint8)).save(out / "ortho.jpg", quality=92)
        print("ortho.jpg 2048x2048")


if __name__ == "__main__":
    main()
