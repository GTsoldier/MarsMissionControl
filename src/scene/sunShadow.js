// Shadows cast by the relief itself, over the whole map and at any sun height (shadow maps only cover the rover's
// surroundings). For every grid cell: how high above the ground the shadow reaches, computed by sweeping the
// heightfield once along the sun direction. Two sweeps with slightly different sun heights give a penumbra
// that widens with distance.

/**
 * Returns { top, over }: top = height reached by ground or shadow, over = shadow height minus ground (negative = lit).
 * outside(x, z): shadow-top height where the ray leaves this grid (from a coarser layer), or -Infinity.
 */
function sweep(layer, sunDir, tan, outside) {
  const { data, n, res, x0 } = layer;
  const out = new Float32Array(n * n), over = new Float32Array(n * n);
  const horizontal = Math.hypot(sunDir.x, sunDir.z) || 1;
  const sx = sunDir.x / horizontal, sz = sunDir.z / horizontal;
  const alongZ = Math.abs(sz) >= Math.abs(sx);
  const major = alongZ ? sz : sx, minor = (alongZ ? sx : sz) / Math.abs(major);
  const dir = Math.sign(major) || 1;
  const drop = (res / Math.abs(major)) * tan;
  const stepMajor = alongZ ? n : 1, stepMinor = alongZ ? 1 : n;
  const shift = Math.floor(minor), t = minor - shift;
  for (let a = 0; a < n; a++) {
    const m = dir > 0 ? n - 1 - a : a; // start from the side facing the sun
    const prev = m + dir;
    for (let b = 0; b < n; b++) {
      const k = m * stepMajor + b * stepMinor;
      const b0 = b + shift;
      let top;
      if (prev < 0 || prev >= n || b0 < 0 || b0 + 1 >= n) {
        const wMajor = x0 + prev * res, wMinor = x0 + (b + minor) * res;
        top = outside ? (alongZ ? outside(wMinor, wMajor) : outside(wMajor, wMinor)) : -Infinity;
      } else {
        const p = prev * stepMajor + b0 * stepMinor;
        top = out[p] * (1 - t) + out[p + stepMinor] * t;
      }
      const shade = Math.max(top - drop, data[k] - 100); // finite where nothing blocks the sun
      over[k] = shade - data[k];
      out[k] = Math.max(data[k], shade);
    }
  }
  return { top: out, over };
}

/** One sweep per layer, coarse to fine; tan: tangent of the sun's elevation. */
export function shadowPass(layers, sunDir, tan) {
  let coarse = null;
  return layers.map((layer) => {
    const c = coarse;
    const outside = c && ((x, z) => {
      const i = Math.min(c.layer.n - 1, Math.max(0, Math.round((x - c.layer.x0) / c.layer.res)));
      const j = Math.min(c.layer.n - 1, Math.max(0, Math.round((z - c.layer.x0) / c.layer.res)));
      const k = j * c.layer.n + i;
      // Only the shadowed excess is taken from the coarse grid: its ground may be off by a few decimetres.
      return c.over[k] > 0.5 ? c.top[k] : -Infinity;
    });
    coarse = { layer, ...sweep(layer, sunDir, tan, outside) };
    return coarse;
  });
}

/**
 * Shadows for one fixed sun. Returns, per layer in `layers` (coarse to fine), { umbra, penumbra }: heights above ground
 * below which a point is fully / partly shadowed (negative: the sun clears the ground).
 */
export function computeSunShadows(layers, sunDir, softness = 0.006) {
  const tan = Math.max(sunDir.y, 0.001) / Math.hypot(sunDir.x, sunDir.z);
  const high = shadowPass(layers, sunDir, tan + softness), low = shadowPass(layers, sunDir, Math.max(tan - softness, 0.0005));
  return layers.map((_, i) => ({ umbra: high[i].over, penumbra: low[i].over }));
}
