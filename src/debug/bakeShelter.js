// Dev only: measures src/rover/shelter.js's block on the model as it is drawn, wheels straight and arm folded.
//   const b = await import('/src/debug/bakeShelter.js'); await b.bake(__mmc.rover)  ->  shots/rover.shelter, to copy to public/data/
// Run it again if the model or the pose of its mast changes.
import * as THREE from 'three/webgpu';
import { CELLS, CELL, CORNER } from '../rover/shelter.js';

const DIRECTIONS = 256, MAP = 440, SPAN = 4.6, MIDDLE = [0, 1.05, 0];

function triangles(rover) {
  rover.updateMatrixWorld(true);
  const back = rover.matrixWorld.clone().invert(), m = new THREE.Matrix4(), v = new THREE.Vector3(), out = [];
  rover.traverse((o) => {
    if (!o.isMesh || o.material.transparent) return;
    if (o.isSkinnedMesh) m.copy(o.bindMatrix); else m.multiplyMatrices(back, o.matrixWorld); // bound when the rover was at the origin
    const { position } = o.geometry.attributes, { index } = o.geometry, n = index ? index.count : position.count, p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) v.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(m).toArray(p, i * 3);
    out.push(p);
  });
  return out;
}

export async function bake(rover) {
  const parts = triangles(rover), [nx, ny, nz] = CELLS, count = nx * ny * nz, sum = new Float32Array(count * 4), depth = new Float32Array(MAP * MAP);
  const d = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), k = MAP / SPAN;
  for (let j = 0; j < DIRECTIONS; j++) {
    const y = 1 - (2 * (j + 0.5)) / DIRECTIONS, r = Math.sqrt(1 - y * y), t = j * Math.PI * (3 - Math.sqrt(5));
    d.set(Math.cos(t) * r, y, Math.sin(t) * r);
    a.set(Math.abs(d.y) < 0.9 ? 0 : 1, Math.abs(d.y) < 0.9 ? 1 : 0, 0).cross(d).normalize();
    b.crossVectors(d, a);
    depth.fill(-1e9);
    const put = (x, z, h) => { const i = z * MAP + x; if (x >= 0 && z >= 0 && x < MAP && z < MAP && h > depth[i]) depth[i] = h; };
    const U = (p, i) => ((p[i] - MIDDLE[0]) * a.x + (p[i + 1] - MIDDLE[1]) * a.y + (p[i + 2] - MIDDLE[2]) * a.z) * k + MAP / 2;
    const V = (p, i) => ((p[i] - MIDDLE[0]) * b.x + (p[i + 1] - MIDDLE[1]) * b.y + (p[i + 2] - MIDDLE[2]) * b.z) * k + MAP / 2;
    const H = (p, i) => p[i] * d.x + p[i + 1] * d.y + p[i + 2] * d.z;
    for (const p of parts) {
      for (let i = 0; i < p.length; i += 9) {
        const u0 = U(p, i), v0 = V(p, i), h0 = H(p, i), u1 = U(p, i + 3), v1 = V(p, i + 3), h1 = H(p, i + 3), u2 = U(p, i + 6), v2 = V(p, i + 6), h2 = H(p, i + 6);
        put(u0 | 0, v0 | 0, h0); // smaller than a point of the map
        const area = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0);
        if (Math.abs(area) < 1e-6) continue;
        for (let z = Math.ceil(Math.min(v0, v1, v2) - 0.5); z + 0.5 <= Math.max(v0, v1, v2); z++) {
          for (let x = Math.ceil(Math.min(u0, u1, u2) - 0.5); x + 0.5 <= Math.max(u0, u1, u2); x++) {
            const w1 = ((x + 0.5 - u0) * (v2 - v0) - (u2 - u0) * (z + 0.5 - v0)) / area, w2 = ((u1 - u0) * (z + 0.5 - v0) - (x + 0.5 - u0) * (v1 - v0)) / area;
            if (w1 >= 0 && w2 >= 0 && w1 + w2 <= 1) put(x, z, h0 + (h1 - h0) * w1 + (h2 - h0) * w2);
          }
        }
      }
    }
    const p = [0, 0, 0];
    for (let c = 0, z = 0; z < nz; z++) {
      for (let q = 0; q < ny; q++) {
        for (let x = 0; x < nx; x++, c += 4) {
          p[0] = CORNER[0] + (x + 0.5) * CELL; p[1] = CORNER[1] + (q + 0.5) * CELL; p[2] = CORNER[2] + (z + 0.5) * CELL;
          if (depth[(V(p, 0) | 0) * MAP + (U(p, 0) | 0)] > H(p, 0) + 0.012) continue;
          let light = 1;
          if (d.y < 0) { // the ground in that direction: dark under the rover
            const s = Math.max(0, p[1]) / -d.y, gx = Math.abs(p[0] + d.x * s) - 1.0, gz = Math.abs(p[2] + d.z * s) - 1.3;
            light = 0.22 + 0.78 * Math.min(1, Math.max(0, Math.max(gx, gz) / 0.6 + 0.5));
          }
          sum[c] += d.x * light; sum[c + 1] += d.y * light; sum[c + 2] += d.z * light; sum[c + 3] += light;
        }
      }
    }
    if (j % 8 === 0) await new Promise((done) => { setTimeout(done); });
  }
  for (let i = 0; i < sum.length; i++) sum[i] *= (i % 4 === 3 ? 1 : 3) / DIRECTIONS;
  // Cells inside solid parts take the value of what is around them, or their black would bleed out.
  for (let pass = 0; pass < 4; pass++) {
    const before = sum.slice();
    for (let z = 1; z < nz - 1; z++) for (let q = 1; q < ny - 1; q++) for (let x = 1; x < nx - 1; x++) {
      const c = (z * ny * nx + q * nx + x) * 4;
      if (before[c + 3] > 0.04) continue;
      let n = 0; const t = [0, 0, 0, 0];
      for (const o of [4, -4, nx * 4, -nx * 4, nx * ny * 4, -nx * ny * 4]) if (before[c + o + 3] > 0.04) { n++; for (let i = 0; i < 4; i++) t[i] += before[c + o + i]; }
      if (n) for (let i = 0; i < 4; i++) sum[c + i] = t[i] / n;
    }
  }
  const bytes = new Uint8Array(sum.length);
  for (let i = 0; i < sum.length; i++) bytes[i] = Math.round(255 * Math.min(1, Math.max(0, i % 4 === 3 ? sum[i] : sum[i] / 3 + 0.5)));
  const body = await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))).blob();
  await fetch('/__shot?type=shelter&name=rover', { method: 'POST', body });
  return { triangles: parts.reduce((n, p) => n + p.length / 9, 0), KB: Math.round(body.size / 1024) };
}
