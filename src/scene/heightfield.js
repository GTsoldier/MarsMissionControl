// Height sources for the terrain. Both return the same "field":
//   { size, heightAt(x, z), layers: { base, region, far }, surface, source, meta }
// size: side of the play area in metres; world Y up, x east, z south, origin at the play area centre (height 0).
// heightAt is the single truth for rover, rocks, camera and (tappa 2) physics; the GPU terrain evaluates the same
// function from the same arrays (see groundNodes.js), so nothing floats or sinks.
import { makeLayer, smoothstep, blur } from './layers.js';
import { createDetailTile, DETAIL_TILE } from './detail.js';

function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function valueNoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
  const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x, y, octaves, lacunarity = 2.03, gain = 0.5) {
  let sum = 0, amp = 1, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x * freq, y * freq) * amp;
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

function ridged(x, y, octaves) {
  let sum = 0, amp = 0.5, freq = 1;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(valueNoise(x * freq, y * freq) * 2 - 1);
    sum += n * n * amp;
    amp *= 0.5;
    freq *= 2.1;
  }
  return sum;
}

// Bowl-shaped crater with a raised rim, the most recognisable Martian landform.
function crater(x, z, cx, cz, radius, depth) {
  const d = Math.hypot(x - cx, z - cz) / radius;
  if (d > 2.2) return 0;
  const bowl = d < 1 ? (d * d - 1) * depth : 0;
  const rim = Math.exp(-((d - 1) * (d - 1)) / 0.045) * depth * 0.35;
  const ejecta = d > 1 ? Math.exp(-(d - 1) * 2.5) * depth * 0.08 : 0;
  return bowl + rim + ejecta;
}

/**
 * Procedural Jezero-like floor: rolling plains, a ridge through the origin for the hero shot,
 * craters, and wind ripples in the lows.
 */
function createProceduralHeightfield() {
  const craters = [
    [140, -90, 38, 9], [-210, 60, 22, 5], [60, 260, 55, 12], [-90, -240, 14, 3],
    [320, 120, 30, 6], [-330, -160, 45, 10], [25, -38, 6, 1.2], [-48, 22, 4, 0.8],
  ];

  function heightAt(x, z) {
    const s = 1 / 260;
    let h = (fbm(x * s, z * s, 5) - 0.5) * 34;
    h += ridged(x / 140 + 7.3, z / 140 - 2.1, 4) * 16;

    // Ridge along X through the origin so the rover stands on a crest against the sky.
    const ridgeProfile = Math.exp(-(z * z) / (2 * 26 * 26));
    const ridgeFade = Math.exp(-(x * x) / (2 * 180 * 180));
    h += ridgeProfile * ridgeFade * (11 + fbm(x / 35, 3.1, 3) * 6);

    for (const [cx, cz, r, d] of craters) h += crater(x, z, cx, cz, r, d);

    // Wind ripples: anisotropic, strongest in the lows.
    const low = Math.max(0, 1 - (h + 5) / 14);
    const ripple = Math.sin(x * 0.55 + z * 0.18 + fbm(x / 9, z / 9, 2) * 5) * 0.12;
    h += ripple * low;

    // Small-scale roughness.
    h += (fbm(x / 3.2, z / 3.2, 3) - 0.5) * 0.35;
    return h;
  }

  return { size: 1400, heightAt, source: 'procedural' };
}

/** Metres over which the 1 m map blends into the region map, and the region map into the basin map. */
export const BASE_BLEND = 40;
export const REGION_BLEND = 900;

/** Ground type per base sample, from orthoimage brightness, slope and position on the relief. */
function classifySurface(base, ortho) {
  const { data, n, res } = base;
  const broad = blur(data, n, Math.round(14 / res));
  const sand = new Float32Array(n * n), rocky = new Float32Array(n * n), cavity = new Float32Array(n * n);
  let dark = null;
  if (ortho) {
    const o = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) o[j * n + i] = ortho.sample(i / (n - 1), j / (n - 1));
    }
    dark = blur(o, n, Math.round(5 / res));
  }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const gx = (data[k + (i < n - 1 ? 1 : 0)] - data[k - (i > 0 ? 1 : 0)]) / (2 * res);
      const gz = (data[k + (j < n - 1 ? n : 0)] - data[k - (j > 0 ? n : 0)]) / (2 * res);
      const slope = Math.hypot(gx, gz);
      const above = data[k] - broad[k]; // > 0 on rims and knobs, < 0 in hollows
      const flat = 1 - smoothstep(0.12, 0.34, slope);
      const byTone = dark ? 1 - smoothstep(0.2, 0.46, dark[k]) : 0;
      const hollow = smoothstep(0.05, 0.9, -above);
      sand[k] = Math.min(1, flat * Math.max(byTone * (1 - smoothstep(0.2, 1, above)), hollow * 0.9));
      rocky[k] = Math.min(1, smoothstep(0.1, 0.36, slope) * 0.8 + smoothstep(0.15, 1.1, above) * 0.9);
      cavity[k] = Math.max(-1, Math.min(1, above / 1.6));
    }
  }
  const layer = (a) => makeLayer(blur(a, n, 1), n, res, base.x0, base.half);
  return { sand: layer(sand), rocky: layer(rocky), cavity: layer(cavity) };
}

