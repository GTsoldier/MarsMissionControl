// Dev only: runs command sequences without the interface and compares the forecast with what happens. From the console:
//   const p = await import('/src/debug/planBench.js'); p.toGoal(__mmc); p.scatter(__mmc)
import { Sequencer } from '../sim/commands.js';
import { DAY_END } from '../sim/sol.js';
import { CAPACITY, SAFE_LEVEL, createSystems, level, newSol, sleepUntil } from '../sim/systems.js';

const f = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

/** Runs commands from a pose; one line with forecast against reality. onStep(sim) after every physics step. */
export function trial({ sim, rocks, forecaster, mission }, commands, start, onStep) {
  sim.place(start.x, start.z, start.heading);
  const t0 = performance.now();
  const systems = createSystems(1), g = forecaster.run(commands, start, systems), took = performance.now() - t0;
  const q = new Sequencer(sim, rocks, commands, systems, { route: mission.pilot() }), t1 = performance.now();
  let steps = 0;
  while (q.step() && steps++ < 2e6) onStep?.(sim);
  const ended = systems.hour;
  if (systems.hour < DAY_END) sleepUntil(systems, DAY_END); // the forecast's battery is at the end of the day too
  const p = sim.state.position, last = commands.findLast((c) => c.type === 'drive');
  return {
    result: q.failure?.reason ?? 'done', forecast: g.problem?.reason ?? 'done',
    miss: f(Math.hypot(p.x - g.end.x, p.z - g.end.z)), short: last ? f(Math.hypot(p.x - last.x, p.z - last.z)) : 0,
    minutes: [f(g.duration / 60), f(q.time / 60)], metres: [f(g.travelled), f(q.travelled)],
    tilt: [f(g.maxTilt), f(Math.max(...q.log.map((l) => l.maxTilt)))], slip: [f(g.maxSlip, 2), f(Math.max(...q.log.map((l) => l.maxSlip)), 2)],
    wear: [f(g.wear, 3), f(systems.wear, 3)],
    battery: [f(g.dusk, 3), f(level(systems), 3)], clock: [f(g.finish, 2), f(ended, 2)],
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

/**
 * Energy balance on paper: several sols in a row with one strategy, forecast only. Each sol: wait until `leave`, drive
 * `reach` metres toward the goal (or all the way), `photo`, `relay`. Returns battery at 8:00, at 17:00 and what was done.
 */
export function balance({ mission, forecaster, knowledge, world }, { mode = 'visual', leave = 8, reach = Infinity, photo = 'panorama', relay = true, sols = 3 } = {}, pickGoal) {
  const s = createSystems(1), visited = [];
  let at = { ...mission.landing }, goal = pickGoal(world, at, visited, 0);
  const out = [];
  for (let n = 1; n <= sols; n++) {
    knowledge.reveal(at.x, at.z, 30);
    const d = Math.hypot(goal.x - at.x, goal.z - at.z), t = Math.min(1, reach / d), commands = [];
    if (leave > 8) commands.push({ type: 'wait', minutes: (leave - 8) * 60 });
    commands.push({ type: 'drive', mode, x: at.x + (goal.x - at.x) * t, z: at.z + (goal.z - at.z) * t });
    if (photo) commands.push({ type: 'photo', kind: photo });
    if (relay) commands.push({ type: 'relay' });
    const start = level(s), g = forecaster.run(commands, at, s);
    at = { x: g.end.x, z: g.end.z, heading: g.end.heading };
    const there = Math.hypot(goal.x - at.x, goal.z - at.z) < 6;
    out.push(`sol ${n}: ${f(start * 100, 0)}% -> ${f(g.dusk * 100, 0)}% ${f(d, 0)} m, fatti ${f(g.travelled, 0)}${there ? ' arrivato' : ''}${g.problem ? ` [${g.problem.reason}]` : ''} fine ${f(g.finish, 1)}`);
    const safe = g.dusk < SAFE_LEVEL;
    s.battery = g.dusk * CAPACITY; s.hour = 17; s.memory = g.memory.filter((p) => p.sent < p.size);
    sleepUntil(s, 32 + (safe ? 24 : 0));
    if (safe) { out.push('  safe mode'); n++; }
    newSol(s, n + 1);
    if (there) { visited.push(goal); goal = pickGoal(world, at, visited, visited.length); }
  }
  return `${mode} da ${leave}${reach < 1e9 ? ` ${reach} m` : ''}\n  ${out.join('\n  ')}`;
}
