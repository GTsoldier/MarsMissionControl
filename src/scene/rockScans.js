// Shapes and surfaces of the scanned rocks, prepared by tools/prepare-rocks.py: for every direction from the centre of
// a rock, distance, colour and normal, on octahedral maps.
import * as THREE from 'three/webgpu';
import { loadAtlas } from './atlas.js';
import { Fn, vec2, vec3, float, abs, select, step } from 'three/tsl';

const SHAPE = 128, RADIUS_MAX = 2, COLUMNS = 3, ROWS = 2;

/** { count, colour, normal: array textures, radius(variant, direction) } */
export async function loadRockScans(base = '/data/rocks') {
  const [colour, normal, raw] = await Promise.all([
    loadAtlas(`${base}/colour.jpg`, COLUMNS, ROWS, { colorSpace: THREE.SRGBColorSpace }), loadAtlas(`${base}/normal.jpg`, COLUMNS, ROWS),
    fetch(`${base}/shape.bin`).then((r) => r.arrayBuffer()),
  ]);
  const shape = new Uint16Array(raw);
  const at = (o, i, j) => shape[o + Math.min(SHAPE - 1, Math.max(0, j)) * SHAPE + Math.min(SHAPE - 1, Math.max(0, i))];
  function radius(variant, d) {
    const s = Math.abs(d.x) + Math.abs(d.y) + Math.abs(d.z);
    let u = d.x / s, v = d.z / s;
    if (d.y < 0) [u, v] = [(1 - Math.abs(v)) * (u >= 0 ? 1 : -1), (1 - Math.abs(u)) * (v >= 0 ? 1 : -1)];
    const x = (u * 0.5 + 0.5) * SHAPE - 0.5, y = (v * 0.5 + 0.5) * SHAPE - 0.5;
    const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, o = variant * SHAPE * SHAPE;
    return ((at(o, i, j) * (1 - a) + at(o, i + 1, j) * a) * (1 - b) + (at(o, i, j + 1) * (1 - a) + at(o, i + 1, j + 1) * a) * b) / 65535 * RADIUS_MAX;
  }
  return { count: COLUMNS * ROWS, colour, normal, radius };
}

/** Map coordinates of a direction; the same formula as `octa` in the tool and `radius` above. */
export const octahedral = Fn(([direction]) => {
  const d = direction.div(abs(direction).dot(vec3(1))).toVar();
  const side = step(vec2(0), d.xz).mul(2).sub(1);
  return select(d.y.lessThan(0), float(1).sub(abs(d.zx)).mul(side), d.xz).mul(0.5).add(0.5);
});
