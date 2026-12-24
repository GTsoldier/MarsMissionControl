// Rocks over the whole play area. Every 'cell' of a square grid grows the same rocks each time it is visited
// (seeded by its coordinates), so the field is endless in memory terms and stable: more rocks on slopes, rims and
// knobs, few on sand. Four size tiers with their own cell size and view distance; LOD by projected size.
import * as THREE from 'three/webgpu';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  Fn, attribute, color, vec3, mix, positionWorld, positionGeometry, normalGeometry, normalLocal, normalize, smoothstep, varying,
  texture, transformNormalToView, mx_fractal_noise_float,
} from 'three/tsl';
import { proceduralBump } from './bump.js';
import { octahedral } from './rockScans.js';
import { mulberry32 } from './detail.js';
import { smoothstep as step01 } from './layers.js';
import { valueNoise } from './heightfield.js';

/** v => v turned by the quaternion q. */
const rotation = (q) => (v) => v.add(q.xyz.cross(q.xyz.cross(v).add(v.mul(q.w))).mul(2));

/** A scanned rock: the same sphere, each vertex moved to where the scan has the surface. */
function scannedGeometry(scans, variant, detail) {
  const base = new THREE.IcosahedronGeometry(1, detail);
  base.deleteAttribute('normal');
  base.deleteAttribute('uv');
  const geo = mergeVertices(base), pos = geo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    v.multiplyScalar(scans.radius(variant, v));
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  geo.setAttribute('layer', new THREE.BufferAttribute(new Float32Array(pos.count).fill(variant), 1));
  return geo;
}

function rockMaterial(scans) {
  const mat = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.85, metalness: 0, specularIntensity: 0.3 });
  mat.shadowSide = THREE.DoubleSide; // with the back faces alone the ground touching the rock stayed in the sun: a pale line along its foot
  // Instance transform: position + uniform scale, and a rotation quaternion.
  mat.positionNode = Fn(() => {
    const place = attribute('place', 'vec4'), q = attribute('spin', 'vec4');
    const rotate = rotation(q);
    normalLocal.assign(rotate(normalGeometry));
    return rotate(positionGeometry.mul(place.w)).add(place.xyz);
  })();

  const local = varying(positionGeometry), tone = varying(attribute('spin', 'vec4').x.mul(43.7).fract());
  const w = positionWorld;
  const n = mx_fractal_noise_float(w.mul(3.0), 3, 2.0, 0.5).mul(0.5).add(0.5);
  // Scan: light, dark and hue around mid grey, laid over the shade of this rock (dark basalt to grey-brown); normals in
  // the rock's own axes.
  const at = octahedral(normalize(local)), layer = varying(attribute('layer', 'float')).add(0.5).toInt();
  const facing = rotation(varying(attribute('spin', 'vec4')))(texture(scans.normal, at).depth(layer).rgb.mul(2).sub(1)).normalize().toVar();
  const shade = mix(color(0x3d302a), color(0x6e5a4e), n.mul(0.35).add(tone.mul(0.75)));
  const bare = shade.mul(texture(scans.colour, at).depth(layer).rgb.div(0.214).mul(0.85).add(0.15));
  // Dust settles on upward faces and climbs from the ground line.
  const dust = smoothstep(0.5, 0.97, facing.y).mul(0.5).max(smoothstep(0.1, -0.2, local.y).mul(0.6));
  mat.colorNode = mix(bare, color(0xa07152), dust.mul(n.mul(0.7).add(0.5)));
  const pits = mx_fractal_noise_float(w.mul(9.0), 3, 2.3, 0.5).mul(0.004); // finer than the scan, on boulders
  mat.normalNode = proceduralBump(pits, transformNormalToView(facing));
  return mat;
}

// Smallest projected radius (pixels at 1080p) for each mesh detail; below the last one the rock is not drawn.
const LODS = [
  { detail: 16, px: 130, cast: true, max: 64 },
  { detail: 6, px: 45, cast: true, max: 256 },
  { detail: 3, px: 14, cast: true, max: 1024 },
  { detail: 1, px: 4, cast: true, max: 4096 },
  { detail: 0, px: 0.7, cast: false, max: 6144 },
];
// cell and range in metres; perCell: average count on bare plain; sizes: radius range; tail: larger = fewer big ones.
const TIERS = [
  { cell: 64, range: 1100, perCell: 5, sizes: [0.42, 1.9], tail: 2.6 },
  { cell: 16, range: 170, perCell: 24, sizes: [0.13, 0.42], tail: 1.9 },
  { cell: 4, range: 42, perCell: 20, sizes: [0.035, 0.13], tail: 1.7 },
  { cell: 2, range: 15, perCell: 34, sizes: [0.011, 0.035], tail: 1.6 }, // only for the eye
];

/**
 * scans: from loadRockScans(). exclude: [x, z, radius] areas kept clear of anything bigger than a pebble.
 * roverShadow: from createRoverShadow().
 * placed: hand-placed rocks [x, z, size, yaw].
 * Call group.userData.update(camera, viewportHeight) before each render: true if the rocks drawn have changed.
 */
