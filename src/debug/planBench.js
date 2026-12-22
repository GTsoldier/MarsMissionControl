// Dev only: runs command sequences without the interface and compares the forecast with what happens. From the console:
//   const p = await import('/src/debug/planBench.js'); p.toGoal(__mmc); p.scatter(__mmc)
import { Sequencer } from '../sim/commands.js';

const f = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

/** Runs commands from a pose; one line with forecast against reality. onStep(sim) after every physics step. */
export function trial({ sim, rocks, forecaster }, commands, start, onStep) {
  sim.place(start.x, start.z, start.heading);
  const t0 = performance.now();
  const g = forecaster.run(commands, start), took = performance.now() - t0;
  const q = new Sequencer(sim, rocks, commands), t1 = performance.now();
  let steps = 0;
  while (q.step() && steps++ < 2e6) onStep?.(sim);
  const p = sim.state.position, last = commands.findLast((c) => c.type === 'drive');
  return {
    result: q.failure?.reason ?? 'done', forecast: g.problem?.reason ?? 'done',
    miss: f(Math.hypot(p.x - g.end.x, p.z - g.end.z)), short: last ? f(Math.hypot(p.x - last.x, p.z - last.z)) : 0,
    minutes: [f(g.duration / 60), f(q.time / 60)], metres: [f(g.travelled), f(q.travelled)],
    tilt: [f(g.maxTilt), f(Math.max(...q.log.map((l) => l.maxTilt)))], slip: [f(g.maxSlip, 2), f(Math.max(...q.log.map((l) => l.maxSlip)), 2)],
    ms: [f(took), f(performance.now() - t1, 0)],
  };
}
const line = (name, r) => `${name}: ${JSON.stringify(r)}`;

/** Straight to the mission's destination, in the three modes. */
export function toGoal(mmc) {
  const { landing, goal } = mmc.mission;
  return ['blind', 'visual', 'auto'].map((mode) => line(mode, trial(mmc, [{ type: 'drive', mode, x: goal.x, z: goal.z }], landing))).join('\n');
}

/** 40 m drives from places all over the map, ground fully known or not at all. */
export async function scatter(mmc, { count = 12, known = true, mode = 'visual', distance = 40 } = {}) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const a = i * 2.4, r = 120 + 640 * Math.sqrt((i + 0.5) / count), x = Math.cos(a) * r, z = Math.sin(a) * r, heading = i;
    await new Promise((r) => { setTimeout(r); }); // keep the page alive
    if (known) mmc.knowledge.reveal(x, z, distance + 20);
    out.push(line(`${mode} ${f(x, 0)},${f(z, 0)}`, trial(mmc, [{ type: 'drive', mode, x: x + Math.sin(i) * distance, z: z + Math.cos(i) * distance }], { x, z, heading })));
  }
  return out.join('\n');
}

/** Every kind of command in one sequence. */
export function mixed(mmc) {
  const { x, z, heading } = mmc.mission.landing;
  const at = (d, side) => ({ x: x + Math.sin(heading) * d + Math.cos(heading) * side, z: z + Math.cos(heading) * d - Math.sin(heading) * side });
  return line('mixed', trial(mmc, [
    { type: 'drive', mode: 'visual', ...at(8, 1) }, { type: 'turn', angle: Math.PI / 2 }, { type: 'wait', minutes: 30 }, { type: 'drive', mode: 'blind', ...at(4, 0) },
  ], mmc.mission.landing));
}
