"""Heights on disk: a map of 16-bit numbers, losslessly packed to half its size for the download.

Each height is stored as its difference from the plane through its three neighbours already read (left, above, above left),
low bytes first and then high bytes, deflated. src/scene/relief.js reads it.
"""
import zlib
import numpy as np


def pack(q):
    h = np.asarray(q, dtype=np.int64)
    d = h.copy()
    d[1:, 1:] -= h[1:, :-1] + h[:-1, 1:] - h[:-1, :-1]
    d[0, 1:] -= h[0, :-1]
    d[1:, 0] -= h[:-1, 0]
    return zlib.compress((d & 0xFFFF).astype("<u2").view(np.uint8).reshape(-1, 2).T.tobytes(), 9)


def unpack(data, width):
    b = np.frombuffer(zlib.decompress(data), np.uint8).reshape(2, -1)
    d = (b[0].astype(np.int64) + b[1].astype(np.int64) * 256).reshape(-1, width)
    return (np.cumsum(np.cumsum(d, axis=0), axis=1) & 0xFFFF).astype("<u2")
