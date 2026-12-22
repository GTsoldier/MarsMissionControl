// Dev only: the same pictures of rover and tracks every time, to compare two versions of a material.
//   const l = await import('/src/debug/lookBench.js'); l.at(__mmc, 9); l.wander(__mmc); await l.views(__mmc, 'before')  ->  shots/before-*.png
// Reload the page afterwards: it drives the rover around.
import { stormAt } from '../sim/storm.js';

const wait = (ok) => new Promise((resolve) => { const t = setInterval(() => { if (ok()) { clearInterval(t); resolve(); } }, 100); });

/** Stops the clock of the scene at an hour, whatever the mission does. */
export function at(mmc, hour) {
  mmc.renderer.setAnimationLoop(null);
  Object.defineProperty(mmc.mission, 'hour', { get: () => hour, configurable: true });
  mmc.advance(0);
}

/** Drives a winding line without rendering, laying tracks. */
export function wander(mmc, metres = 90) {
  const { sim, tracks } = mmc;
  const from = sim.state.odometer;
  for (let i = 0; i < 60 * 3000 && sim.state.odometer - from < metres; i++) {
    const s = sim.state.odometer - from;
    sim.drive({ speed: 1, curvature: 0.12 * Math.sin(s / 14) });
    sim.step();
    tracks.userData.lay(sim);
  }
  sim.drive({});
  for (let i = 0; i < 120; i++) { sim.step(); tracks.userData.lay(sim); }
  mmc.advance(0);
  return sim.state.odometer - from;
}

/** Distance, height angle and side of the camera, seen from the rover. */
const VIEWS = {
  front: { dist: 5, pitch: 0.12, turn: 0.15, lift: 0.7 },
  side: { dist: 6, pitch: 0.2, turn: 1.4, lift: 0.9 },
  back: { dist: 6, pitch: 0.35, turn: 2.7, lift: 0.9 },
  trail: { dist: 14, pitch: 0.35, turn: 3.0, lift: 0.5 },
  mid: { dist: 45, pitch: 0.7, turn: 2.6, lift: 0 },
  above: { dist: 80, pitch: 0.9, turn: 2.6, lift: 0 },
  high: { dist: 130, pitch: 0.8, turn: 2.6, lift: 0 },
  far: { dist: 280, pitch: 0.9, turn: 2.6, lift: 0 },
};

export async function views(mmc, name, only = Object.keys(VIEWS)) {
  const { explorer, sim, rover } = mmc;

  for (const key of only) {
    const { turn, ...v } = VIEWS[key];
    explorer.set({ x: rover.position.x, z: rover.position.z, yaw: sim.state.heading + turn, ...v });
    window.__saved = null;
    window.__capture(`${name}-${key}`);
    await wait(() => window.__saved);
  }
}

/** Puts the rover on a wide, gentle stretch of ground with about this much sand, clearing the tracks. */
export function onSand(mmc, sand = 0.62) {
  const { sim, field, tracks } = mmc;
  let best = null;
  for (let x = -700; x <= 700; x += 20) {
    for (let z = -700; z <= 700; z += 20) {
      let miss = 0;
      for (let a = 0; a < 6.28; a += 0.7) {
        for (const r of [0, 15, 30, 45]) {
          const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
          miss += Math.abs(field.surface.sand.bilinear(px, pz) - sand);
          miss += Math.max(0, Math.hypot(field.coarseAt(px + 2, pz) - field.coarseAt(px - 2, pz), field.coarseAt(px, pz + 2) - field.coarseAt(px, pz - 2)) / 4 - 0.06) * 6;
        }
      }
      if (!best || miss < best.miss) best = { x, z, miss };
    }
  }
  tracks.userData.clear();
  sim.place(best.x, best.z, 0.6);
  return best;
}

/** The same stretch of tracks from closer and closer. */
export async function approach(mmc, name, distances = [4, 10, 22, 34]) {
  const { explorer, sim, rover } = mmc, h = sim.state.heading;
  for (const dist of distances) {
    const back = Math.min(8, dist * 0.85);
    explorer.set({ x: rover.position.x - Math.sin(h) * back, z: rover.position.z - Math.cos(h) * back, lift: 0, yaw: h + 2.7, pitch: 0.55 + Math.min(0.25, dist / 100), dist });
    window.__saved = null;
    window.__capture(`${name}-${dist}m`);
    await wait(() => window.__saved);
  }
}

/** The rover beside the rock of mission 3, with the arm at each stage of its work (0..1). Start with ?mission=storm. */
export async function armStages(mmc, name, stages = [0, 0.05, 0.1, 0.16, 0.24, 0.6], view = {}) {
  const { reachRock } = await import('../sim/arm.js'), { mission, sim, rocks, explorer } = mmc, { goal, landing } = mission;
  const h = Math.atan2(goal.x - landing.x, goal.z - landing.z);
  sim.place(goal.x, goal.z, h);
  const { gap, at: spot, normal } = reachRock(rocks, goal.rock, goal.x, goal.z, h), work = { at: spot, normal, done: 0 };
  mission.sequencer = { work, step: () => false };
  for (const [i, done] of stages.entries()) {
    work.done = done;
    for (let k = 0; k < (done > 0.3 && done < 0.8 ? 50 : 1); k++) mmc.advance(0.03);
    explorer.set({ x: goal.x + Math.sin(h) * 1.5, z: goal.z + Math.cos(h) * 1.5, lift: 0.8, yaw: h + 1.75, pitch: 0.1, dist: 5, ...view, ...(view.turn ? { yaw: h + view.turn } : {}) });
    window.__saved = null;
    window.__capture(`${name}-${i}`);
    await wait(() => window.__saved);
  }
  return gap;
}

/** Mission 3 frozen at an hour of a sol, storm included. engulf: 0..1, the last page. */
export function inStorm(mmc, sol, hour, engulf = 0) {
  Object.defineProperty(mmc.mission, 'storm', { get: () => stormAt(sol, hour, engulf), configurable: true });
  at(mmc, hour);
  mmc.advance(0);
  return mmc.mission.storm;
}
