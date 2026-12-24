// Thickness of a cloud of dust, as a block that repeats in every direction: round puffs melted into each other, and finer
// ones for their edges. No rendering code: it runs in a worker.
export const N = 64;

function hash(x, y, z, k) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(k, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Puffs: 1 at the middle of each, 0 between them, soft everywhere. cells: how many across the block. */
function puffs(cells, k) {
  const at = new Float32Array(cells ** 3 * 3), out = new Float32Array(N ** 3), wrap = (n) => ((n % cells) + cells) % cells;
  for (let z = 0, i = 0; z < cells; z++) for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) for (let c = 0; c < 3; c++) at[i++] = hash(x, y, z, k + c * 17);
  for (let z = 0, o = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = ((x + 0.5) / N) * cells, v = ((y + 0.5) / N) * cells, w = ((z + 0.5) / N) * cells, i0 = Math.floor(u), j0 = Math.floor(v), k0 = Math.floor(w);
    let sum = 0;
    for (let c = k0 - 1; c <= k0 + 1; c++) for (let b = j0 - 1; b <= j0 + 1; b++) for (let a = i0 - 1; a <= i0 + 1; a++) {
      const p = ((wrap(c) * cells + wrap(b)) * cells + wrap(a)) * 3, dx = a + at[p] - u, dy = b + at[p + 1] - v, dz = c + at[p + 2] - w, d = dx * dx + dy * dy + dz * dz;
      if (d < 1) sum += (1 - d) ** 3; // no creases: where two meet they add up
    }
    out[o++] = sum;
  }
  return out;
}

/** Two bytes for each point: large puffs, and the finer ones. */
export function createBillows() {
  const mix = (parts) => {
    const out = new Float32Array(N ** 3);
    parts.forEach(([cells, amount], o) => puffs(cells, cells * 31 + o).forEach((v, i) => { out[i] += v * amount; }));
    let low = Infinity, high = -Infinity;
    for (const v of out) { low = Math.min(low, v); high = Math.max(high, v); }
    return out.map((v) => (v - low) / (high - low));
  };
  const large = mix([[4, 1], [8, 0.5], [16, 0.22]]), fine = mix([[6, 1], [13, 0.6], [24, 0.35]]), data = new Uint8Array(N ** 3 * 2);
  for (let i = 0; i < N ** 3; i++) { data[i * 2] = Math.round(large[i] * 255); data[i * 2 + 1] = Math.round(fine[i] * 255); }
  return data;
}
