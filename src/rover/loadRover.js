import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { color, mix, normalWorld, smoothstep, positionWorld, mx_noise_float, texture, uv } from 'three/tsl';
import { createRover } from './rover.js';

// Real Perseverance length is about 3 m; the NASA model's units and axes are normalised to that.
const ROVER_LENGTH = 3.0;

/**
 * Convert any glTF material to a node material that keeps its maps and adds Martian dust
 * on upward faces, so the clean NASA model sits in the scene instead of floating on it.
 */
function dustify(src) {
  const mat = new THREE.MeshStandardNodeMaterial({
    roughness: src.roughness ?? 0.6,
    metalness: src.metalness ?? 0,
    map: src.map ?? null,
    normalMap: src.normalMap ?? null,
    roughnessMap: src.roughnessMap ?? null,
    metalnessMap: src.metalnessMap ?? null,
    aoMap: src.aoMap ?? null,
    emissiveMap: src.emissiveMap ?? null,
    transparent: src.transparent,
    opacity: src.opacity,
    side: src.side,
  });
  if (src.color) mat.color.copy(src.color);
  if (src.emissive) mat.emissive.copy(src.emissive);
  const base = src.map ? texture(src.map, uv()).rgb.mul(mat.color) : color(mat.color);
  const top = smoothstep(0.3, 0.95, normalWorld.y);
  const speckle = mx_noise_float(positionWorld.mul(20.0)).mul(0.5).add(0.5);
  mat.colorNode = mix(base, color(0xb27350), top.mul(0.35).add(speckle.mul(0.06)));
  mat.name = src.name;
  return mat;
}

/**
 * Load the NASA Perseverance model from /models/Perseverance.glb (NASA/JPL-Caltech, nasa3d.arc.nasa.gov).
 * Falls back to the procedural rover if the file is missing.
 * Options: rotationY to fix the model's forward axis (game forward is +Z), dust to toggle dust.
 */
export async function loadRover({ url = '/models/Perseverance.glb', rotationY = 0, dust = true } = {}) {
  let gltf;
  try {
    gltf = await new GLTFLoader().loadAsync(url);
  } catch (err) {
    console.info('NASA rover model not found, using procedural rover', err?.message ?? err);
    const fallback = createRover();
    fallback.userData.source = 'procedural';
    return fallback;
  }

  const model = gltf.scene;
  model.rotation.y = rotationY;
  model.updateMatrixWorld(true);

  // Normalise scale: longest horizontal side -> 3 m. Put the wheels on y = 0 and center it.
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const s = ROVER_LENGTH / Math.max(size.x, size.z);
  model.scale.multiplyScalar(s);
  model.updateMatrixWorld(true);
  box.setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  model.position.sub(new THREE.Vector3(center.x, box.min.y, center.z));

  const cache = new Map();
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    if (dust) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const converted = mats.map((m) => {
        if (!cache.has(m)) cache.set(m, dustify(m));
        return cache.get(m);
      });
      o.material = Array.isArray(o.material) ? converted : converted[0];
    }
  });

  const rover = new THREE.Group();
  rover.name = 'rover';
  rover.add(model);
  rover.userData.source = 'nasa';
  rover.userData.meshCount = cache.size;
  return rover;
}
