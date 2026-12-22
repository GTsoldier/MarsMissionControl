// Checks of the rover's vision, from the console:
//   const v = await import('/src/debug/visionBench.js'); await v.accuracy(__mmc)
import { Knowledge } from '../sim/knowledge.js';
import { planRoute } from '../sim/route.js';
import { trial } from './planBench.js';

/** The hazard map got from the last pictures of the mission against the true ground, within `radius` metres of the rover. */
export async function accuracy({ mission, knowledge, field, rocks, sim }, radius = 45) {
  await Promise.all(mission.album.map((p) => p.shot?.ready));
  const { x: cx, z: cz } = sim.state.position, truth = new Knowledge(field, rocks);
  truth.reveal(cx, cz, radius);
  const worst = (k, x, z) => { // the map is one metre coarse: a rock may land in the cell beside
    let r = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) r = Math.max(r, k.risk(x + a, z + b) ?? 0);
    return r;
  };
  const out = { cells: 0, seen: 0, dangers: 0, found: 0, alarms: 0, falseAlarms: 0, meanError: 0, tallRocks: 0, tallFound: 0 };
  for (let z = Math.floor(cz - radius) + 0.5; z < cz + radius; z++) {
    for (let x = Math.floor(cx - radius) + 0.5; x < cx + radius; x++) {
      const real = truth.risk(x, z), map = knowledge.risk(x, z);
      if (real === null || Math.hypot(x - cx, z - cz) < 4) continue;
      out.cells++;
      if (map === null) continue;
      out.seen++;
      out.meanError += Math.abs(real - map);
      if (real > 0.6) { out.dangers++; if (worst(knowledge, x, z) > 0.35) out.found++; }
      if (map > 0.6) { out.alarms++; if (worst(truth, x, z) < 0.35) out.falseAlarms++; }
    }
  }
  for (const r of rocks.userData.near(cx, cz, radius, 0.3)) {
    if (!knowledge.known(r.x, r.z) || r.top < 0.2) continue;
    out.tallRocks++;
    if (worst(knowledge, r.x, r.z) > 0.35) out.tallFound++;
  }
  out.meanError = +(out.meanError / out.seen).toFixed(3);
  return out;
}

/** Saves the pictures of the album in shots/ (development server only). */
export async function savePhotos({ mission }, prefix) {
  const names = [];
  for (const [i, p] of mission.album.entries()) {
    const shot = await p.shot.ready, body = await (await fetch(shot.url)).blob();
    names.push(`${prefix}-${i}-${p.kind}${shot.side ? `-${shot.side}` : ''}`);
    await fetch(`/__shot?name=${names[i]}`, { method: 'POST', body });
  }
  return names;
}

/** The first part of a way, up to where the pictures stop (three metres unseen in a row); at least 10 m, to get on. */
function seenPart(knowledge, from, points) {
  const out = [];
  let last = from, gone = 0, blind = 0;
  for (const p of points) {
    const d = Math.hypot(p.x - last.x, p.z - last.z);
    for (let s = 1; s <= d; s++) {
      const x = last.x + ((p.x - last.x) * s) / d, z = last.z + ((p.z - last.z) * s) / d;
      blind = knowledge.known(x, z) ? 0 : blind + 1;
      if (blind >= 3 && gone + s >= 10) return [...out, { x, z }];
    }
    gone += d;
    out.push(p);
    last = p;
  }
  return out;
}

/**
 * Does seeing change the outcome? From places all over the map to a destination: straight ahead knowing only the orbital
 * map, then along the suggested way after the pictures, by hand (visual) and by the rover (auto), all in one sol; then
 * `steps`, as the game is meant to be played: drive only as far as the pictures reach, look again, plan again, one sol
 * each time; `control` has the same sols and the same planner, but no pictures. modes: which of the first four to run. stage: destinations chosen
 * as the mission does (1, 2); without it, a point `distance` metres away in any direction. About a minute per place: split
 * the places over a few tabs (first, count) and follow window.__places.
 */
