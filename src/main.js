// Tappa 0 — scena vetrina.
// Procedural Jezero-like terrain (swap for the HiRISE DTM with ?dtm=1 once tools/prepare-dtm.py has run),
// Martian sky, rocks, procedural rover, cinematic post. Shots: ?shot=hero | dusk | day | orbit.
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createProceduralHeightfield, loadHeightfield } from './scene/heightfield.js';
import { createTerrain, createHorizonRim } from './scene/terrain.js';
import { createMarsSky, sunVector } from './scene/sky.js';
import { createRocks, createHeroRocks } from './scene/rocks.js';
import { placeRoverOnTerrain } from './rover/rover.js';
import { loadRover } from './rover/loadRover.js';
import { createPipeline } from './post/pipeline.js';

const params = new URLSearchParams(location.search);
const shotName = params.get('shot') || 'hero';

// Each shot = sun position + camera + grading. Tuned as "film stills", not debug views.
const SHOTS = {
  hero: {
    sun: [6, 18], exposure: 1.0, fogDensity: 0.0011,
    cam: [-6.4, 0.9, 7.6], target: [0.4, 1.5, 0], fov: 32,
  },
  dusk: {
    sun: [2.5, 335], exposure: 1.2, fogDensity: 0.0014,
    cam: [5.0, 0.7, 9.0], target: [-0.4, 1.9, -3], fov: 36,
  },
  day: {
    sun: [38, 140], exposure: 0.85, fogDensity: 0.0009,
    cam: [-11, 4.2, 12], target: [0, 0.9, 0], fov: 40,
  },
  orbit: {
    sun: [12, 200], exposure: 1.0, fogDensity: 0.001,
    cam: [-30, 14, 34], target: [0, 1, 0], fov: 45,
  },
};
const shot = SHOTS[shotName] || SHOTS.hero;

// Where to put the rover, per terrain. HiRISE crop (ESP_023524_1985, crater area A): south rim of the crater,
// ~13 m above the floor centre. yaw (degrees, clockwise from above) turns every shot as a whole (camera, sun,
// rover heading, hero rocks) around the rover so the compositions look across the crater.
const HERO_SPOT = {
  hirise: { x: 120, z: 108, radius: 25, yaw: -77 },
  procedural: { x: 0, z: 0, radius: 30, yaw: 0 },
};


