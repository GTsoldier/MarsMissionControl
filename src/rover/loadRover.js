import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { createRover } from './rover.js';
import { createRig } from './rig.js';
import { mergeParts } from './mergeParts.js';
import { createArm } from './arm.js';
import { loadShelter } from './shelter.js';
import { createSurfaces, placeSurface } from './surface.js';

// Real Perseverance length is about 3 m; the NASA model's units and axes are normalised to that.
const ROVER_LENGTH = 3.0;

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
 * reflections: texture of the sky; shadow: the rover's own sun shadow (scene/roverShadow.js).
 */
export async function loadRover({ url = '/models/Perseverance.glb', rotationY = 0, dust = true, mast = true, headYaw = 0, reflections = null, shadow = null } = {}) {
  // The NASA GLB is Draco-compressed; the decoder is served locally from public/draco/.
  const draco = new DRACOLoader().setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
  const loader = new GLTFLoader().setDRACOLoader(draco);
  let gltf;
  const shelterReady = loadShelter();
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
  const surface = createSurfaces({ shelter: rotationY === 0 && !headYaw ? await shelterReady : null, reflections, shadow }), cache = new Map();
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
            ? surface(m, { tint: m.name.startsWith('aluminum_black') ? 0x8f8a84 : null, wheel: !!rig })
            : surface(m, { baked: m.name === 'plain' }));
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
  placeSurface(rover.matrix);
  if (work) rover.updateMatrixWorld(true);
  arm?.pose(work);
  if (rig) rig.pose(sim);
  else wheels?.forEach((w, i) => { w.rotation.x = sim.wheels[i].spin; }); // procedural stand-in
}
