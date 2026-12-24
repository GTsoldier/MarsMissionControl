// The fine texture of the rover's surfaces, drawn once at start-up: a tile with the slope of the paint's grain (red, green),
// clumps of dust (blue) and hairline scratches (alpha).
import * as THREE from 'three/webgpu';

const N = 512;

function random(seed) {
  let s = seed;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/** Smooth noise that tiles, 0..1. cells: how many across. */
function noise(cells, next) {
  const grid = Float32Array.from({ length: cells * cells }, next), out = new Float32Array(N * N), ease = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < N; y++) {
    const v = (y / N) * cells, j = Math.floor(v), fy = ease(v - j), a = (j % cells) * cells, b = ((j + 1) % cells) * cells;
    for (let x = 0; x < N; x++) {
      const u = (x / N) * cells, i = Math.floor(u), fx = ease(u - i), i1 = (i + 1) % cells;
      out[y * N + x] = (grid[a + i] * (1 - fx) + grid[a + i1] * fx) * (1 - fy) + (grid[b + i] * (1 - fx) + grid[b + i1] * fx) * fy;
    }
  }
  return out;
}

export function createGrain() {
  const next = random(41), blend = (list) => {
    const out = new Float32Array(N * N);
    for (const [cells, weight] of list) { const n = noise(cells, next); for (let i = 0; i < out.length; i++) out[i] += n[i] * weight; }
    return out;
  };
  const paint = blend([[24, 1.1], [64, 0.7], [150, 0.45]]), clumps = blend([[5, 0.22], [11, 0.2], [27, 0.2], [70, 0.2], [190, 0.18]]);
  const scratches = new Float32Array(N * N);
  for (let k = 0; k < 260; k++) {
    let x = next() * N, y = next() * N, a = next() * Math.PI * 2;
    const length = 12 + 150 * next() ** 3, strong = 0.25 + 0.75 * next() ** 2, bend = (next() - 0.5) * 0.012;
    for (let s = 0; s < length; s++) {
      const i = (((y | 0) + N) % N) * N + (((x | 0) + N) % N);
      scratches[i] = Math.max(scratches[i], strong * Math.sin((Math.PI * s) / length));
      x += Math.cos(a); y += Math.sin(a); a += bend;
    }
  }
  const data = new Uint8Array(N * N * 4), at = (x, y) => paint[((y + N) % N) * N + ((x + N) % N)];
  let low = Infinity, high = -Infinity;
  for (const v of clumps) { low = Math.min(low, v); high = Math.max(high, v); }
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      data[i * 4] = 127.5 + 127 * Math.max(-1, Math.min(1, (at(x + 1, y) - at(x - 1, y)) * 2.2));
      data[i * 4 + 1] = 127.5 + 127 * Math.max(-1, Math.min(1, (at(x, y + 1) - at(x, y - 1)) * 2.2));
      data[i * 4 + 2] = (255 * (clumps[i] - low)) / (high - low);
      data[i * 4 + 3] = 255 * scratches[i];
    }
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
