import * as THREE from 'three/webgpu';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  color, vec3, mix, positionWorld, positionLocal, normalWorld, smoothstep, mx_fractal_noise_float, mx_noise_float,
} from 'three/tsl';
import { proceduralBump } from './bump.js';

function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Fractured basalt: a convex polytope (intersection of random half-spaces) evaluated radially on a dense
// icosphere, so faces are flat and edges sharp, then lightly chipped with noise. A flat cut at the base
// sits in the ground. Dense geometry keeps smooth-normal blending confined to a thin, worn-looking edge.
function rockGeometry(rand, detail = 3) {
  const base = new THREE.IcosahedronGeometry(1, detail);
  base.deleteAttribute('normal');
  base.deleteAttribute('uv');
  const geo = mergeVertices(base);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  const planes = [];
  const nPlanes = 10 + Math.floor(rand() * 7);
  for (let i = 0; i < nPlanes; i++) {
    const n = new THREE.Vector3(rand() * 2 - 1, rand() * 1.6 - 0.5, rand() * 2 - 1).normalize();
    planes.push([n, 0.62 + rand() * 0.38]);
  }
  planes.push([new THREE.Vector3(0, -1, 0), 0.3 + rand() * 0.15]); // buried base
  const sx = 0.75 + rand() * 0.55, sy = 0.5 + rand() * 0.45, sz = 0.75 + rand() * 0.55;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    let r = 1.25;
    for (const [n, d] of planes) {
      const c = v.dot(n);
      if (c > 1e-4) r = Math.min(r, d / c);
    }
    // Small chips and strata so faces are not perfectly planar.
    r *= 1 + Math.sin(v.x * 9.3 + v.y * 4.1) * 0.018 + Math.sin(v.z * 15.7 - v.x * 7.9 + v.y * 3.0) * 0.012;
    pos.setXYZ(i, v.x * r * sx, v.y * r * sy, v.z * r * sz);
  }
  geo.computeVertexNormals();
  return geo;
}

function rockMaterial() {
  const mat = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.82, metalness: 0, specularIntensity: 0.3 });
  // Local position: the pattern sticks to each instance and scales with it (pitting, layering).
  const q = positionLocal;
  const n = mx_fractal_noise_float(positionWorld.mul(3.0), 3, 2.0, 0.5).mul(0.5).add(0.5);
  const grain = mx_noise_float(q.mul(18.0)).mul(0.5).add(0.5);
  // Dark vesicular basalt to grey-brown, with lighter weathered patches.
  let basalt = mix(color(0x2f2622), color(0x5f4f45), n);
  basalt = mix(basalt, color(0x7a6656), smoothstep(0.62, 0.9, grain).mul(0.35));
  // Dust settles on upward faces and in a thin rim at the ground line.
  const dusty = smoothstep(0.3, 0.9, normalWorld.y).mul(0.6);
  mat.colorNode = mix(basalt, color(0xa96a44), dusty);
  // Bump in world metres (proceduralBump expects world units): ~1 cm pitting plus fine horizontal strata.
  const w = positionWorld;
  const h = mx_fractal_noise_float(w.mul(7.0), 3, 2.1, 0.5).mul(0.008)
    .add(mx_noise_float(w.mul(vec3(3.0, 60.0, 3.0))).mul(0.0015));
  mat.normalNode = proceduralBump(h);
  return mat;
}

/**
 * Scatter rocks with a power-law size distribution (many pebbles, few boulders),
 * denser near the camera area, half buried in the ground.
 */
export function createRocks(field, { count = 4200, radius = 220, seed = 7, exclude = [], center = [0, 0] } = {}) {
  const rand = mulberry32(seed);
  const group = new THREE.Group();
  group.name = 'rocks';
  const variants = 6;
  const mat = rockMaterial();
  const perVariant = Math.ceil(count / variants);
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const e = new THREE.Euler();

  // Size-based LOD: every variant has one shape (own seed) at three tessellations. Pebbles are the vast majority
  // and only a few pixels big, so they get a coarse mesh and no shadow casting (GTAO still grounds them).
  const LODS = [
    { maxSize: 0.1, detail: 1, castShadow: false },
    { maxSize: 0.35, detail: 3, castShadow: true },
    { maxSize: Infinity, detail: null, castShadow: true }, // detail set per variant below
  ];
  for (let k = 0; k < variants; k++) {
    const shapeSeed = Math.floor(rand() * 2 ** 31);
    const buckets = LODS.map(() => []);
    let placed = 0;
    for (let i = 0; i < perVariant * 3 && placed < perVariant; i++) {
      const r = radius * Math.pow(rand(), 1.7);
      const a = rand() * Math.PI * 2;
      const x = center[0] + Math.cos(a) * r, z = center[1] + Math.sin(a) * r;
      if (exclude.some(([ex, ez, er]) => Math.hypot(x - ex, z - ez) < er)) continue;
      // Pareto-like sizes: 4 cm pebbles to 1.6 m boulders.
      const size = Math.min(1.6, 0.04 / Math.pow(1 - rand() * 0.985, 0.75));
      const y = field.heightAt(x, z) - size * (0.15 + rand() * 0.25);
      e.set((rand() - 0.5) * 0.5, rand() * Math.PI * 2, (rand() - 0.5) * 0.5);
      q.setFromEuler(e);
      s.setScalar(size);
      p.set(x, y, z);
      buckets[LODS.findIndex((l) => size < l.maxSize)].push(new THREE.Matrix4().compose(p, q, s));
      placed++;
    }
    LODS.forEach((lod, li) => {
      const list = buckets[li];
      if (!list.length) return;
      const detail = lod.detail ?? (k < 2 ? 5 : 4);
      const mesh = new THREE.InstancedMesh(rockGeometry(mulberry32(shapeSeed), detail), mat, list.length);
      list.forEach((mtx, j) => mesh.setMatrixAt(j, mtx));
      mesh.castShadow = lod.castShadow;
      mesh.receiveShadow = true;
      mesh.instanceMatrix.needsUpdate = true;
      group.add(mesh);
    });
  }
  return group;
}

/** A few hero rocks placed by hand near the rover for composition. */
export function createHeroRocks(field, placements) {
  const rand = mulberry32(99);
  const mat = rockMaterial();
  const group = new THREE.Group();
  for (const [x, z, size, rotY] of placements) {
    const mesh = new THREE.Mesh(rockGeometry(rand, 5), mat);
    mesh.scale.setScalar(size);
    mesh.position.set(x, field.heightAt(x, z) - size * 0.2, z);
    mesh.rotation.y = rotY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
