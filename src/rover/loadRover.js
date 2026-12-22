import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import {
  color, mix, normalWorld, smoothstep, positionWorld, mx_noise_float, texture, uv, float, clamp,
  materialRoughness, materialMetalness, uniform, vec4, positionGeometry, attribute,
} from 'three/tsl';
import { createRover } from './rover.js';
import { createRig } from './rig.js';
import { mergeParts } from './mergeParts.js';
import { createArm } from './arm.js';

// Real Perseverance length is about 3 m; the NASA model's units and axes are normalised to that.
const ROVER_LENGTH = 3.0;

// World -> rover, so the dust pattern stays on the rover while it drives. Refreshed by updateRover().
const toRover = uniform(new THREE.Matrix4());

/**
 * Convert any glTF material to a node material that keeps its maps and adds Martian dust,
 * so the clean NASA model sits in the scene instead of floating on it.
 * Dust is matte: where it lies, metalness drops and roughness rises. Bare metal is also roughened,
 * since the rover's aluminium is bead-blasted and sand-scoured (mirror-like metal reads as black in a dim sky).
 * Dust settles in uneven patches on what faces up, is thrown up from below by the wheels, and leaves only a thin veil on
 * the sides: an even coat would look like brown plastic.
 * baseDust: the veil (wheels get more, from driving). moving: skinned parts, whose dust turns with them.
 * baked: colour, roughness and metalness come from the vertices (mergeParts.js).
 */
function dustify(src, { baseDust = 0.07, tint = null, moving = false, baked = false } = {}) {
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
  if (src.normalScale) mat.normalScale.copy(src.normalScale);
  if (src.color) mat.color.copy(src.color);
  if (tint) mat.color.set(tint);
  if (src.emissive) mat.emissive.copy(src.emissive);
  const base = baked ? attribute('tint', 'vec3') : src.map ? texture(src.map, uv()).rgb.mul(mat.color) : color(mat.color);
  const p = moving ? positionGeometry : toRover.mul(vec4(positionWorld, 1)).xyz;
  const patches = mx_noise_float(p.mul(3.5)).mul(0.6).add(mx_noise_float(p.mul(15)).mul(0.5)).toVar(); // about -0.7..0.7
  const veil = patches.mul(1.3).add(1).mul(baseDust);
  const settled = smoothstep(0.35, 1.0, normalWorld.y.add(patches.mul(0.5))).mul(0.42);
  const thrown = smoothstep(0.95, 0.35, p.y).mul(patches.mul(0.8).add(0.5)).mul(0.22);
  // On a turning wheel nothing settles: what is there is pressed into the tread.
  const dust = clamp(moving ? veil : veil.add(settled).add(thrown), 0, 0.8).toVar();
  mat.colorNode = mix(base, color(0xb27350), dust);
  if (!src.transparent) {
    const metal = baked ? attribute('finish', 'vec2').y : materialMetalness, rough = (baked ? attribute('finish', 'vec2').x : materialRoughness).mul(patches.mul(0.25).add(1));
    mat.metalnessNode = metal.mul(float(1).sub(dust.mul(1.1))).clamp(0, 1);
    mat.roughnessNode = mix(rough.max(metal.mul(0.5)), float(0.95), dust);
  }
  mat.name = src.name;
  return mat;
}

/**
 * The NASA model ships with the Remote Sensing Mast folded on the deck (cruise configuration).
 * Raise it: rotate the mast pole ('Cylinder') about its deck pivot so the pole axis (pivot -> 'top')
 * points straight up, then yaw the head so Mastcam-Z looks along +Z. Real height with mast is ~2.2 m.
 */
function deployMast(model, headYaw = 0) {
  const pole = model.getObjectByName('Cylinder');
  const top = model.getObjectByName('top');
  if (!pole || !top) return false;
  model.updateMatrixWorld(true);
  const base = pole.getWorldPosition(new THREE.Vector3());
  const axis = top.getWorldPosition(new THREE.Vector3()).sub(base).normalize();
  const lift = new THREE.Quaternion().setFromUnitVectors(axis, new THREE.Vector3(0, 1, 0));
  const parentQ = pole.parent.getWorldQuaternion(new THREE.Quaternion());
  const worldQ = lift.multiply(pole.getWorldQuaternion(new THREE.Quaternion()));
  pole.quaternion.copy(parentQ.invert().multiply(worldQ));
  pole.updateMatrixWorld(true);
  if (headYaw) {
    // Yaw the head about world up, around its own pivot (which now sits on the vertical pole axis).
    const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), headYaw);
    const pq = top.parent.getWorldQuaternion(new THREE.Quaternion());
    const wq = yaw.multiply(top.getWorldQuaternion(new THREE.Quaternion()));
    top.quaternion.copy(pq.invert().multiply(wq));
  }
  return true;
}

