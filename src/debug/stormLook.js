// Dev only: the front of the storm at five moments, always from the same place. Start with ?mission=storm&fps=0&adaptive=0.
//   const l = await import('/src/debug/stormLook.js'); await l.front(__mmc, 'storm')  ->  shots/storm-a.png ... e
import { inStorm } from './lookBench.js';

export const MOMENTS = { a: [2, 12, 0], b: [3, 10, 0], c: [3, 15.5, 0], d: [3, 17.1, 0], e: [3, 17.1, 0.25] };
export async function front(mmc, name, only = Object.keys(MOMENTS)) {
  for (const key of only) {
    const s = inStorm(mmc, ...MOMENTS[key]), { x, z } = mmc.sim.at;
    mmc.explorer.set({ x: x + 2, z, yaw: 0.55, pitch: -0.02, dist: 12, lift: 1.6 });
    for (let i = 0; i < 3; i++) mmc.advance(0.05);
    window.__saved = null;
    window.__capture(`${name}-${key}`);
    while (!window.__saved) await new Promise((r) => { setTimeout(r, 60); });
    console.info(key, s.distance);
  }
}