export async function decisions(mmc, { first = 0, count = 5, of = 20, distance = 40, stage, pickGoal, sols = 4, modes = ['straight', 'blind', 'suggested', 'auto'] } = {}) {
  const { sim, cameras, knowledge, route, world, field, rocks } = mmc, out = (window.__places = []);
  const arrived = { straight: 0, blind: 0, suggested: 0, auto: 0, steps: 0, control: 0 }, promised = { ...arrived }, wear = { ...arrived };
  for (let i = first; i < first + count; i++) {
    const a = i * 2.4, r = 120 + 640 * Math.sqrt((i + 0.5) / of), start = { x: Math.cos(a) * r, z: Math.sin(a) * r, heading: i };
    const goal = stage === undefined ? { x: start.x + Math.sin(i * 1.7) * distance, z: start.z + Math.cos(i * 1.7) * distance } : pickGoal(world, start, [], stage);
    await new Promise((done) => { setTimeout(done); });
    knowledge.clear();
    const show = (key, points, mode) => {
      const t = trial(mmc, points.map((p) => ({ type: 'drive', mode, x: p.x, z: p.z })), start), p = sim.state.position;
      const there = Math.hypot(p.x - goal.x, p.z - goal.z) < 6;
      if (there) arrived[key]++;
      if (t.forecast === 'done') promised[key]++;
      wear[key] = +(wear[key] + t.wear[1] / count).toFixed(3);
      return `${key}: ${t.forecast} -> ${there ? 'arriva' : t.result} (${t.tilt[1]} gradi, ${t.metres[1]} m, ruote ${t.wear[1]}${there ? '' : `, ${knowledge.known(p.x, p.z) ? 'noto' : 'ignoto'}, sabbia ${field.surface.sand.bilinear(p.x, p.z).toFixed(2)}, rischio ${(knowledge.risk(p.x, p.z) ?? 0).toFixed(2)}`})`;
    };
    const lines = [], ask = (key, points, mode) => { if (modes.includes(key)) lines.push(show(key, points, mode)); };
    ask('straight', [goal], 'visual');
    ask('blind', [goal], 'blind');
    const look = async (from) => {
      sim.place(from.x, from.z, from.heading);
      for (let k = 0; k < 60; k++) sim.step();
      const info = { sol: 0, hour: 12 }, shots = [cameras.shoot('navcam', info), cameras.shoot('panorama', info), ...cameras.hazcams(info)];
      cameras.tick(Infinity);
      knowledge.reveal(from.x, from.z, 3);
      for (const s of shots) { knowledge.merge((await s.ready).scan); URL.revokeObjectURL(s.url); }
    };
    await look(start);
    const way = route(start, goal), length = Math.hypot(goal.x - start.x, goal.z - start.z);
    ask('suggested', way.points, 'visual');
    ask('auto', [goal], 'auto');
    // Sol after sol.
    const several = async (key, next) => {
      let at = { ...start }, done = false;
      const log = [];
      for (let n = 0; n < sols && !done; n++) {
        const points = await next(at, n);
        const t = trial(mmc, points.map((p) => ({ type: 'drive', mode: 'visual', x: p.x, z: p.z })), at), p = sim.state.position;
        done = Math.hypot(p.x - goal.x, p.z - goal.z) < 6;
        log.push(`${t.metres[1]} m ${done ? 'arriva' : t.result}`);
        wear[key] = +(wear[key] + t.wear[1] / count).toFixed(3);
        at = { x: p.x, z: p.z, heading: sim.state.heading };
        await new Promise((go) => { setTimeout(go); });
        if (['rolled', 'stuck'].includes(t.result)) break;
      }
      if (done) arrived[key]++;
      lines.push(`${key}: ${log.join(', ')}`);
    };
    await several('steps', async (at, n) => {
      if (n) await look(at);
      return seenPart(knowledge, at, route(at, goal).points);
    });
    const felt = new Knowledge(field, rocks);
    await several('control', (at) => {
      felt.reveal(at.x, at.z, 3);
      return planRoute({ field, rocks, knowledge: felt }, at, goal).points;
    });
    out.push(`#${i} ${length.toFixed(0)} m, trappola ${goal.trap ?? '-'}${goal.deep ? ' (anche dall’orbita)' : ''}, giro +${((way.length / length - 1) * 100).toFixed(0)} %, rischio ${way.risk.toFixed(2)}\n  ${lines.join('\n  ')}`);
  }
  return { count, arrived, promised, wear, out: out.join('\n') };
}
