// Height sources for the terrain.
// Procedural placeholder until the HiRISE DTM is prepared, then a binary heightmap from tools/prepare-dtm.py.
// Both expose the same interface: { size, heightAt(x, z) } in meters, world Y up.

function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise(x, y) {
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
export function createProceduralHeightfield() {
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

/**
 * Real terrain from tools/prepare-dtm.py: heightmap.bin (Uint16 little endian, row-major)
 * and heightmap.json { width, height, minHeight, maxHeight, metersPerPixel }.
 * Bilinear sampling, origin at the tile center, heights re-based so the center is near 0.
 */
export async function loadHeightfield(baseUrl = '/data') {
  const meta = await (await fetch(`${baseUrl}/heightmap.json`)).json();
  const buffer = await (await fetch(`${baseUrl}/heightmap.bin`)).arrayBuffer();
  const data = new Uint16Array(buffer);
  const { width, height, minHeight, maxHeight, metersPerPixel } = meta;
  const range = maxHeight - minHeight;
  const sizeX = (width - 1) * metersPerPixel;
  const sizeZ = (height - 1) * metersPerPixel;

  const sample = (ix, iz) => {
    ix = Math.min(width - 1, Math.max(0, ix));
    iz = Math.min(height - 1, Math.max(0, iz));
    return minHeight + (data[iz * width + ix] / 65535) * range;
  };

  const center = sample(width >> 1, height >> 1);

  function heightAt(x, z) {
    const fx = (x + sizeX / 2) / metersPerPixel;
    const fz = (z + sizeZ / 2) / metersPerPixel;
    const ix = Math.floor(fx), iz = Math.floor(fz);
    const tx = fx - ix, tz = fz - iz;
    const h00 = sample(ix, iz), h10 = sample(ix + 1, iz);
    const h01 = sample(ix, iz + 1), h11 = sample(ix + 1, iz + 1);
    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz - center;
  }

  return { size: Math.min(sizeX, sizeZ), heightAt, source: 'hirise', meta };
}

export { fbm, valueNoise };
