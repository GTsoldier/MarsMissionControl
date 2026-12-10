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
const sunDir = sunVector(...shot.sun);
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
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(skyScene, 0, 1, 20000).texture;
  scene.environmentIntensity = 0.35;
} catch (err) {
  console.warn('Environment map skipped', err);
}

// Find a crest near the origin: high ground with a gentle slope, so the rover reads against the sky.
function findCrest(f, radius = 30, step = 1.5) {
  let best = { x: 0, z: 0, score: -Infinity };
  for (let x = -radius; x <= radius; x += step) {
    for (let z = -radius; z <= radius; z += step) {
      const h = f.heightAt(x, z);
      const gx = f.heightAt(x + 1.5, z) - f.heightAt(x - 1.5, z);
      const gz = f.heightAt(x, z + 1.5) - f.heightAt(x, z - 1.5);
      const score = h - Math.hypot(gx, gz) * 6 - Math.hypot(x, z) * 0.05;
      if (score > best.score) best = { x, z, score };
    }
  }
  return best;
}
const crest = findCrest(field);

// World.
scene.add(createTerrain(field));
scene.add(createHorizonRim());
scene.add(createRocks(field, { exclude: [[crest.x, crest.z, 3.2]], center: [crest.x, crest.z] }));
scene.add(createHeroRocks(field, [
  [-3.2, 3.4, 0.42, 0.4], [-4.6, 5.8, 0.24, 1.2], [2.6, 3.9, 0.3, 2.2], [-1.4, 6.4, 0.16, 0.7],
  [4.8, -2.2, 0.7, 1.0], [-6.5, -3.5, 0.9, 2.8],
].map(([x, z, sz, r]) => [x + crest.x, z + crest.z, sz, r])));

// NASA model if public/models/Perseverance.glb exists, procedural stand-in otherwise.
// ?roverRot=<radians> fixes the model's forward axis if it faces the wrong way.
const rover = await loadRover({
  rotationY: Number(params.get('roverRot') ?? 0),
  headYaw: Number(params.get('headYaw') ?? 0),
});
console.info('rover', rover.userData.source);
placeRoverOnTerrain(rover, field, crest.x, crest.z, 0.95);
scene.add(rover);

// Shadow camera follows the rover so contact shadows stay crisp.
sun.target.position.copy(rover.position);
sun.position.copy(rover.position).addScaledVector(sunDir, 200);

// Camera: positions are relative to the rover and to the local ground.
// Debug override: ?cam=x,y,z&look=x,y,z (metres, relative to the rover).
const vec = (s, d) => (s ? s.split(',').map(Number) : d);
const t = new THREE.Vector3(...vec(params.get('look'), shot.target)).add(rover.position);
const c = new THREE.Vector3(...vec(params.get('cam'), shot.cam)).add(rover.position);
c.y = Math.max(c.y, field.heightAt(c.x, c.z) + 0.6);
camera.position.copy(c);
camera.lookAt(t);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(t);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 2;
controls.maxDistance = 400;

const { pipeline } = createPipeline(renderer, scene, camera);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ?capture=1 renders a few frames then stops, so headless screenshots don't fight the render loop.
const capture = params.get('capture') === '1';
let frames = 0;
renderer.setAnimationLoop(() => {
  controls.update();
  pipeline.render();
  frames++;
  if (frames === (capture ? 6 : 8)) window.__ready = true;
});

const label = document.getElementById('label');
if (label) label.textContent = `Jezero · ${field.source === 'hirise' ? 'HiRISE DTM' : 'terreno provvisorio'} · ${shotName}`;
