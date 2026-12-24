// How much of the world around each point of the rover can be seen past the rover itself, measured once on the model
// (src/debug/bakeShelter.js) and kept in a small block of 5 cm cells. Hollows and the underside get less light from the sky,
// metal reflects the sky only where the sky is in sight, and dust stays where the wind does not reach.
import * as THREE from 'three/webgpu';
import { clamp, dot, float, texture3D, vec3 } from 'three/tsl';

export const CELLS = [60, 50, 68], CELL = 0.05, CORNER = [-1.5, -0.1, -1.7]; // rover axes, metres
const OFF = 0.03; // looked up a little off the surface: the cell on it is half full of rover

/** Null if the file is missing. Four numbers a cell: average sight, and the direction where there is more. */
export async function loadShelter(url = `${import.meta.env.BASE_URL}data/rover.shelter`) {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(response.status);
    const data = new Uint8Array(await new Response(response.body.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
    if (data.length !== CELLS[0] * CELLS[1] * CELLS[2] * 4) throw new Error('wrong size');
    const t = new THREE.Data3DTexture(data, ...CELLS);
    t.format = THREE.RGBAFormat;
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  } catch (err) {
    console.warn('no rover shelter', err);
    return null;
  }
}

/** p, n: point and normal in rover axes. Returns { facing, toward(direction) }: 0 closed in, 1 open. */
export function shelterAt(block, p, n) {
  if (!block) return { facing: float(1), toward: () => float(1) };
  const size = vec3(...CELLS).mul(CELL), s = texture3D(block, p.add(n.mul(OFF)).sub(vec3(...CORNER)).div(size)).toVar();
  const lean = s.rgb.sub(0.5).mul(3);
  return {
    facing: clamp(s.a.add(dot(lean, n).mul(2 / 3)), 0, 1),
    toward: (d) => clamp(s.a.add(dot(lean, d)), 0, 1),
  };
}
