// Tileable ground detail below the 1 m resolution of the DTM, generated once at load.
// Displacement tile (DETAIL_TILE m): undulations and wind ripples, real geometry shared by GPU mesh and CPU heightAt.
// Micro tile (MICRO_TILE m): pebbles and grain, normals and colour only.
export const DETAIL_TILE = 32;
export const MICRO_TILE = 3.5;

export function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Gradient noise on a wrapping lattice of period x period cells, evaluated on an n x n grid. */
function periodicNoise(n, period, rand) {
  const g = new Float32Array(period * period * 2);
  for (let i = 0; i < period * period; i++) {
    const a = rand() * Math.PI * 2;
    g[i * 2] = Math.cos(a); g[i * 2 + 1] = Math.sin(a);
  }
  const out = new Float32Array(n * n);
  const cell = new Int32Array(n), frac = new Float32Array(n), ease = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const f = (i / n) * period;
    cell[i] = Math.floor(f);
    const t = f - cell[i];
    frac[i] = t; ease[i] = t * t * t * (t * (t * 6 - 15) + 10);
  }
  for (let j = 0; j < n; j++) {
    const y0 = cell[j] * period, y1 = ((cell[j] + 1) % period) * period;
    const fy = frac[j], v = ease[j];
    for (let i = 0; i < n; i++) {
      const x0 = cell[i], x1 = (x0 + 1) % period;
      const fx = frac[i], u = ease[i];
      const a = (y0 + x0) * 2, b = (y0 + x1) * 2, c = (y1 + x0) * 2, d = (y1 + x1) * 2;
      const top = (g[a] * fx + g[a + 1] * fy) * (1 - u) + (g[b] * (fx - 1) + g[b + 1] * fy) * u;
      const bot = (g[c] * fx + g[c + 1] * (fy - 1)) * (1 - u) + (g[d] * (fx - 1) + g[d + 1] * (fy - 1)) * u;
      out[j * n + i] = (top * (1 - v) + bot * v) * 1.5;
    }
  }
  return out;
}

function gradient(h, n, texel, out, stride, offset) {
  const k = 0.5 / texel;
  for (let j = 0; j < n; j++) {
    const up = ((j + n - 1) % n) * n, down = ((j + 1) % n) * n;
    for (let i = 0; i < n; i++) {
      const o = (j * n + i) * stride + offset;
      out[o] = (h[j * n + ((i + 1) % n)] - h[j * n + ((i + n - 1) % n)]) * k;
      out[o + 1] = (h[down + i] - h[up + i]) * k;
    }
  }
}

/** { n, undulation, ripples: Float32Array metres; slopes: RGBA (undulation dx, dz, ripples dx, dz) } */
export function createDetailTile(n = 1024) {
  const rand = mulberry32(41);
  const undulation = new Float32Array(n * n);
  for (const [period, amp] of [[7, 0.055], [15, 0.034], [31, 0.018], [67, 0.009], [140, 0.004]]) {
    const o = periodicNoise(n, period, rand);
    for (let i = 0; i < o.length; i++) undulation[i] += o[i] * amp;
  }
  // Wind ripples: sharp crests across the wind about 2 m apart, bent and broken up by noise, with finer ones between.
  const bend = periodicNoise(n, 5, rand), bend2 = periodicNoise(n, 13, rand), broken = periodicNoise(n, 6, rand);
  const ripples = new Float32Array(n * n);
  const TAU = Math.PI * 2;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i, u = i / n, v = j / n;
      const phase = TAU * (13 * u + 5 * v) + bend[k] * 7 + bend2[k] * 2.2;
      const crest = 1 - Math.abs(Math.sin(phase * 0.5));
      const strength = Math.min(1, Math.max(0.12, 0.65 + broken[k] * 1.3));
      const fine = Math.sin(TAU * (92 * u + 47 * v) + bend[k] * 34 + bend2[k] * 9);
      ripples[k] = (crest * crest * 0.6 + crest * 0.4) * 0.1 * strength + fine * 0.0045;
    }
  }
  const slopes = new Float32Array(n * n * 4);
  gradient(undulation, n, DETAIL_TILE / n, slopes, 4, 0);
  gradient(ripples, n, DETAIL_TILE / n, slopes, 4, 2);
  return { n, undulation, ripples, slopes };
}

/** RGBA per texel: slope dx, slope dz, pebble tone (0 = bare ground, else 0.2..1), grain (-1..1). */
export function createMicroTile(n = 1024) {
  const rand = mulberry32(97);
  const texel = MICRO_TILE / n;
  const h = new Float32Array(n * n), tone = new Float32Array(n * n), grain = new Float32Array(n * n);
  for (const [period, amp] of [[22, 0.5], [61, 0.35], [170, 0.35], [340, 0.3]]) {
    const o = periodicNoise(n, period, rand);
    for (let i = 0; i < o.length; i++) grain[i] += o[i] * amp;
  }
  for (let i = 0; i < h.length; i++) h[i] = grain[i] * 0.0035;

  // Pebbles: irregular faceted domes, many small and few large, clustered.
  const clump = periodicNoise(n, 7, rand);
  for (let p = 0; p < 9000; p++) {
    const cx = rand() * n, cy = rand() * n;
    if (clump[Math.floor(cy) * n + Math.floor(cx)] + 0.35 < rand() * 0.9) continue;
    const r = Math.min(0.02, 0.0055 / Math.pow(1 - rand() * 0.95, 0.5));
    const R = r / texel;
    const a = rand() * Math.PI, ca = Math.cos(a), sa = Math.sin(a);
    const squash = 0.6 + rand() * 0.4, k3 = rand() * 6.28, k5 = rand() * 6.28, value = 0.2 + rand() * 0.8;
    const m = Math.ceil(R * 1.3);
    for (let dy = -m; dy <= m; dy++) {
      for (let dx = -m; dx <= m; dx++) {
        const x = (dx * ca + dy * sa) / R, y = (-dx * sa + dy * ca) / (R * squash);
        const ang = Math.atan2(y, x);
        const d = Math.hypot(x, y) * (1 + 0.13 * Math.sin(ang * 3 + k3) + 0.08 * Math.sin(ang * 5 + k5));
        if (d >= 1) continue;
        const k = ((Math.floor(cy) + dy + n) % n) * n + ((Math.floor(cx) + dx + n) % n);
        const top = r * 0.8 * Math.sqrt(1 - d * d);
        if (top > h[k]) { h[k] = top + grain[k] * 0.001; tone[k] = value; }
      }
    }
  }
  const out = new Float32Array(n * n * 4);
  gradient(h, n, texel, out, 4, 0);
  for (let i = 0; i < n * n; i++) { out[i * 4 + 2] = tone[i]; out[i * 4 + 3] = grain[i]; }
  return { n, data: out };
}
