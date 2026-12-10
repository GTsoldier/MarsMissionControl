import * as THREE from 'three/webgpu';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { color, mix, positionWorld, normalWorld, smoothstep, mx_fractal_noise_float } from 'three/tsl';

function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Angular basalt-like rock: an icosphere pushed by layered noise and flattened at the base.
function rockGeometry(rand, detail = 3) {
  // Icosahedron geometry is non-indexed: weld vertices first so normals come out smooth.
  const base = new THREE.IcosahedronGeometry(1, detail);
  base.deleteAttribute('normal');
  base.deleteAttribute('uv');
  const geo = mergeVertices(base);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  const sx = 0.7 + rand() * 0.6, sy = 0.45 + rand() * 0.4, sz = 0.7 + rand() * 0.6;
  const facets = Array.from({ length: 9 }, () => new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize());
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    let r = 1;
    for (const f of facets) r -= Math.max(0, v.dot(f) - 0.45) * 1.05;
    r += Math.sin(v.x * 7.1 + v.y * 3.3) * 0.05 + Math.sin(v.z * 11.7 - v.x * 5.1) * 0.03 + Math.sin(v.y * 23.0 + v.z * 17.0) * 0.012;
    v.multiplyScalar(r * 1.3);
    v.set(v.x * sx, Math.max(v.y * sy, -0.12), v.z * sz);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

function rockMaterial() {
  const mat = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.85, metalness: 0, specularIntensity: 0.35 });
  const n = mx_fractal_noise_float(positionWorld.mul(4.0), 3, 2.0, 0.5).mul(0.5).add(0.5);
  const basalt = mix(color(0x3d302a), color(0x6e5a4e), n);
  // Dust settles on upward faces.
  const dusty = smoothstep(0.35, 0.95, normalWorld.y).mul(0.55);
  mat.colorNode = mix(basalt, color(0xa96a44), dusty);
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
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const e = new THREE.Euler();

  for (let k = 0; k < variants; k++) {
    const mesh = new THREE.InstancedMesh(rockGeometry(rand, k < 2 ? 5 : 4), mat, perVariant);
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
      m.compose(p, q, s);
      mesh.setMatrixAt(placed++, m);
    }
    mesh.count = placed;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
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
