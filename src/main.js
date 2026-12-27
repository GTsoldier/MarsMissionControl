// Mars Mission Control — tappa 3: plan a sol, send it, watch it run, read the report.
// This file loads the world and draws it; the game is in src/game/ and src/sim/, the interface in src/ui/.
// Shots: ?shot=hero | dusk | day | orbit.
import * as THREE from 'three/webgpu';
import { SHOTS, HERO_SPOT, HERO_ROCKS, findCrest } from './shots.js';
import { createProceduralField, loadHeightfield } from './scene/heightfield.js';
import { loadAtlas } from './scene/atlas.js';
import { createGroundTextures } from './scene/groundTextures.js';
import { createGroundNodes } from './scene/groundNodes.js';
import { createTerrain } from './scene/terrain.js';
import { createMarsSky, sunVector } from './scene/sky.js';
import { createHazardOverlay } from './scene/hazardOverlay.js';
import { createLighting } from './scene/lighting.js';
import { computeSunPath } from './scene/sunPath.js';
import { createRoverShadow } from './scene/roverShadow.js';
import { createRocks } from './scene/rocks.js';
import { loadRockScans } from './scene/rockScans.js';
import { createTracks } from './scene/tracks.js';
import { createWheelDust } from './scene/wheelDust.js';
import { createDrillMark } from './scene/drillMark.js';
import { createStormWall } from './scene/stormWall.js';
import { loadRover, updateRover } from './rover/loadRover.js';
import { RoverSim, initPhysics } from './sim/roverSim.js';
import { sunAt } from './sim/sol.js';
import { SimClock } from './sim/clock.js';
import { createPilot, createRouter } from './sim/route.js';
import { createRoverCameras } from './vision/roverCameras.js';
import { Knowledge } from './sim/knowledge.js';
import { createForecaster } from './sim/forecast.js';
import { MISSIONS } from './game/missions.js';
import { Mission, searchGoal } from './game/mission.js';
import { Session } from './game/session.js';
import { createPlanOverlay } from './scene/planOverlay.js';
import { loading, loaded } from './core/loading.js';
import { pickGround } from './core/pickGround.js';
import { mountInterface } from './ui/App.jsx';
import { Sound } from './audio/sound.js';
import { createPipeline } from './post/pipeline.js';
import { ExplorerCamera } from './camera/explorer.js';
import { createFramePacer } from './core/framePacer.js';
import { createAdaptiveResolution } from './core/adaptiveResolution.js';
import { createPerfProbe, benchmark, benchmarkMap } from './debug/perf.js';

const params = new URLSearchParams(location.search);
const shotName = params.get('shot') || 'hero';
const shot = SHOTS[shotName] || SHOTS.hero;

// Debug switches: ?perf=1 frame/GPU timing, ?post=0 skip post-processing, ?shadows=0 no sun shadows,
// ?size=WxH fixed render size (e.g. 1920x1080), ?save=<name> capture (implies 1920x1080), ?adaptive=0.
const perf = params.get('perf') === '1';
const saveName = params.get('save');
const fixedSize = saveName ? [1920, 1080] : params.get('size')?.split('x').map(Number);

