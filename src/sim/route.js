// The safest reasonable way between two points: A* on the hazard map. Where no picture has been taken it falls back to
// the orbital map (slopes and big boulders), and pays for what may be hidden there. Used by the suggested path and by
// the autonomous drive, which then steers around what it meets.
import { ROCK_LIMIT, berth } from './rockHits.js';
import { hazard } from './scan.js';
import { Knowledge, ORBITAL_ROCK } from './knowledge.js';

const SIGHT = 10; // metres the autonomous drive sees around itself
const MARGIN = 35; // metres around start and goal to look for a way
const UNKNOWN = 3.5; // extra cost of a metre never photographed: what it hides on average, measured on the whole map
const BERTH = 0.8; // metres added to what stops the rover: it does not follow the line exactly, and a cell is a metre wide
const CLEARANCE = 1.35; // metres from the middle of the rover to the outside of the wheels
const NO_GO = 0.75; // risk that is crossed only when there is no other way
const price = (risk, known) => 1 + 10 * risk * risk + (risk > NO_GO ? 40 : 0) + (known ? 0 : UNKNOWN);

/** Costs of the ground around a trip, one cell per metre. */
function costMap({ field, rocks, knowledge }, from, to) {
  const limit = field.size / 2 - 3, lo = (a, b) => Math.floor(Math.max(-limit, Math.min(a, b) - MARGIN)), hi = (a, b) => Math.ceil(Math.min(limit, Math.max(a, b) + MARGIN));
  const x0 = lo(from.x, to.x), z0 = lo(from.z, to.z), nx = hi(from.x, to.x) - x0, nz = hi(from.z, to.z) - z0;
  const raw = new Float32Array(nx * nz), known = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = x0 + i + 0.5, z = z0 + j + 0.5, r = knowledge.risk(x, z), k = j * nx + i;
      const gx = (field.coarseAt(x + 1.5, z) - field.coarseAt(x - 1.5, z)) / 3, gz = (field.coarseAt(x, z + 1.5) - field.coarseAt(x, z - 1.5)) / 3;
      raw[k] = Math.max(r ?? 0, hazard(Math.hypot(gx, gz), 0, 0)); // a picture adds to the orbital map, never takes away
      known[k] = r === null ? 0 : 1;
    }
  }
  // Boulders seen from orbit, and the rocks in the pictures that would stop the rover.
  const stops = [], cx = x0 + nx / 2, cz = z0 + nz / 2;
  for (const r of rocks ? rocks.userData.near(cx, cz, Math.hypot(nx, nz) / 2, 0.28) : []) {
    if (!knowledge.sees(r) || (r.size < ORBITAL_ROCK && r.top < ROCK_LIMIT * 0.85)) continue;
    if (r.top > ROCK_LIMIT * 0.85) stops.push(r);
    const reach = r.size + 0.3;
    for (let j = Math.max(0, Math.floor(r.z - reach - z0)); j <= Math.min(nz - 1, r.z + reach - z0); j++) {
      for (let i = Math.max(0, Math.floor(r.x - reach - x0)); i <= Math.min(nx - 1, r.x + reach - x0); i++) {
        if (Math.hypot(x0 + i + 0.5 - r.x, z0 + j + 0.5 - r.z) < reach) raw[j * nx + i] = 1;
      }
    }
  }
  // The rover is wide: a cell is as bad as the worst one under it.
  const cost = new Float32Array(nx * nz), risk = new Float32Array(nx * nz), span = Math.ceil(CLEARANCE);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      let worst = 0;
      for (let b = Math.max(0, j - span); b <= Math.min(nz - 1, j + span); b++) {
        for (let a = Math.max(0, i - span); a <= Math.min(nx - 1, i + span); a++) {
          if (Math.hypot(a - i, b - j) <= CLEARANCE + 0.1) worst = Math.max(worst, raw[b * nx + a]);
        }
      }
      const k = j * nx + i;
      risk[k] = worst;
      cost[k] = price(worst, known[k]);
    }
  }
  for (const r of stops) {
    const reach = berth(r) + BERTH;
    for (let j = Math.max(0, Math.floor(r.z - reach - z0)); j <= Math.min(nz - 1, r.z + reach - z0); j++) {
      for (let i = Math.max(0, Math.floor(r.x - reach - x0)); i <= Math.min(nx - 1, r.x + reach - x0); i++) {
        const k = j * nx + i;
        if (Math.hypot(x0 + i + 0.5 - r.x, z0 + j + 0.5 - r.z) < reach) { risk[k] = 1; cost[k] = price(1, known[k]); }
      }
    }
  }
  const cell = (x, z) => Math.min(nz - 1, Math.max(0, Math.floor(z - z0))) * nx + Math.min(nx - 1, Math.max(0, Math.floor(x - x0)));
  return { x0, z0, nx, nz, cost, risk, cell };
}

