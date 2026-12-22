// Dev only: the same pictures of rover and tracks every time, to compare two versions of a material.
//   const l = await import('/src/debug/lookBench.js'); l.at(__mmc, 9); l.wander(__mmc); await l.views(__mmc, 'before')  ->  shots/before-*.png
// Reload the page afterwards: it drives the rover around.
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