export function createRocks(field, scans, { exclude = [], placed = [], seed = 7, roverShadow = null } = {}) {
  const group = new THREE.Group();
  group.name = 'rocks';
  const mat = rockMaterial(scans);
  if (roverShadow) mat.receivedShadowNode = roverShadow.around(0.006);
  const half = field.size / 2 - 2;

  const batches = []; // [variant][lod]
  for (let v = 0; v < scans.count; v++) {
    batches.push(LODS.map((lod) => {
      const src = scannedGeometry(scans, v, lod.detail);
      const geo = new THREE.InstancedBufferGeometry();
      geo.setIndex(src.index);
      geo.setAttribute('position', src.attributes.position);
      geo.setAttribute('normal', src.attributes.normal);
      geo.setAttribute('layer', src.attributes.layer);
      const place = new THREE.InstancedBufferAttribute(new Float32Array(lod.max * 4), 4).setUsage(THREE.DynamicDrawUsage);
      const spin = new THREE.InstancedBufferAttribute(new Float32Array(lod.max * 4), 4).setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('place', place);
      geo.setAttribute('spin', spin);
      geo.instanceCount = 0;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.castShadow = lod.cast;
      mesh.receiveShadow = true;
      group.add(mesh);
      return { mesh, geo, place, spin, max: lod.max, count: 0 };
    }));
  }

  const e = new THREE.Euler(), q = new THREE.Quaternion();
  function rock(x, z, size, rand, yaw = rand() * Math.PI * 2, tilt = 0.5, sink = 0.08 + rand() * 0.27) {
    e.set((rand() - 0.5) * tilt, yaw, (rand() - 0.5) * tilt);
    q.setFromEuler(e);
    const y = field.heightAt(x, z) - size * sink;
    // top: how far it stands above the ground.
    return { x, y, z, size, top: size * (0.62 - sink), variant: Math.floor(rand() * scans.count), q: [q.x, q.y, q.z, q.w] };
  }

  function density(x, z) {
    const rocky = field.surface.rocky.bilinear(x, z), sand = field.surface.sand.bilinear(x, z);
    const clump = valueNoise(x / 19 + 50, z / 19 + 50) * 0.65 + valueNoise(x / 5 + 90, z / 5 + 90) * 0.35;
    return (0.12 + 1.5 * clump ** 2.2 + 2.6 * rocky) * (1 - 0.93 * sand);
  }

  const cells = TIERS.map(() => new Map());
  function cellRocks(t, ix, iz) {
    const key = (ix + 32768) * 65536 + iz + 32768;
    let list = cells[t].get(key);
    if (list) return list;
    const { cell, perCell, sizes: [lo, hi], tail } = TIERS[t];
    const rand = mulberry32(Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663) ^ Math.imul(t + seed, 83492791));
    for (let i = 0; i < 4; i++) rand();
    list = [];
    const tries = Math.round(perCell * 4); // candidates thinned by the local density (up to 4x the average)
    for (let i = 0; i < tries; i++) {
      const x = (ix + rand()) * cell, z = (iz + rand()) * cell, keep = rand() * 4, u = rand();
      if (Math.abs(x) > half || Math.abs(z) > half || density(x, z) < keep) continue;
      // Truncated power law.
      const a = lo ** -tail, b = hi ** -tail;
      const size = (a - u * (a - b)) ** (-1 / tail);
      if (exclude.some(([ex, ez, r]) => Math.hypot(x - ex, z - ez) < r + size)) continue;
      list.push(rock(x, z, size, rand));
    }
    if (cells[t].size > 6000) cells[t].clear();
    cells[t].set(key, list);
    return list;
  }

  const placedRand = mulberry32(99);
  const fixed = placed.map(([x, z, size, yaw]) => rock(x, z, size, placedRand, yaw, 0.2, 0.08));

  const frustum = new THREE.Frustum(), m = new THREE.Matrix4(), last = new THREE.Matrix4(), sphere = new THREE.Sphere();
  const eye = new THREE.Vector3();
  let lastHeight = 0;

  function emit(r, pxPerRadian, fadeStart, range) {
    const d = Math.hypot(r.x - eye.x, r.y - eye.y, r.z - eye.z);
    if (d > range) return;
    // Shrink into the ground at the edge of the view distance instead of popping.
    const size = r.size * (d > fadeStart ? 1 - step01(fadeStart, range, d) : 1);
    const px = (size / Math.max(d, 0.1)) * pxPerRadian;
    let l = 0;
    while (l < LODS.length && px < LODS[l].px) l++;
    let b;
    // Full batch: fall back to the next coarser one.
    while (l < LODS.length && (b = batches[r.variant][l]).count >= b.max) l++;
    if (l >= LODS.length) return;
    const o = b.count++ * 4;
    b.place.array[o] = r.x; b.place.array[o + 1] = r.y; b.place.array[o + 2] = r.z; b.place.array[o + 3] = size;
    b.spin.array.set(r.q, o);
  }

  group.userData.update = (camera, viewportHeight) => {
    camera.updateMatrixWorld();
    m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (viewportHeight === lastHeight && m.equals(last)) return false;
    last.copy(m); lastHeight = viewportHeight;
    frustum.setFromProjectionMatrix(m, camera.coordinateSystem, camera.reversedDepth);
    eye.setFromMatrixPosition(camera.matrixWorld);
    const pxPerRadian = (viewportHeight * camera.projectionMatrix.elements[5]) / 2;
    for (const v of batches) for (const b of v) b.count = 0;
    for (const r of fixed) emit(r, pxPerRadian, 900, 1000);

    TIERS.forEach(({ cell, range }, t) => {
      const c0 = Math.floor((eye.x - range) / cell), c1 = Math.floor((eye.x + range) / cell);
      const d0 = Math.floor((eye.z - range) / cell), d1 = Math.floor((eye.z + range) / cell);
      const limit = Math.ceil(half / cell);
      for (let iz = Math.max(d0, -limit); iz <= Math.min(d1, limit); iz++) {
        for (let ix = Math.max(c0, -limit); ix <= Math.min(c1, limit); ix++) {
          const x = (ix + 0.5) * cell, z = (iz + 0.5) * cell;
          if (Math.hypot(x - eye.x, z - eye.z) > range + cell * 0.71) continue;
          // Margin beyond the cell: rocks just out of view still cast long shadows into it.
          sphere.center.set(x, field.coarseAt(x, z), z);
          sphere.radius = cell * 0.9 + 6;
          if (!frustum.intersectsSphere(sphere)) continue;
          for (const r of cellRocks(t, ix, iz)) emit(r, pxPerRadian, range * 0.75, range);
        }
      }
    });

    for (const v of batches) {
      for (const b of v) {
        b.geo.instanceCount = b.count;
        b.mesh.visible = b.count > 0;
        for (const a of [b.place, b.spin]) {
          a.clearUpdateRanges();
          a.addUpdateRange(0, b.count * 4);
          if (b.count) a.needsUpdate = true;
        }
      }
    }
    return true;
  };
  group.userData.count = () => batches.flat().reduce((n, b) => n + b.count, 0);
  /** The finest shape drawn: x, y, z of every vertex, for a rock of size 1, before its rotation. */
  group.userData.shape = (r) => batches[r.variant][0].geo.attributes.position.array;
  /** Points of a rock's shape for a convex collider: metres, before its rotation and position. */
  group.userData.hull = (r) => {
    const src = batches[r.variant][2].geo.attributes.position.array;
    const out = new Float32Array(src.length);
    for (let i = 0; i < src.length; i++) out[i] = src[i] * r.size;
    return out;
  };
  /** The drawn shape of a rock for the wheels: metres, before its rotation and position. */
  group.userData.mesh = (r) => {
    const { index, attributes: { position } } = batches[r.variant][r.size > 0.6 ? 0 : 1].geo;
    return { vertices: Float32Array.from(position.array, (v) => v * r.size), triangles: Uint32Array.from(index.array) };
  };
  const ray = new THREE.Ray(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), touch = new THREE.Vector3();
  /** First point of a rock along a ray (unit direction): { distance, normal }, or null. For the arm. */
  group.userData.cast = (r, from, direction) => {
    const { index, attributes: { position } } = batches[r.variant][0].geo, turned = q.set(...r.q).invert();
    ray.origin.copy(from).sub(r).divideScalar(r.size).applyQuaternion(turned);
    ray.direction.copy(direction).applyQuaternion(turned);
    let best = null;
    for (let i = 0; i < index.count; i += 3) {
      a.fromBufferAttribute(position, index.getX(i)); b.fromBufferAttribute(position, index.getX(i + 1)); c.fromBufferAttribute(position, index.getX(i + 2));
      if (!ray.intersectTriangle(a, b, c, false, touch)) continue;
      const distance = touch.distanceTo(ray.origin);
      if (best && best.distance <= distance) continue;
      best = { distance, normal: b.clone().sub(a).cross(c.clone().sub(a)).normalize() };
    }
    if (!best) return null;
    const { x, y, z } = best.normal.applyQuaternion(turned.invert());
    return { distance: best.distance * r.size, normal: { x, y, z } };
  };
  /** Rocks bigger than minSize within r metres of (x, z): for physics and hazard maps. */
  group.userData.near = (x, z, r, minSize = 0.13) => {
    const out = fixed.filter((k) => k.size >= minSize && Math.hypot(k.x - x, k.z - z) < r);
    TIERS.forEach(({ cell, sizes }, t) => {
      if (sizes[1] < minSize) return;
      for (let iz = Math.floor((z - r) / cell); iz <= Math.floor((z + r) / cell); iz++) {
        for (let ix = Math.floor((x - r) / cell); ix <= Math.floor((x + r) / cell); ix++) {
          for (const k of cellRocks(t, ix, iz)) if (k.size >= minSize && Math.hypot(k.x - x, k.z - z) < r) out.push(k);
        }
      }
    });
    return out;
  };
  return group;
}