const renderer = new THREE.WebGPURenderer({ antialias: false, forceWebGL: params.get('webgl') === '1' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = shot.exposure;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);
await renderer.init();
console.info('backend', renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2');

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(shot.fov, window.innerWidth / window.innerHeight, 0.1, 20000);

// Terrain source.
let field = createProceduralHeightfield();
if (params.get('dtm') === '1') {
  try {
    field = await loadHeightfield('/data');
  } catch (err) {
    console.warn('DTM not found, using procedural terrain', err);
  }
}

// Sky and sun.
const sky = createMarsSky();
const spot = HERO_SPOT[field.source] ?? HERO_SPOT.procedural;
const yaw = THREE.MathUtils.degToRad(-spot.yaw); // three.js rotation.y is counter-clockwise from above
const turn = (v) => v.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
const sunDir = sunVector(shot.sun[0], shot.sun[1] + spot.yaw);
sky.sunDirection.value.copy(sunDir);
scene.add(sky.mesh);

const horizonColor = new THREE.Color().lerpColors(
  sky.colors.horizonDay.value, sky.colors.horizonDusk.value,
  THREE.MathUtils.smoothstep(0.45 - sunDir.y, 0, 0.43),
);
scene.fog = new THREE.FogExp2(horizonColor, shot.fogDensity);

const sunElevation = shot.sun[0];
const sun = new THREE.DirectionalLight(
  new THREE.Color().lerpColors(new THREE.Color(0xffe4c8), new THREE.Color(0xf4f1ff), THREE.MathUtils.clamp(1 - sunElevation / 25, 0, 1)),
  THREE.MathUtils.lerp(2.2, 4.2, THREE.MathUtils.clamp(sunElevation / 40, 0, 1)),
);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0002;
sun.shadow.normalBias = 0.02;
sun.shadow.radius = 3;
const sc = sun.shadow.camera;
sc.left = -40; sc.right = 40; sc.top = 40; sc.bottom = -40; sc.near = 1; sc.far = 400;
scene.add(sun, sun.target);
sun.position.copy(sunDir).multiplyScalar(200);

// Sky fill: salmon from above, dark rust bounce from below.
const hemi = new THREE.HemisphereLight(0xd59a72, 0x4a2618, sunElevation < 10 ? 0.75 : 1.0);
scene.add(hemi);

// Image-based lighting from the sky for believable reflections on metal and paint.
try {
  const skyScene = new THREE.Scene();
  skyScene.add(sky.mesh.clone());
  // Lit regolith below the horizon: without it, metal reflects a near-black lower hemisphere.
  const groundGlow = new THREE.Color(0x9a6748).multiplyScalar(0.12 + 0.55 * Math.max(sunDir.y, 0));
  const envGround = new THREE.Mesh(
    new THREE.CircleGeometry(8000, 64).rotateX(-Math.PI / 2),
    new THREE.MeshBasicNodeMaterial({ color: groundGlow, fog: false }),
  );
  envGround.position.y = -2;
  skyScene.add(envGround);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(skyScene, 0, 1, 20000).texture;
  scene.environmentIntensity = 0.35;
} catch (err) {
  console.warn('Environment map skipped', err);
}

// Find a crest near the spot: high ground with a gentle slope, so the rover reads against the sky.
function findCrest(f, { x: cx, z: cz, radius }, step = 1.5) {
  let best = { x: cx, z: cz, score: -Infinity };
  for (let x = cx - radius; x <= cx + radius; x += step) {
    for (let z = cz - radius; z <= cz + radius; z += step) {
      const h = f.heightAt(x, z);
      const gx = f.heightAt(x + 1.5, z) - f.heightAt(x - 1.5, z);
      const gz = f.heightAt(x, z + 1.5) - f.heightAt(x, z - 1.5);
      const score = h - Math.hypot(gx, gz) * 6 - Math.hypot(x - cx, z - cz) * 0.05;
      if (score > best.score) best = { x, z, score };
    }
  }
  return best;
}
const crest = findCrest(field, spot);

// World.
// HiRISE orthoimage drives terrain brightness on the real DTM (same crop as the heightmap).
let ortho = null;
if (field.source === 'hirise') {
  try {
    ortho = await new THREE.TextureLoader().loadAsync('/data/ortho.jpg');
    ortho.flipY = false; // row 0 is north (-Z), matching heightmap rows
    ortho.colorSpace = THREE.NoColorSpace; // used as data (brightness), not as a colour
    ortho.anisotropy = 8;
  } catch (err) {
    console.warn('ortho.jpg not found, procedural terrain colours only', err);
  }
}
scene.add(createTerrain(field, { center: [crest.x, crest.z], ortho }));
const rim = createHorizonRim();
rim.rotation.y = yaw; // keep the sun/horizon relationship of each shot
scene.add(rim);
scene.add(createRocks(field, { exclude: [[crest.x, crest.z, 3.2]], center: [crest.x, crest.z] }));
scene.add(createHeroRocks(field, [
  [-3.2, 3.4, 0.42, 0.4], [-4.6, 5.8, 0.24, 1.2], [2.6, 3.9, 0.3, 2.2], [-1.4, 6.4, 0.16, 0.7],
  [4.8, -2.2, 0.7, 1.0], [-6.5, -3.5, 0.9, 2.8],
].map(([x, z, sz, r]) => {
  const v = turn(new THREE.Vector3(x, 0, z));
  return [v.x + crest.x, v.z + crest.z, sz, r];
})));

// NASA model if public/models/Perseverance.glb exists, procedural stand-in otherwise.
// ?roverRot=<radians> fixes the model's forward axis if it faces the wrong way.
const rover = await loadRover({
  rotationY: Number(params.get('roverRot') ?? 0),
  headYaw: Number(params.get('headYaw') ?? 0),
});
console.info('rover', rover.userData.source);
placeRoverOnTerrain(rover, field, crest.x, crest.z, 0.95 + yaw);
scene.add(rover);

// Shadow camera follows the rover so contact shadows stay crisp.
sun.target.position.copy(rover.position);
sun.position.copy(rover.position).addScaledVector(sunDir, 200);

// Camera: positions are relative to the rover and to the local ground.
// Debug override: ?cam=x,y,z&look=x,y,z (metres, relative to the rover).
const vec = (s, d) => (s ? s.split(',').map(Number) : d);
const t = turn(new THREE.Vector3(...vec(params.get('look'), shot.target))).add(rover.position);
const c = turn(new THREE.Vector3(...vec(params.get('cam'), shot.cam))).add(rover.position);
c.y = Math.max(c.y, field.heightAt(c.x, c.z) + 0.6);
camera.position.copy(c);
camera.lookAt(t);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(t);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 2;
controls.maxDistance = 400;

// ?ao=<0..1> overrides the contact-shadow strength (debug).
const { pipeline } = createPipeline(renderer, scene, camera, params.has('ao') ? { aoStrength: Number(params.get('ao')) } : {});

window.addEventListener('resize', () => {
  if (params.get('save')) return; // fixed 1920x1080 capture size
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ?capture=1 renders a few frames then stops, so headless screenshots don't fight the render loop.
// ?save=<name> (dev server only) renders at 1920x1080 and writes shots/<name>.png for review.
const capture = params.get('capture') === '1';
const saveName = params.get('save');
if (saveName) {
  renderer.setPixelRatio(1);
  renderer.setSize(1920, 1080, false);
  camera.aspect = 1920 / 1080;
  camera.updateProjectionMatrix();
}
let frames = 0;
renderer.setAnimationLoop(() => {
  controls.update();
  pipeline.render();
  frames++;
  if (frames === (capture ? 6 : 8)) window.__ready = true;
  if (saveName && frames === 30) {
    // Read the canvas in the same task as the render, before the frame is presented.
    renderer.domElement.toBlob(async (blob) => {
      await fetch(`/__shot?name=${encodeURIComponent(saveName)}`, { method: 'POST', body: blob });
      window.__saved = saveName;
      console.info('saved shot', saveName);
    }, 'image/png');
  }
});

const label = document.getElementById('label');
if (label) label.textContent = `Jezero · ${field.source === 'hirise' ? 'HiRISE DTM' : 'terreno provvisorio'} · ${shotName}`;
