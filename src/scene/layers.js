// Height layers: square Float32 grids nested around the origin (play area 1 m, region 8 m, crater basin 64 m).
// World axes: x east, z south, metres. The same arrays feed the CPU (heightAt) and the GPU textures.

/** x0: world coordinate of the first sample; res: metres per sample; half: half side of the covered square. */
export function makeLayer(data, n, res, x0, half) {
  const at = (i, j) => data[
    (j < 0 ? 0 : j >= n ? n - 1 : j) * n + (i < 0 ? 0 : i >= n ? n - 1 : i)
  ];

  function bilinear(x, z) {
    const fx = (x - x0) / res, fz = (z - x0) / res;
    const i = Math.floor(fx), j = Math.floor(fz);
    const tx = fx - i, tz = fz - j;
    return (at(i, j) * (1 - tx) + at(i + 1, j) * tx) * (1 - tz)
      + (at(i, j + 1) * (1 - tx) + at(i + 1, j + 1) * tx) * tz;
  }

  // Catmull-Rom: passes through the samples with continuous slope, so 1 m data has no visible facets up close.
  function bicubic(x, z) {
    const fx = (x - x0) / res, fz = (z - x0) / res;
    const i = Math.floor(fx), j = Math.floor(fz);
    const wx = catmullRom(fx - i), wz = catmullRom(fz - j);
    let h = 0;
    for (let b = 0; b < 4; b++) {
      h += wz[b] * (at(i - 1, j + b - 1) * wx[0] + at(i, j + b - 1) * wx[1]
        + at(i + 1, j + b - 1) * wx[2] + at(i + 2, j + b - 1) * wx[3]);
    }
    return h;
  }

  return { data, n, res, x0, half, at, bilinear, bicubic };
}

function catmullRom(t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    -0.5 * t + t2 - 0.5 * t3,
    1 - 2.5 * t2 + 1.5 * t3,
    0.5 * t + 2 * t2 - 1.5 * t3,
    -0.5 * t2 + 0.5 * t3,
  ];
}

export function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Two passes of a separable box blur (tent filter), O(n) in the radius. */
export function blur(src, n, radius) {
  let a = Float32Array.from(src), b = new Float32Array(src.length);
  const k = 1 / (2 * radius + 1);
  for (let pass = 0; pass < 4; pass++) {
    const alongX = pass % 2 === 0;
    const s = alongX ? 1 : n, line = alongX ? n : 1;
    for (let l = 0; l < n; l++) {
      const o = l * line;
      let sum = a[o] * (radius + 1);
      for (let i = 0; i < radius; i++) sum += a[o + Math.min(i, n - 1) * s];
      for (let i = 0; i < n; i++) {
        sum += a[o + Math.min(i + radius, n - 1) * s] - a[o + Math.max(i - radius - 1, 0) * s];
        b[o + i * s] = sum * k;
      }
    }
    [a, b] = [b, a];
  }
  return a;
}