/**
 * Load the NASA Perseverance model from /models/Perseverance.glb (NASA/JPL-Caltech, nasa3d.arc.nasa.gov).
 * Falls back to the procedural rover if the file is missing.
 * Options: rotationY to fix the model's forward axis (game forward is +Z), dust to toggle dust.
 */
export async function loadRover({ url = '/models/Perseverance.glb', rotationY = 0, dust = true, mast = true, headYaw = 0 } = {}) {
  // The NASA GLB is Draco-compressed; the decoder is served locally from public/draco/.
  const draco = new DRACOLoader().setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
  const loader = new GLTFLoader().setDRACOLoader(draco);
  let gltf;
  try {
    gltf = await loader.loadAsync(url);
  } catch (err) {
    console.warn('NASA rover model failed to load, using procedural rover:', err?.message ?? err);
    const fallback = createRover();
    fallback.userData.source = 'procedural';
    return fallback;
  } finally {
    draco.dispose();
  }

  const model = gltf.scene;
  if (mast) deployMast(model, headYaw);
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

  // Moving suspension and wheels. Not available with a corrected forward axis (?roverRot), a debug option.
  const rig = rotationY === 0 ? createRig(model) : null;

  // Where the pictures are taken from: measured before the parts lose their names.
  const head = model.getObjectByName('top');
  const cameraHead = head && new THREE.Box3().setFromObject(head).getCenter(new THREE.Vector3());
  // Only with the rig, which has already taken the wheels and the suspension apart.
  const arm = rig && dust ? createArm(model) : null;
  const merged = rig && dust ? mergeParts(model, (side) => new THREE.MeshStandardMaterial({ name: 'plain', side }), arm?.carrier) : null;

  // The six wheels are one subtree: bare aluminium with titanium spokes, heavily dusted from driving.
  // The model's dark anodised tread reads as black rubber under a dim sky, so it is lightened there.
  const wheelRoot = model.getObjectByName('Wheels_objs');
  const isWheel = (o) => { for (let p = o; p; p = p.parent) if (p === wheelRoot) return true; return false; };
  const cache = new Map();
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    if (dust) {
      const wheel = wheelRoot && isWheel(o);
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const converted = mats.map((m) => {
        const key = wheel ? `wheel:${m.uuid}` : m.uuid;
        if (!cache.has(key)) {
          cache.set(key, wheel
            ? dustify(m, { baseDust: 0.24, tint: m.name.startsWith('aluminum_black') ? 0x8f8a84 : null, moving: !!rig })
            : dustify(m, { baked: m.name === 'plain' }));
        }
        return cache.get(key);
      });
      o.material = Array.isArray(o.material) ? converted : converted[0];
    }
  });

  const rover = new THREE.Group();
  rover.name = 'rover';
  rover.add(model);
  rover.userData.source = 'nasa';
  rover.userData.rig = rig;
  rover.userData.arm = arm;
  rover.userData.head = cameraHead;
  if (merged) console.info(`rover parts: ${merged.from} drawn as ${merged.to}`);
  rover.userData.meshCount = cache.size;
  return rover;
}

/** Move the rendered rover to where the simulation has it. work: what the arm is doing (Sequencer.work). */
export function updateRover(rover, sim, work = null) {
  const { rig, arm, wheels } = rover.userData;
  rover.position.copy(sim.at);
  rover.quaternion.copy(sim.body.rotation());
  rover.updateMatrix();
  toRover.value.copy(rover.matrix).invert();
  if (work) rover.updateMatrixWorld(true);
  arm?.pose(work);
  if (rig) rig.pose(sim);
  else wheels?.forEach((w, i) => { w.rotation.x = sim.wheels[i].spin; }); // procedural stand-in
}
