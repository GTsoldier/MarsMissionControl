// Terrain mesh: one small grid patch instanced over a quadtree (CDLOD, Strugar 2010). Patches double in size with
// distance from the camera; heights come from the GPU textures, so vertices sit at fixed world positions and the
// relief never swims. Before a patch hands over to the coarser level its odd vertices slide onto the even ones:
// no cracks, no popping. Distance is 3D, so the finest levels disappear by themselves when the camera climbs.
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, vec2, vec3, uniform, positionGeometry, fract, smoothstep, distance, step as stepNode,
} from 'three/tsl';
import { createTerrainMaterial } from './terrainMaterial.js';

const GRID = 16; // quads per patch side
const LEVELS = 17;
const FINEST_STEP = 0.125; // metres between vertices next to the camera
const MAX_PATCHES = 8192;
const ROOT = GRID * FINEST_STEP * 2 ** (LEVELS - 1); // side of the root patch: 131 km

function patchGeometry() {
  const verts = [], index = [];
  for (let j = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++) verts.push(i, 0, j);
  const row = GRID + 1;
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const a = j * row + i;
      index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(verts.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geo.setIndex(index);
  return geo;
}

/**
 * quality: patch ring radius in vertex steps. Higher = denser mesh (about 1900 / quality pixels per step at 1080p).
 * Call mesh.userData.update(camera) before each render.
 */
export function createTerrain(field, ground, tex, { quality = 170, paint = null } = {}) {
  const geo = patchGeometry();
  const patches = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PATCHES * 4), 4);
  patches.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('tile', patches);
  geo.instanceCount = 0;

  const eye = uniform(new THREE.Vector3());
  const material = createTerrainMaterial(field, ground, tex, { paint });
  material.positionNode = Fn(() => {
    const tile = attribute('tile', 'vec4');
    const step = tile.z.div(GRID).toVar();
    const grid = positionGeometry.xz;
    const p = tile.xy.add(grid.mul(step)).toVar();
    // Morph from the real distance of the vertex: neighbours agree on shared vertices.
    const d = distance(eye, vec3(p.x, ground.height(p, 0, 0), p.y));
    const morph = smoothstep(0.7, 0.97, d.div(tile.w));
    p.subAssign(vec2(fract(grid.mul(0.5)).mul(2)).mul(step).mul(morph));
    const detail = smoothstep(75, 40, d);
    return vec3(p.x, ground.height(p, stepNode(step, 0.9), detail), p.y);
  })();

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'terrain';
  mesh.frustumCulled = false; // culled per patch below
  mesh.receiveShadow = true; // relief shadows come from sunShadow.js, so the terrain does not cast in the shadow map

  const range = Array.from({ length: LEVELS }, (_, l) => quality * FINEST_STEP * 2 ** l);
  const bounds = Array.from({ length: LEVELS }, () => new Map());
  const frustum = new THREE.Frustum(), viewProj = new THREE.Matrix4();
  const box = new THREE.Box3(), eyePos = new THREE.Vector3();
  let count = 0;

  // Height range of a patch, cached. Sampled on a 9x9 grid with a margin for what falls in between.
  function heightRange(level, ix, iz, x, z, size) {
    const key = (ix + 65536) * 131072 + iz + 65536;
    let r = bounds[level].get(key);
    if (!r) {
      let lo = Infinity, hi = -Infinity;
      for (let j = 0; j <= 8; j++) {
        for (let i = 0; i <= 8; i++) {
          const h = field.coarseAt(x + (i / 8) * size, z + (j / 8) * size);
          if (h < lo) lo = h;
          if (h > hi) hi = h;
        }
      }
      const margin = 0.25 + Math.min(size * 0.04, 60);
      r = [lo - margin, hi + margin];
      if (bounds[level].size > 20000) bounds[level].clear();
      bounds[level].set(key, r);
    }
    return r;
  }

  function visit(level, ix, iz) {
    const size = GRID * FINEST_STEP * 2 ** level;
    const x = ix * size, z = iz * size;
    const [lo, hi] = heightRange(level, ix, iz, x, z, size);
    box.min.set(x, lo, z);
    box.max.set(x + size, hi, z + size);
    if (!frustum.intersectsBox(box)) return;
    if (level > 0 && box.distanceToPoint(eyePos) < range[level - 1]) {
      visit(level - 1, ix * 2, iz * 2);
      visit(level - 1, ix * 2 + 1, iz * 2);
      visit(level - 1, ix * 2, iz * 2 + 1);
      visit(level - 1, ix * 2 + 1, iz * 2 + 1);
      return;
    }
    if (count >= MAX_PATCHES) return;
    const o = count++ * 4, a = patches.array;
    a[o] = x; a[o + 1] = z; a[o + 2] = size; a[o + 3] = range[level];
  }

  mesh.userData.update = (camera) => {
    camera.updateMatrixWorld();
    eyePos.setFromMatrixPosition(camera.matrixWorld);
    eye.value.copy(eyePos);
    viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProj, camera.coordinateSystem, camera.reversedDepth);
    count = 0;
    for (let j = -1; j <= 0; j++) for (let i = -1; i <= 0; i++) visit(LEVELS - 1, i, j);
    geo.instanceCount = count;
    patches.clearUpdateRanges();
    patches.addUpdateRange(0, count * 4);
    patches.needsUpdate = true;
  };
  mesh.userData.patchCount = () => count;
  mesh.userData.extent = ROOT;
  return mesh;
}
