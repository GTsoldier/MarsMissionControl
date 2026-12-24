// Dev only: the rover from close up, always the same pictures, to compare two versions of its materials and light.
//   http://localhost:5173/?adaptive=0&fps=0   const r = await import('/src/debug/roverLook.js'); await r.shots(__mmc, 'before')  ->  shots/before-*.png
// Reload the page afterwards.
import { at, wander } from './lookBench.js';

/** hour, angle from the nose, height angle, distance, height of the point looked at, and how far ahead of the centre it is. */
export const VIEWS = {
  whole: [15.6, 0.75, 0.16, 5.6, 0.95, 0],
  side: [12, 1.5, 0.1, 4.6, 0.9, 0],
  deck: [14.5, 0.9, 0.62, 3.2, 1.1, 0.2],
  head: [15.6, 0.5, 0.05, 2.5, 2.0, 0.75],
  wheel: [15.6, 1.2, 0.14, 2.5, 0.35, 0.95],
  power: [14, 2.6, 0.3, 3.1, 1.1, -1],
  shade: [16.2, 3.9, 0.12, 4.4, 0.9, 0],
  dusk: [17.1, 1.9, 0.02, 6, 1.1, 0],
};

export async function shots(mmc, name, only = Object.keys(VIEWS)) {
  const { explorer, sim, renderer, camera, mission } = mmc;
  renderer.setAnimationLoop(null);
  document.getElementById('ui').style.visibility = 'hidden';
  renderer.setPixelRatio(1);
  renderer.setSize(1920, 1080, false);
  camera.aspect = 16 / 9;
  camera.updateProjectionMatrix();
  if (!mmc.wandered) { mission.step = () => false; wander(mmc, 12); mmc.wandered = true; }
  for (const key of only) {
    const [hour, turn, pitch, dist, lift, ahead] = VIEWS[key], h = sim.state.heading;
    at(mmc, hour);
    explorer.set({ x: sim.at.x + Math.sin(h) * ahead, z: sim.at.z + Math.cos(h) * ahead, lift, yaw: h + turn, pitch, dist });
    window.__saved = null;
    window.__capture(`${name}-${key}`);
    while (!window.__saved) await new Promise((r) => { setTimeout(r, 60); });
  }
}
