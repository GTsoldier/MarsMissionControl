// From the depth pictures of the rover's cameras to a map of hazards, one metre per cell. For every cell seen by the
// cameras: a plane through the ground around it gives the slope, what sticks out of the plane gives the roughness (rocks).
// What no camera saw (behind crests and boulders, or too far to resolve) stays unknown. No rendering code.
export const CELL = 1; // metres

const ramp = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
/** 0 safe .. 1 no go. slope: rise over run; bump: metres above the plane of the ground; sand: 0..1. */
export function hazard(slope, bump, sand) {
  // Soft sand is judged by its colour. It slips more the steeper it is.
  return Math.max(ramp(0.18, 0.44, slope), ramp(0.13, 0.29, bump), ramp(0.7, 0.82, sand) * 0.7 + ramp(0.55, 0.78, sand) * ramp(0.08, 0.22, slope) * 0.6);
}
/** Least squares plane through points [x, y, z]: gradient and height. Flat when the points do not tell. */
function plane(points) {
  const m = points.length;
  let mx = 0, my = 0, mz = 0, xx = 0, xz = 0, zz = 0, xy = 0, zy = 0;
  for (const p of points) { mx += p[0] / m; my += p[1] / m; mz += p[2] / m; }
  for (const p of points) {
    const x = p[0] - mx, y = p[1] - my, z = p[2] - mz;
    xx += x * x; xz += x * z; zz += z * z; xy += x * y; zy += z * y;
  }
  const det = xx * zz - xz * xz, sure = m >= 4 && det > 0.02 * (xx + zz) ** 2;
  const gx = sure ? (xy * zz - zy * xz) / det : 0, gz = sure ? (zy * xx - xy * xz) / det : 0;
  return { gx, gz, y: (x, z) => my + gx * (x - mx) + gz * (z - mz) };
}

/** 0 is kept for "unknown". */
export const encode = (risk) => 1 + Math.round(Math.min(1, risk) * 254);

export class Scan {
  /** Centred on the camera (metres), square, `range` metres each way. */
  constructor(x, z, range) {
    this.range = range;
    this.n = Math.ceil((2 * range) / CELL) + 1;
    this.i0 = Math.floor(x / CELL - this.n / 2); this.j0 = Math.floor(z / CELL - this.n / 2);
    this.x = x; this.z = z;
    // count, lowest point, highest point (x, y, z from the camera's place)
    this.stats = new Float32Array(this.n * this.n * 7);
    this.y0 = null;
  }

  /**
   * One depth picture. data: 4 floats per pixel, the first is the view depth (negative, 0 = sky), top row first.
   * eye, right, up, forward: { x, y, z }; tanX, tanY: half extents of the picture at depth 1.
   * skip: { x, z, radius } where the rover itself stands.
   */
  add(data, width, height, { eye, right, up, forward, tanX, tanY }, skip) {
    const { stats: s, n, i0, j0, range } = this;
    this.y0 ??= eye.y;
    for (let v = 0; v < height; v++) {
      const b = (1 - (2 * (v + 0.5)) / height) * tanY;
      for (let u = 0; u < width; u++) {
        const depth = -data[(v * width + u) * 4];
        if (depth <= 0 || depth > range * 1.5) continue;
        const a = ((2 * (u + 0.5)) / width - 1) * tanX;
        const x = eye.x + (forward.x + right.x * a + up.x * b) * depth, z = eye.z + (forward.z + right.z * a + up.z * b) * depth;
        const dx = x - skip.x, dz = z - skip.z, far = dx * dx + dz * dz;
        if (far < skip.radius * skip.radius || far > range * range) continue;
        const i = Math.floor(x / CELL) - i0, j = Math.floor(z / CELL) - j0;
        if (i < 0 || j < 0 || i >= n || j >= n) continue;
        const y = eye.y + (forward.y + right.y * a + up.y * b) * depth - this.y0;
        const k = (j * n + i) * 7, first = !s[k];
        s[k]++;
        if (first || y < s[k + 2]) { s[k + 1] = x - this.x; s[k + 2] = y; s[k + 3] = z - this.z; }
        if (first || y > s[k + 5]) { s[k + 4] = x - this.x; s[k + 5] = y; s[k + 6] = z - this.z; }
      }
    }
  }

  /** sandAt(x, z): softness of the ground, 0..1. Returns { i0, j0, n, cells }: 0 unknown, otherwise encode(risk). */
  finish(sandAt) {
    const { stats: s, n, i0, j0 } = this;
    let cells = new Uint8Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        if (!s[(j * n + i) * 7]) continue;
        // Plane of the ground: least squares through the lowest points around, five metres across. Whatever stands above it
        // (cells full of rock) is left out, and the plane fitted again.
        let near = [];
        for (let dj = -2; dj <= 2; dj++) {
          for (let di = -2; di <= 2; di++) {
            const a = i + di, b = j + dj, k = (b * n + a) * 7;
            if (a >= 0 && b >= 0 && a < n && b < n && s[k]) near.push([s[k + 1], s[k + 2], s[k + 3]]);
          }
        }
        let g = plane(near);
        for (let turn = 0; turn < 4 && near.length > 6; turn++) {
          const above = near.map((p) => p[1] - g.y(p[0], p[2])), limit = Math.max(0.06, 0.6 * Math.max(...above));
          const kept = near.filter((p, q) => above[q] < limit);
          if (limit <= 0.06 || kept.length < 6) break;
          near = kept;
          g = plane(near);
        }
        const own = (j * n + i) * 7;
        const slope = Math.hypot(g.gx, g.gz), bump = s[own + 5] - g.y(s[own + 4], s[own + 6]);
        cells[j * n + i] = encode(hazard(slope, bump, sandAt((i0 + i + 0.5) * CELL, (j0 + j + 0.5) * CELL)));
      }
    }
    // Close the pinholes between far pixels, drop lone cells.
    for (let pass = 0; pass < 2; pass++) {
      const next = cells.slice();
      for (let j = 1; j < n - 1; j++) {
        for (let i = 1; i < n - 1; i++) {
          let known = 0, sum = 0;
          for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
            const v = (di || dj) ? cells[(j + dj) * n + i + di] : 0;
            if (v) { known++; sum += v; }
          }
          const k = j * n + i;
          if (!cells[k] && known >= 5) next[k] = Math.round(sum / known);
          else if (cells[k] && known <= 1) next[k] = 0;
        }
      }
      cells = next;
    }
    this.stats = null;
    return { i0, j0, n, cells };
  }
}
