// Dev only: mission 3 on paper. Plays sequences of plans on the forecast, one list of commands per sol, with everything known.
//   const s = await import('/src/debug/stormBench.js'); s.strategies(__mmc)
import { copySystems, createSystems, level, newSol, sleepUntil, CAPACITY, SAFE_LEVEL } from '../sim/systems.js';

export const drive = (p, mode = 'visual') => ({ type: 'drive', mode, x: p.x, z: p.z });
export const S = { type: 'sample' }, R = { type: 'relay' }, N = { type: 'photo', kind: 'navcam' }, P = { type: 'photo', kind: 'panorama' };
export const W = (minutes) => ({ type: 'wait', minutes });

/** One line per sol: problem, battery at 8 and at 17, hour of the last command, metres left, memory in the evening, notes. */
export function onPaper({ mission, forecaster }, plans) {
  const { landing, goal } = mission, out = [];
  let s = createSystems(1), at = landing;
  for (const commands of plans) {
    if (s.sol > mission.def.sols) break;
    const f = forecaster.run(commands, at, s, goal.rock), safe = f.dusk < SAFE_LEVEL, n = safe ? 2 : 1;
    out.push([`sol ${s.sol}`, f.problem?.reason ?? 'ok', `${Math.round(level(s) * 100)}→${Math.round(f.dusk * 100)}%`, f.finish.toFixed(1), `${Math.hypot(goal.x - f.end.x, goal.z - f.end.z).toFixed(1)} m`,
      f.memory.map((k) => `${k.kind[0]}${Math.round(k.sent)}/${k.size}`).join(' '), f.results.map((r) => r.note).filter(Boolean).join(), safe ? 'SAFE' : ''].join(' | '));
    if (f.memory.some((k) => k.kind === 'sample' && k.sent >= k.size)) { out.push(`campione a Terra al sol ${s.sol}`); break; }
    const sol = s.sol + n;
    s = { ...copySystems(s), battery: f.dusk * CAPACITY, hour: 17, memory: f.memory.filter((k) => k.sent < k.size).map((k) => ({ ...k })), sampled: f.sampled };
    sleepUntil(s, 8 + 24 * n);
    newSol(s, sol);
    at = f.end;
  }
  return out;
}

export function strategies(mmc) {
  const { mission, knowledge, route } = mmc, { landing: a, goal } = mission;
  knowledge.reveal((a.x + goal.x) / 2, (a.z + goal.z) / 2, 95);
  const part = (t) => ({ x: a.x + (goal.x - a.x) * t, z: a.z + (goal.z - a.z) * t }), way = route(a, goal).points.map((p) => drive(p));
  const list = {
    'dritto, poi campione': [[drive(goal), R], [S, R, R]],
    'percorso sicuro, poi campione': [[...way, R], [S, R, R]],
    'con navcam': [[drive(goal), N, R], [S, R, R]],
    'con panorama': [[drive(goal), P, R], [S, R, R]],
    'con panorama, tutti i passaggi': [[drive(goal), P, R, R], [S, R, R]],
    'panorama anche al campione': [[drive(goal), N, R, R], [S, P, R, R], [R, R]],
    'panorama prima del campione': [[drive(goal), R], [P, S, R, R], [R, R]],
    'tutto il primo sol': [[drive(goal), S, R], [R, R], [R, R]],
    'tutto il primo sol, cieca': [[drive(goal, 'blind'), S, R, R], [drive(goal), S, R, R], [R, R]],
    'metà e metà': [[drive(part(0.55)), N, R], [drive(goal), S, R], [R, R]],
    'metà e metà, passaggio presto': [[drive(part(0.7)), N, R], [drive(goal), S, R, R], [R, R]],
    'campione al sol 3': [[drive(part(0.55)), R], [drive(goal), R], [S, R, R]],
    'campione al sol 3 con foto': [[drive(part(0.55)), P, R], [drive(goal), P, R], [S, R, R]],
  };
  return Object.entries(list).map(([name, plans]) => [name, ...onPaper(mmc, plans).map((l) => `   ${l}`)].join('\n')).join('\n');
}