const renderer = new THREE.WebGPURenderer({
  antialias: false, forceWebGL: params.get('webgl') === '1', trackTimestamp: perf,
});
renderer.setPixelRatio(fixedSize ? 1 : Math.min(window.devicePixelRatio, 2));
renderer.setSize(...(fixedSize ?? [window.innerWidth, window.innerHeight]), !fixedSize);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = shot.exposure;
renderer.shadowMap.enabled = params.get('shadows') !== '0';
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);
loading(0.1, 'Turning on the cameras');
await renderer.init();
loading(0.15, 'Downloading the map of Jezero');
console.info('backend', renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2');

const scene = new THREE.Scene();
const aspect = fixedSize ? fixedSize[0] / fixedSize[1] : window.innerWidth / window.innerHeight;
const camera = new THREE.PerspectiveCamera(shot.fov, aspect, 0.1, 90000);

// Terrain data: real HiRISE by default, procedural if public/data is missing.
const loadImage = async (url) => {
  const t = await new THREE.TextureLoader().loadAsync(url);
  t.flipY = false; // row 0 is north (-Z), matching heightmap rows
  t.colorSpace = THREE.NoColorSpace; // used as data (brightness), not as a colour
  t.anisotropy = 8;
  return t;
};
let field, ortho = null, regionOrtho = null;
if (params.get('dtm') !== '0') {
  try {
    [ortho, regionOrtho] = await Promise.all([loadImage('/data/ortho.jpg'), loadImage('/data/region-ortho.jpg')]);
    field = await loadHeightfield('/data', ortho.image);
  } catch (err) {
    if (import.meta.env.PROD) throw err; // the public game never shows made-up ground in its place
    console.warn('HiRISE data not found, using procedural terrain', err);
    ortho = regionOrtho = null;
  }
}
field ??= createProceduralField();
// In the game the sun moves; ?shot= (and ?save=) keep the light of that shot.
const fixedSun = params.has('shot') || !!saveName;
const sunPathReady = fixedSun ? null : computeSunPath([field.layers.region, field.layers.base])
  .catch((err) => { console.warn('no moving relief shadows', err); return null; });
loading(0.45, 'Preparing the terrain');
const [soil, scans] = await Promise.all([loadAtlas('/data/soil.jpg', 2, 2, { repeat: true, anisotropy: 8 }), loadRockScans()]);
const textures = { ...createGroundTextures(field), ortho, regionOrtho, soil };
const ground = createGroundNodes(field, textures);
ground.roverShadow = createRoverShadow();

// The whole shot (camera, sun, rover, hero rocks) is turned as one around the rover.
const spot = HERO_SPOT[field.source];
const yaw = THREE.MathUtils.degToRad(-spot.yaw); // three.js rotation.y is counter-clockwise from above
const turn = (v) => v.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
const sunDir = sunVector(shot.sun[0], shot.sun[1] + spot.yaw);
const crest = findCrest(field, spot);

loading(0.6, 'Computing the light of the sol');
const sky = createMarsSky();
const lighting = createLighting(renderer, scene, {
  sky, field, ground, sunDir, elevation: shot.sun[0], haze: shot.haze, sunPath: await sunPathReady,
});

const knowledge = new Knowledge(field), hazards = createHazardOverlay(knowledge);
const terrain = createTerrain(field, ground, textures, { quality: Number(params.get('quality') ?? 170), paint: hazards.paint });
scene.add(terrain);

const rocks = createRocks(field, scans, {
  roverShadow: ground.roverShadow,
  exclude: [[crest.x, crest.z, 3.2]],
  placed: HERO_ROCKS.map(([x, z, size, r]) => {
    const v = turn(new THREE.Vector3(x, 0, z));
    return [v.x + crest.x, v.z + crest.z, size, r];
  }),
});
scene.add(rocks);
knowledge.rocks = rocks;

// NASA model if public/models/Perseverance.glb exists, procedural stand-in otherwise.
// ?roverRot=<radians> fixes the model's forward axis if it faces the wrong way.
loading(0.75, 'Assembling the rover');
const rover = await loadRover({
  rotationY: Number(params.get('roverRot') ?? 0),
  headYaw: Number(params.get('headYaw') ?? 0),
  reflections: scene.environment, shadow: ground.roverShadow.onRover,
});
console.info('rover', rover.userData.source);
scene.add(rover);

// Physics: the rover starts settled on the crest.
loading(0.9, 'Testing the wheels');
await initPhysics();
const sim = new RoverSim(field, rocks, rover.userData.rig?.geometry);
sim.place(crest.x, crest.z, 0.95 + yaw);
updateRover(rover, sim);

// Opening camera, relative to the rover. Debug override: ?cam=x,y,z&look=x,y,z (metres).
const vec = (s, d) => new THREE.Vector3(...(s ? s.split(',').map(Number) : d));
const target = turn(vec(params.get('look'), shot.target)).add(rover.position);
const position = turn(vec(params.get('cam'), shot.cam)).add(rover.position);
position.y = Math.max(position.y, field.heightAt(position.x, position.z) + 0.6);
const explorer = new ExplorerCamera(camera, renderer.domElement, field, { position, target });
if (!fixedSize) { // the briefing covers the left of the screen: frame the rover on the right
  const { yaw: side, dist } = explorer.home, by = -0.17 * dist * camera.aspect * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 2;
  explorer.home.x += Math.cos(side) * by;
  explorer.home.z -= Math.sin(side) * by;
  explorer.set(explorer.home);
}

// The game: what is known of the ground, the forecast, the mission and the sol cycle.
const clock = new SimClock(), route = createRouter({ field, rocks, knowledge });
const forecaster = createForecaster({ field, rocks, knowledge, geometry: sim.geo, route });
// Two other points of view, only to choose the destinations: what the orbital map shows, and what is really there.
const viewOf = (known) => {
  const view = createRouter({ field, rocks, knowledge: known });
  return { route: view, forecaster: createForecaster({ field, rocks, knowledge: known, geometry: sim.geo, route: view }), reveal: (x, z, r) => { known.clear(); known.reveal(x, z, r); } };
};
const world = { field, rocks, orbit: viewOf(new Knowledge(field, rocks)), truth: viewOf(new Knowledge(field, rocks)) };
const mission = new Mission({ sim, rocks, knowledge, forecaster, clock, route, pilot: () => createPilot({ field, rocks, knowledge }), findGoal: (from, visited, stage) => searchGoal(world, from, visited, stage) });
const session = new Session({ mission, sim, clock, explorer, field });
const overlay = createPlanOverlay({ field, rover, mission, camera, dom: renderer.domElement });
scene.add(overlay.group);
explorer.obstacle = () => (session.away ? null : rover); // out of sight there is nothing to bump into
explorer.onClick = (x, y) => {
  if (session.free.active || mission.phase !== 'plan') return;
  const at = pickGround(camera, renderer.domElement, field, x, y);
  if (at) mission.pick(at.x, at.z);
};
const tracks = createTracks({ field, ground, textures, sunDir, wheels: sim.wheels, width: sim.geo.width });
const dust = createWheelDust(field);
const drillMark = createDrillMark();
scene.add(tracks, dust, drillMark);
session.onStep = tracks.userData.lay;
session.tracks = tracks.userData;
const sound = new Sound({ mission, session, sim, camera, clock, arm: rover.userData.arm });
session.sound = sound;
let sunHour = null, elevation = shot.sun[0], exposure = shot.exposure;
let wall = null, front = null, windTime = 0; // the storm of mission 3, made when it is first needed
function moveStorm(dt) {
  const { storm } = mission;
  if (storm && !wall) scene.add(wall = createStormWall({ sky, radiance: lighting.open }));
  if (fixedSun || !(storm || front)) return;
  windTime += dt;
  sky.storm.wind.value = windTime;
  wall.userData.update(storm, rover.position, windTime);
  if (storm?.distance === front?.distance) return;
  front = storm;
  lighting.setStorm(storm);
  sunHour = null; // light and shadows again
}
function moveSun(hour) {
  if (fixedSun || hour === sunHour) return;
  sunHour = hour;
  const sun = sunAt(hour);
  elevation = sun.elevation;
  exposure = THREE.MathUtils.mapLinear(THREE.MathUtils.clamp(elevation, 6, 38), 6, 38, SHOTS.hero.exposure, SHOTS.day.exposure)
    * (1 + 1.2 * (1 - THREE.MathUtils.smoothstep(elevation, -14, 2))); // eyes adapt to the night
  exposure *= 1 + 0.45 * (front?.near ?? 0) + 0.2 * (front?.inside ?? 0);
  lighting.setSun(sunDir.copy(sun), elevation, hour % 24);
  tracks.userData.setSun(sunDir);
}
// The rover's own cameras. The first look around was taken the afternoon after the landing.
const cameras = createRoverCameras({
  renderer, scene, rover, sim, field, rocks, terrain, lighting, hide: [overlay.group, dust, drillMark], beforeShot: hazards.hide, exposure: () => exposure, pose: () => updateRover(rover, sim, mission.sequencer?.work),
});
if (!fixedSize) {
  mission.cameras = cameras;
  mission.onLanding = () => {
    moveSun(15.5);
    mission.lookAround();
    cameras.tick(Infinity);
  };
  mission.onLanding();
  // ?mission=first | crest | explore skips the menu.
  if (MISSIONS[params.get('mission')]) mission.begin(params.get('mission'));
  else if (!params.has('shot') && !params.has('cam')) explorer.set(session.opening());
}
function advance(dt) {
  if (session.paused) return;
  session.update(dt);
  tracks.userData.update();
  const work = mission.sequencer?.work, drilling = work && rover.userData.arm?.isDrilling(work.done);
  if (drilling) {
    drillMark.userData.place(work);
    if (Math.random() < dt * 14) dust.userData.powder(work.at, work.normal);
  } else if (!work && !mission.systems.sampled) drillMark.visible = false;
  dust.userData.update(sim, dt, clock.scale);
  updateRover(rover, sim, work);
  explorer.update(dt);
  overlay.update(dt, session.overlay, session.away);
  hazards.update(dt, session.overlay && (session.driving ? session.hazardsAhead : session.hazards && mission.phase === 'plan'));
  moveStorm(dt);
  moveSun(mission.hour);
  cameras.tick();
  sound.update(dt);
}

// Four samples a pixel for the edges, where a pixel is large enough to be seen; the post chain needs WebGPU for it. ?msaa=0 | 4.
const samples = Number(params.get('msaa') ?? (renderer.backend.isWebGPUBackend && window.devicePixelRatio < 1.5 ? 4 : 0));
// ?ao=<0..1> overrides the contact-shadow strength (debug).
const { pipeline } = createPipeline(renderer, scene, camera, { ...(params.has('ao') && { aoStrength: Number(params.get('ao')) }), samples });
const usePost = params.get('post') !== '0';

window.addEventListener('resize', () => {
  if (fixedSize) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Everything that depends on the camera, then the draw.
const forward = new THREE.Vector3(), focus = new THREE.Vector3();
const pose = new Float64Array(7), poseBefore = new Float64Array(7), viewBefore = new THREE.Matrix4(), lensBefore = new THREE.Matrix4();
let moving = true, still = 0, hourBefore = null;
/** Whether camera, rover, sun or dust have moved since the last picture. */
function watchMovement() {
  camera.updateMatrixWorld();
  rover.position.toArray(pose, 0);
  rover.quaternion.toArray(pose, 3);
  const same = viewBefore.equals(camera.matrixWorld) && lensBefore.equals(camera.projectionMatrix) && pose.every((v, i) => Math.abs(v - poseBefore[i]) < 1e-6)
    && sunHour === hourBefore && !session.free.active && (session.paused || mission.phase !== 'run' && !cameras.busy) && !(front && mission.phase === 'end' && mission.engulf < 1);
  viewBefore.copy(camera.matrixWorld);
  lensBefore.copy(camera.projectionMatrix);
  poseBefore.set(pose);
  hourBefore = sunHour;
  still = same ? still + 1 : 0;
  moving = still < 4;
}
function renderFrame() {
  watchMovement();
  sky.mesh.position.copy(camera.position);
  camera.getWorldDirection(forward);
  const reach = THREE.MathUtils.clamp(explorer.now.dist * 1.6, 40, 320);
  focus.copy(camera.position).addScaledVector(forward.setY(0).normalize(), Math.min(explorer.now.dist, reach) * 0.8);
  focus.y = field.coarseAt(focus.x, focus.z);
  terrain.userData.update(camera);
  const others = rocks.userData.update(camera, renderer.domElement.height);
  lighting.followShadows(focus, reach, moving || others, rover);
  // Looking down from altitude there is no bright sky in frame: open up a little when the sun is low.
  const high = THREE.MathUtils.smoothstep(explorer.altitude, 15, 160) * THREE.MathUtils.smoothstep(25 - elevation, 0, 15);
  renderer.toneMappingExposure = exposure * (1 + 0.55 * high);
  // Out of sight, but only from here: the rover's own cameras still see everything.
  const unseen = session.away ? [rover, tracks, dust, drillMark].filter((o) => o.visible) : [];
  for (const o of unseen) o.visible = false;
  if (usePost) pipeline.render(); else renderer.render(scene, camera);
  for (const o of unseen) o.visible = true;
}

// One frame drawn outside setAnimationLoop (hidden tab, benchmark, capture). The node frame must advance as
// Animation does, or frame-updated nodes (the post scene pass) are skipped.
function drawFrame() {
  renderer._nodes.nodeFrame.update();
  renderer.info.frame = renderer._nodes.nodeFrame.frameId;
  renderFrame();
}

// Dev capture: draws a few frames (temporal effects settle) and reads the canvas in the same task as the last
// render, before it is presented. Works in a hidden tab, where requestAnimationFrame does not run.
async function saveShot(name) {
  window.__saved = null;
  for (let i = 0; i < 8; i++) {
    drawFrame();
    await renderer.backend.device?.queue.onSubmittedWorkDone();
  }
  drawFrame();
  const blob = await new Promise((resolve) => renderer.domElement.toBlob(resolve, 'image/png'));
  await fetch(`/__shot?name=${encodeURIComponent(name)}`, { method: 'POST', body: blob });
  window.__saved = name;
  console.info('saved shot', name);
}

if (import.meta.env.DEV) {
  window.__capture = saveShot;
  window.__mmc = { explorer, camera, terrain, rocks, field, renderer, drawFrame, rover, lighting, sim, advance, tracks, dust, mission, session, sound, clock, forecaster, knowledge, cameras, hazards, route, world, get pacer() { return pacer; }, get moving() { return moving; } };
}
if (perf) {
  // Measured as if something were moving (shadows redrawn); __bench(n, true) as the still scene it is.
  const busyFrame = () => { still = -1; drawFrame(); };
  window.__bench = (n, idle) => benchmark(renderer, idle ? drawFrame : busyFrame, n);
  window.__benchMap = (altitudes, n) => benchmarkMap(renderer, busyFrame, explorer, {
    rover: [crest.x, crest.z], craterFloor: [0, 0], northEast: [700, -700], west: [-850, 100], south: [200, 850],
  }, altitudes, n);
}

// ?capture=1 renders a few frames then stops, so headless screenshots don't fight the render loop.
const capture = params.get('capture') === '1';
const perfTick = perf ? createPerfProbe(renderer) : null;
// ?fps=0 draws at every refresh of the display.
const pacer = capture || perf || params.get('fps') === '0' ? null : createFramePacer();
const adaptive = fixedSize || perf || params.get('adaptive') === '0' ? null : createAdaptiveResolution(renderer);
let frames = 0, lastTime = 0;
renderer.setAnimationLoop((time) => {
  if (pacer) pacer.calm = session.away && mission.phase === 'run' && !session.paused;
  clock.budget = pacer?.calm && !pacer.full ? 34 : 11;
  if (pacer && !pacer.tick(time, moving)) return;
  advance((time - lastTime) / 1000);
  lastTime = time;
  adaptive?.tick(time, !pacer ? 60 : pacer.full ? Math.min(60, pacer.rate) : 0);
  renderFrame();
  perfTick?.();
  frames++;
  if (frames === (capture ? 6 : 8)) window.__ready = true;
  if (capture && frames >= 6) renderer.setAnimationLoop(null);
});
if (saveName) saveShot(saveName);

document.getElementById('credit-terrain')?.toggleAttribute('hidden', field.source !== 'hirise');
loaded();
if (!fixedSize) mountInterface(mission, session);