function search({ nx, nz, cost }, start, goal) {
  const best = new Float32Array(nx * nz).fill(Infinity), parent = new Int32Array(nx * nz).fill(-1), closed = new Uint8Array(nx * nz);
  const gi = goal % nx, gj = (goal / nx) | 0;
  // Binary heap of [priority, cell].
  const heap = [];
  const push = (p, k) => {
    let i = heap.length;
    heap.push([p, k]);
    while (i) { const up = (i - 1) >> 1; if (heap[up][0] <= p) break; heap[i] = heap[up]; i = up; }
    heap[i] = [p, k];
  };
  const pop = () => {
    const top = heap[0], last = heap.pop(), n = heap.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && heap[c + 1][0] < heap[c][0]) c++;
        if (heap[c][0] >= last[0]) break;
        heap[i] = heap[c]; i = c;
      }
      heap[i] = last;
    }
    return top[1];
  };
  best[start] = 0;
  push(0, start);
  while (heap.length) {
    const k = pop();
    if (k === goal) break;
    if (closed[k]) continue;
    closed[k] = 1;
    const i = k % nx, j = (k / nx) | 0;
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        const a = i + di, b = j + dj;
        if ((!di && !dj) || a < 0 || b < 0 || a >= nx || b >= nz) continue;
        const q = b * nx + a, g = best[k] + (di && dj ? Math.SQRT2 : 1) * (cost[k] + cost[q]) * 0.5;
        if (g >= best[q]) continue;
        best[q] = g; parent[q] = k;
        push(g + Math.hypot(a - gi, b - gj), q);
      }
    }
  }
  const cells = [];
  for (let k = goal; k >= 0; k = parent[k]) cells.push(k);
  return cells.reverse();
}

/** Cost and worst risk of going straight from a to b. */
function straight(map, a, b) {
  const d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(d / 0.5));
  let sum = 0, worst = 0;
  for (let i = 0; i <= n; i++) {
    const k = map.cell(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n);
    sum += map.cost[k];
    worst = Math.max(worst, map.risk[k]);
  }
  return { cost: (sum / (n + 1)) * d, worst };
}

/**
 * Way from `from` to `to` ({ x, z }): { points, risk, length }. points: the turning points, `to` included, about
 * maxPoints at most (more only if fewer would cross a rock). risk: the worst risk met away from both ends, 0..1.
 */
export function planRoute(world, from, to, maxPoints = 6) {
  const map = costMap(world, from, to);
  const cells = search(map, map.cell(from.x, from.z), map.cell(to.x, to.z));
  const line = cells.map((k) => ({ x: map.x0 + (k % map.nx) + 0.5, z: map.z0 + ((k / map.nx) | 0) + 0.5 }));
  line[0] = { x: from.x, z: from.z };
  if (line.length > 1) line[line.length - 1] = { x: to.x, z: to.z }; else line.push({ x: to.x, z: to.z });
  // Cost up to each point, to know what a shortcut saves or adds.
  const so = [0], bad = [0]; // bad: no-go steps so far, that the way itself could not avoid
  for (let i = 1; i < line.length; i++) {
    const step = straight(map, line[i - 1], line[i]);
    so.push(so[i - 1] + step.cost);
    bad.push(bad[i - 1] + (step.worst > NO_GO));
  }
  const spoils = (i, j, slack) => { // a shortcut that costs too much, or crosses what the way went around
    const cut = straight(map, line[i], line[j]);
    return cut.cost > (so[j] - so[i]) * slack + 0.5 || (cut.worst > NO_GO && bad[j] === bad[i]);
  };
  let points = line;
  for (let slack = 1.03; slack < 4; slack *= 1.15) {
    points = [];
    for (let i = 0; i < line.length - 1;) {
      let j = line.length - 1;
      while (j > i + 1 && spoils(i, j, slack)) j--;
      points.push(line[j]);
      i = j;
    }
    if (points.length <= maxPoints) break;
  }
  let length = 0, risk = 0, last = line[0];
  for (const p of points) {
    length += Math.hypot(p.x - last.x, p.z - last.z);
    const n = Math.ceil(Math.hypot(p.x - last.x, p.z - last.z));
    for (let i = 0; i <= n; i++) {
      const x = last.x + ((p.x - last.x) * i) / Math.max(n, 1), z = last.z + ((p.z - last.z) * i) / Math.max(n, 1);
      if (Math.hypot(x - from.x, z - from.z) > 3 && Math.hypot(x - to.x, z - to.z) > 3) risk = Math.max(risk, map.risk[map.cell(x, z)]);
    }
    last = p;
  }
  return { points, length, risk };
}

/**
 * What the autonomous drive knows while it goes: the map it left with, plus what it sees around itself. Returns
 * route(from, to), which looks around first.
 */
export function createPilot({ field, rocks, knowledge }) {
  const own = new Knowledge(field, rocks);
  own.cells.set(knowledge.cells);
  return (from, to) => {
    own.reveal(from.x, from.z, SIGHT);
    return planRoute({ field, rocks, knowledge: own }, from, to);
  };
}

/** The same, remembering the last few answers: the plan asks again and again for the same trip. */
export function createRouter(world) {
  const memory = new Map();
  return (from, to) => {
    const key = [from.x, from.z, to.x, to.z].map((v) => v.toFixed(1)).join() + world.knowledge.version;
    if (!memory.has(key)) {
      if (memory.size > 40) memory.clear();
      memory.set(key, planRoute(world, from, to));
    }
    return memory.get(key);
  };
}