/** Assemble the field from its layers (region and far optional). */
function createField({ base, region, far, ortho, source, meta }) {
  const surface = classifySurface(base, ortho);
  const detail = createDetailTile();
  const { half } = base;

  const wrap = (a, x, z) => {
    const n = detail.n;
    const fx = (x / DETAIL_TILE) * n - 0.5, fz = (z / DETAIL_TILE) * n - 0.5;
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    const i0 = ((i % n) + n) % n, j0 = (((j % n) + n) % n) * n, i1 = (i0 + 1) % n, j1 = (j0 + n) % (n * n);
    return (a[j0 + i0] * (1 - tx) + a[j0 + i1] * tx) * (1 - tz) + (a[j1 + i0] * (1 - tx) + a[j1 + i1] * tx) * tz;
  };

  /** Relief without the sub-metre detail (cheap: LOD bounds, large-scale queries). */
  function coarseAt(x, z) {
    const edge = half - Math.max(Math.abs(x), Math.abs(z));
    if (edge >= BASE_BLEND) return base.bilinear(x, z);
    const rEdge = region.half - Math.max(Math.abs(x), Math.abs(z));
    let h = rEdge <= 0 ? far.bilinear(x, z) : region.bilinear(x, z);
    if (rEdge > 0 && rEdge < REGION_BLEND) h += (far.bilinear(x, z) - h) * (1 - smoothstep(0, REGION_BLEND, rEdge));
    if (edge > 0) h += (base.bilinear(x, z) - h) * smoothstep(0, BASE_BLEND, edge);
    return h;
  }

  function heightAt(x, z) {
    const edge = half - Math.max(Math.abs(x), Math.abs(z));
    if (edge <= 0) return coarseAt(x, z);
    const w = smoothstep(0, BASE_BLEND, edge);
    const sand = surface.sand.bilinear(x, z);
    const fine = base.bicubic(x, z)
      + wrap(detail.undulation, x, z) * (1 - 0.6 * sand) + wrap(detail.ripples, x, z) * sand;
    return w === 1 ? fine : coarseAt(x, z) * (1 - w) + fine * w;
  }

  return { size: half * 2, heightAt, coarseAt, layers: { base, region, far }, surface, detail, source, meta };
}

async function fetchLayer(baseUrl, name, centred) {
  const meta = await (await fetch(`${baseUrl}/${name}.json`)).json();
  const raw = new Uint16Array(await (await fetch(`${baseUrl}/${name}.bin`)).arrayBuffer());
  if (raw.length !== meta.width * meta.height) throw new Error(`${name}.bin does not match ${name}.json`);
  const { minHeight, maxHeight, metersPerPixel: res, width: n } = meta;
  const k = (maxHeight - minHeight) / 65535;
  const data = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) data[i] = minHeight + raw[i] * k;
  // heightmap samples sit on the tile border (n = size + 1); region and far samples are pixel centres.
  const half = centred ? (n * res) / 2 : ((n - 1) * res) / 2;
  return { layer: makeLayer(data, n, res, centred ? res / 2 - half : -half, half), meta };
}

/** Brightness (0..1) of a grayscale image, sampled with u, v in 0..1. */
function readImage(image) {
  const w = image.width, h = image.height;
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0);
  const px = ctx.getImageData(0, 0, w, h).data;
  return {
    sample: (u, v) => px[(Math.min(h - 1, Math.floor(v * h)) * w + Math.min(w - 1, Math.floor(u * w))) * 4] / 255,
  };
}

/**
 * Real terrain: play area from tools/prepare-dtm.py, surroundings from tools/prepare-region.py.
 * orthoImage: optional HiRISE orthoimage of the play area, used to find dark sand.
 */
export async function loadHeightfield(baseUrl = '/data', orthoImage = null) {
  const [b, r, f] = await Promise.all([
    fetchLayer(baseUrl, 'heightmap', false), fetchLayer(baseUrl, 'region', true), fetchLayer(baseUrl, 'far', true),
  ]);
  const base = b.layer;
  const centre = base.at(base.n >> 1, base.n >> 1);
  for (const { data } of [base, r.layer, f.layer]) for (let i = 0; i < data.length; i++) data[i] -= centre;
  return createField({
    base, region: r.layer, far: f.layer, ortho: orthoImage && readImage(orthoImage), source: 'hirise', meta: b.meta,
  });
}

/** Procedural stand-in on the same layers (2 m samples), flat plains around. */
export function createProceduralField() {
  const p = createProceduralHeightfield();
  const n = 701, res = 2, half = 700;
  const data = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) data[j * n + i] = p.heightAt(i * res - half, j * res - half);
  const base = makeLayer(data, n, res, -half, half);
  const flat = (r, size) => makeLayer(new Float32Array(size * size), size, r, r / 2 - (r * size) / 2, (r * size) / 2);
  return createField({ base, region: flat(256, 32), far: flat(2560, 32), source: 'procedural' });
}
