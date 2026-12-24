// Dev only: the camera moves of the video (docs/VIDEO.md), always the same, without the interface.
//   http://localhost:5173/?adaptive=0   then   const f = await import('/src/debug/film.js')
//   await f.still(__mmc, 'wheels', 0.5)   ->  shots/film-wheels-50.png
//   await f.record(__mmc, 'wheels')       ->  shots/film-wheels.mp4, 1920x1080, 60 pictures a second, no sound
// Reload the page afterwards.
import { stormAt } from '../sim/storm.js';
import { reachRock } from '../sim/arm.js';
import { Film } from './mp4.js';

const ease = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;
const toward = (v) => Math.atan2(-v.x, -v.z); // where the camera stands to look that way

/**
 * mission: where it is set (its landing site). hour: number, or [from, to]. drive: how many times faster than life the rover
 * drives. from, to: camera, as in ExplorerCamera, around the rover; turn is the angle from its nose, ahead metres toward it. still: the camera does not follow.
 */
export const CLIPS = {
  descent: { mission: 'first', seconds: 12, hour: 16.2, from: { turn: 2.2, pitch: 0.5, dist: 150, lift: 0 }, to: { turn: 0.75, pitch: 0.12, dist: 7.5, lift: 1 } },
  sunset: { mission: 'first', seconds: 10, hour: [16.9, 17.5], sun: true, from: { yaw: -0.2, pitch: -0.04, dist: 10, lift: 1.8 }, to: { yaw: 0.1, pitch: -0.05, dist: 8.6, lift: 1.8 } },
  wheels: { mission: 'first', seconds: 9, hour: 16.3, drive: 12, from: { turn: 0.85, pitch: 0.1, dist: 3.8, lift: 0.4, ahead: 0.3 }, to: { turn: 1.2, pitch: 0.12, dist: 3.4, lift: 0.4, ahead: 0.75 } },
  portrait: { mission: 'first', seconds: 10, hour: 16.1, from: { turn: 0.35, pitch: 0.2, dist: 2.6, lift: 1.75, ahead: 0.75 }, to: { turn: 1.35, pitch: 0.42, dist: 4.2, lift: 1.1, ahead: 0.1 } },
  passing: { mission: 'crest', seconds: 10, hour: 16.4, drive: 24, still: true, ahead: 7, from: { turn: 0.9, pitch: 0.06, dist: 9, lift: 0.9 }, to: { turn: 1.3, pitch: 0.06, dist: 9, lift: 0.9 } },
  tracks: { mission: 'crest', seconds: 10, hour: 15.8, drive: 24, before: 45, from: { turn: 2.9, pitch: 0.3, dist: 11, lift: 0.5 }, to: { turn: 2.75, pitch: 0.36, dist: 15, lift: 0.3 } },
  night: { mission: 'first', seconds: 9, hour: [17.45, 18.35], from: { turn: 0.5, pitch: -0.12, dist: 9, lift: 2.1 }, to: { turn: 0.7, pitch: -0.16, dist: 8.5, lift: 2.3 } },
  drill: { mission: 'storm', seconds: 12, hour: 10.5, arm: true, from: { turn: 1.8, pitch: 0.1, dist: 5.6, lift: 1 }, to: { turn: 1.75, pitch: 0.15, dist: 4.5, lift: 1.15 } },
  front: { mission: 'storm', seconds: 12, hour: 15.5, storm: [0, 0.12], from: { yaw: 0.62, pitch: -0.02, dist: 14, lift: 1.6 }, to: { yaw: 0.46, pitch: -0.04, dist: 10, lift: 1.9 } },
  engulfed: { mission: 'storm', seconds: 14, hour: 17.1, storm: [0.12, 1], from: { yaw: 0.55, pitch: -0.04, dist: 11, lift: 1.9 }, to: { yaw: 0.4, pitch: 0.02, dist: 8, lift: 1.5 } },
};

