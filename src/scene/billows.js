// The surface of a cloud of dust, as a tile that repeats: round lobes melted into each other, smaller ones on top, and loose wisps.
// No rendering code: it runs in a worker.
export const N = 512;
const LOBES = [[4, 1], [9, 0.5], [21, 0.2]]; // across the tile, height
const WISPS = [[16, 0.1], [32, 0.06], [64, 0.035], [128, 0.018]];
const MELT = 9; // how sharp the folds between lobes are

function hash(x, y, k) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(k, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Soft noise that repeats after `cells`. x, y in cells. */
function noise(x, y, cells, k) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), w = (n) => ((n % cells) + cells) % cells;
  const at = (p, q) => hash(w(p), w(q), k);
  return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
}

function blur(src, r) {
  const pass = (from, across) => {
    const out = new Float32Array(N * N);
    for (let a = 0; a < N; a++) {
      const index = (b) => { const t = (b + N * 4) % N; return across ? a * N + t : t * N + a; };
      let sum = 0;
      for (let b = -r; b <= r; b++) sum += from[index(b)];
      for (let b = 0; b < N; b++) { out[index(b)] = sum / (2 * r + 1); sum += from[index(b + r + 1)] - from[index(b - r)]; }
    }
    return out;
  };
  return pass(pass(src, true), false);
}

/** RGBA: height, slope across, slope up (0.5 = flat), and light left in the folds. */
export function createBillows() {
  const height = new Float32Array(N * N);
  LOBES.forEach(([cells, amount], o) => {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      // Bent a little, so that no lobe is a circle.
      const s = (x / N) * cells, t = (y / N) * cells;
      const u = s + (noise(s * 2, t * 2, cells * 2, o + 20) - 0.5) * 0.7, v = t + (noise(s * 2, t * 2, cells * 2, o + 30) - 0.5) * 0.7, i0 = Math.floor(u), j0 = Math.floor(v);
      let sum = 0;
      for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) {
        const a = ((i % cells) + cells) % cells, b = ((j % cells) + cells) % cells, size = 0.85 + 0.5 * hash(a, b, o + 90);
        const dx = i + hash(a, b, o) - u, dy = j + hash(a, b, o + 50) - v, d = (dx * dx + dy * dy) / (size * size);
        if (d < 1) sum += Math.exp(MELT * (1 - d) * (1.6 - 0.6 * d) * size) - 1;
      }
      height[y * N + x] += (Math.log(1 + sum) / MELT) * amount * 0.62;
    }
  });
  WISPS.forEach(([cells, amount], o) => {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) height[y * N + x] += (noise((x / N) * cells, (y / N) * cells, cells, o + 200) - 0.5) * amount;
  });

  let low = Infinity, high = -Infinity;
  for (const h of height) { low = Math.min(low, h); high = Math.max(high, h); }
  for (let i = 0; i < height.length; i++) height[i] = (height[i] - low) / (high - low);

  // Folds: how much lower a point is than what surrounds it, near and far.
  const near = blur(blur(height, 9), 9), far = blur(blur(height, 30), 30);
  const data = new Uint8Array(N * N * 4), byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, h = height[i];
    const gx = height[y * N + ((x + 1) % N)] - height[y * N + ((x + N - 1) % N)], gy = height[((y + 1) % N) * N + x] - height[((y + N - 1) % N) * N + x];
    data[i * 4] = byte(h);
    data[i * 4 + 1] = byte(0.5 - gx * 9);
    data[i * 4 + 2] = byte(0.5 - gy * 9);
    data[i * 4 + 3] = byte(0.72 + (h - near[i]) * 1.8 + (h - far[i]) * 1.1);
  }
  return data;
}