/** Puts the scene in place; returns pose(t, dt), t from 0 to 1. */
async function stage(mmc, name) {
  const clip = CLIPS[name], { mission, sim, explorer, tracks, renderer, camera, rocks } = mmc;
  renderer.setAnimationLoop(null);
  const saved = localStorage.getItem('mars-mission-control.operations');
  mission.openMenu();
  mission.begin(clip.mission);
  mission.step = () => false; // no radio window, no sol going by
  if (saved) localStorage.setItem('mars-mission-control.operations', saved);
  document.getElementById('ui').style.visibility = 'hidden';
  renderer.setPixelRatio(1);
  renderer.setSize(1920, 1080, false);
  renderer.domElement.style.cssText = 'width:100vw;height:auto;max-height:100vh;object-fit:contain';
  camera.aspect = 16 / 9;
  camera.updateProjectionMatrix();
  let hour = 12, engulf = 0, work = null;
  const { goal, landing } = mission;
  Object.defineProperty(mission, 'hour', { get: () => hour, configurable: true });
  Object.defineProperty(mission, 'storm', { get: () => (clip.storm ? stormAt(3, hour, engulf) : null), configurable: true });
  const run = (seconds) => {
    for (let i = 0; i < seconds * 60; i++) { sim.drive({ speed: 1, curvature: 0 }); sim.step(); tracks.userData.lay(sim); }
  };
  if (clip.arm) {
    const h = Math.atan2(goal.x - landing.x, goal.z - landing.z);
    sim.place(goal.x, goal.z, h);
    const { at, normal } = reachRock(rocks, goal.rock, goal.x, goal.z, h);
    work = { at, normal, done: 0 };
    mission.sequencer = { work, step: () => false };
  }
  if (clip.before) for (const to = sim.state.odometer + clip.before; sim.state.odometer < to;) run(1);
  const start = { x: sim.at.x, z: sim.at.z }, h0 = sim.state.heading;
  if (clip.storm) { mmc.advance(0.01); await new Promise((r) => { setTimeout(r, 3000); }); } // its dust is computed the first time
  let owed = 0;
  return (t, dt) => {
    const k = ease(t), side = (v) => (Array.isArray(v) ? mix(...v, t) : v);
    hour = side(clip.hour);
    engulf = clip.storm ? side(clip.storm) : 0;
    if (work) work.done = mix(0.02, 0.45, t);
    if (clip.drive) { owed += dt * clip.drive; const n = Math.floor(owed * 60) / 60; owed -= n; run(n); }
    const s = {};
    for (const key of Object.keys(clip.from)) s[key] = mix(clip.from[key], clip.to[key], k);
    if ('dist' in s) s.dist = clip.from.dist * (clip.to.dist / clip.from.dist) ** k;
    const { turn, ahead: nose = 0, ...state } = s, ahead = clip.ahead ?? 0;
    const at = clip.still ? { x: start.x + Math.sin(h0) * ahead, z: start.z + Math.cos(h0) * ahead } : work ? { x: work.at.x - Math.sin(h0) * 0.7, z: work.at.z - Math.cos(h0) * 0.7 } : { x: sim.at.x + Math.sin(sim.state.heading) * nose, z: sim.at.z + Math.cos(sim.state.heading) * nose };
    if (turn !== undefined) state.yaw = (clip.still ? h0 : sim.state.heading) + turn;
    if (clip.sun) state.yaw += toward(mmc.sunAt(17));
    mmc.advance(dt);
    explorer.set({ x: at.x, z: at.z, ...state });
  };
}

async function prepare(mmc, name) {
  mmc.sunAt ??= (await import('../sim/sol.js')).sunAt;
  return stage(mmc, name);
}

export async function still(mmc, name, t = 0.5) {
  const pose = await prepare(mmc, name), n = Math.round(CLIPS[name].seconds * t * 30);
  for (let i = 0; i <= n; i++) pose(n ? (i / n) * t : 0, 1 / 30);
  window.__saved = null;
  window.__capture(`film-${name}-${Math.round(t * 100)}`);
  while (!window.__saved) await new Promise((r) => { setTimeout(r, 60); });
}

/** Picture by picture, however long each takes: always an even 60 a second. The tab may be hidden. */
export async function record(mmc, name, fps = 60) {
  const pose = await prepare(mmc, name), n = Math.round(CLIPS[name].seconds * fps), { domElement: canvas, backend } = mmc.renderer;
  const film = new Film(1920, 1080, fps), began = performance.now();
  for (let i = 0; i < 10; i++) { pose(0, 0); mmc.drawFrame(); }
  for (let i = 0; i < n; i++) {
    pose(i / (n - 1), 1 / fps);
    mmc.drawFrame();
    await film.add(canvas);
    await backend.device?.queue.onSubmittedWorkDone();
  }
  const blob = await film.blob();
  await fetch(`/__shot?type=mp4&name=film-${name}`, { method: 'POST', body: blob });
  return { name, pictures: n, MB: +(blob.size / 1e6).toFixed(1), took: Math.round((performance.now() - began) / 1000) };
}
