// Dev only: physics checks on ideal ground (planes, steps), run from the console or a test page:
//   (await import('/src/debug/simBench.js')).slopes()
import { RoverSim, initPhysics } from '../sim/roverSim.js';

const f = (x) => Math.round(x * 1000) / 1000;
export const line = (s) => {
  const t = s.state;
  return `${t.status} y ${f(t.position.y)} pitch ${f(t.pitch)} roll ${f(t.roll)} v ${f(t.speed)} slip ${f(t.slip)} sink ${f(t.sink)} odo ${f(t.odometer)} loads ${s.wheels.map((w) => Math.round(w.load)).join('/')}`;
};
/** Uniform ground: slope in degrees along 'z' (ahead) or 'x' (sideways), sand 0..1. */
export const plane = (slope, sand = 0, axis = 'z') => ({
  size: 2000,
  heightAt: (x, z) => (axis === 'z' ? z : x) * Math.tan((slope * Math.PI) / 180),
  surface: { sand: { bilinear: () => sand } },
});
export const run = (s, seconds) => { for (let i = 0; i < seconds * 60; i++) s.step(); };

function trial(field, command, seconds) {
  const s = new RoverSim(field, null);
  s.place(0, 0, 0);
  const x = s.state.position.x;
  s.drive(command);
  run(s, seconds);
  const out = `${line(s)} drift ${f(s.state.position.x - x)}`;
  s.dispose();
  return out;
}

export async function slopes() {
  await initPhysics();
  const out = [];
  const s = new RoverSim(plane(0), null);
  s.place(0, 0, 0, { drop: 0.3 });
  for (let i = 0; i < 600 && !s.parked; i++) { s.step(); if (i % 60 === 0) out.push(line(s)); }
  out.push(`settled in ${f(s.time)} s: ${line(s)}`);
  const t = performance.now();
  s.drive({ speed: 1 }); run(s, 30);
  out.push(`flat, 30 s: ${line(s)}; ${f((performance.now() - t) / 1800)} ms per step`);
  s.dispose();
  for (const [slope, sand] of [[10, 0], [20, 0], [25, 0], [29, 0], [32, 0], [36, 0], [-20, 0], [-29, 0], [5, 1], [8, 1], [10, 1], [12, 1], [15, 1]]) out.push(`up ${slope} sand ${sand}: ${trial(plane(slope, sand), { speed: 1 }, 60)}`);
  for (const a of [15, 25, 29, 31, 33]) out.push(`side ${a}: ${trial(plane(a, 0, 'x'), { speed: 1 }, 20)}`);
  return out.join('\n');
}

/** Dropped level on a slope: it must tilt and settle, never gain energy. */
export async function drop(slope = 10, seconds = 3) {
  await initPhysics();
  const s = new RoverSim(plane(slope), null), out = [];
  s.place(0, 0, 0, { drop: 0.01, level: true });
  for (let i = 0; i < seconds * 60 && !s.rolled; i++) { s.step(); if (i % 6 === 0) out.push(`${line(s)} links ${s.links.map(f)}`); }
  s.dispose();
  return out.join('\n');
}

/** Five hard places of the real map: { name: { x, z, heading } }. */
export function hardSpots(field, rocks) {
  const slopeAt = (x, z, d = 3) => [
    (field.heightAt(x + d, z) - field.heightAt(x - d, z)) / (2 * d), (field.heightAt(x, z + d) - field.heightAt(x, z - d)) / (2 * d),
  ];
  const best = {};
  const offer = (name, score, spot) => { if (score > (best[name]?.score ?? 0)) best[name] = { score, ...spot }; };
  for (let x = -900; x <= 900; x += 6) {
    for (let z = -900; z <= 900; z += 6) {
      const [sx, sz] = slopeAt(x, z), angle = (Math.atan(Math.hypot(sx, sz)) * 180) / Math.PI;
      const sand = field.surface.sand.bilinear(x, z), uphill = Math.atan2(sx, sz);
      const near = (target, width) => Math.exp(-(((angle - target) / width) ** 2));
      const spot = { x, z, angle, sand };
      if (sand > 0.6) offer('sand climb', sand ** 4 * near(9, 3), { ...spot, heading: uphill });
      if (sand < 0.2) offer('firm climb', near(27, 2), { ...spot, heading: uphill });
      if (sand < 0.3) offer('steep traverse', near(31, 2), { ...spot, heading: uphill + Math.PI / 2 });
      if (sand < 0.5) offer('steep descent', near(24, 2), { ...spot, heading: uphill + Math.PI });
    }
  }
  for (let x = -900; x <= 900; x += 30) {
    for (let z = -900; z <= 900; z += 30) {
      const list = rocks.userData.near(x, z, 8, 0.25), size = list.reduce((a, r) => a + Math.min(r.size, 0.7), 0);
      const [sx, sz] = slopeAt(x, z);
      if (Math.hypot(sx, sz) < 0.15) offer('rock field', size, { x, z, heading: 0, rocks: list.length });
    }
  }
  return best;
}

/** Drive straight ahead from a spot; one line every so many seconds of simulated time. */
export function route(sim, spot, seconds = 300, every = 30, onStep = null) {
  sim.place(spot.x, spot.z, spot.heading);
  const out = [`start ${line(sim)}`];
  sim.drive({ speed: 1 });
  const from = { ...sim.state.position };
  for (let i = 1; i <= seconds * 60; i++) {
    sim.step();
    onStep?.(sim, i);
    if (i % (every * 60) === 0) {
      const p = sim.state.position;
      out.push(`${i / 60} s ${line(sim)} tilt ${f(sim.state.tilt)} sand ${f(sim.state.sand)} away ${f(Math.hypot(p.x - from.x, p.z - from.z))} links ${sim.links.map(f)}`);
      if (sim.rolled && sim.speed < 0.01) break;
    }
  }
  sim.drive();
  return out.join('\n');
}

/** Behaviour on level and sloping sand: straight, turning on the spot, and backing out once stuck. */
export async function sand() {
  await initPhysics();
  const out = [];
  for (const [amount, slope] of [[0.5, 0], [0.7, 0], [1, 0], [1, 4], [1, 6], [1, 8], [1, 10], [0.7, 10], [0.7, 13]]) {
    out.push(`sand ${amount} slope ${slope} straight: ${trial(plane(slope, amount), { speed: 1 }, 180)}`);
  }
  for (const amount of [0, 0.5, 0.7, 1]) out.push(`sand ${amount} turn 120 s: ${trial(plane(0, amount), { turn: 1 }, 120)}`);
  const s = new RoverSim(plane(9, 1), null);
  s.place(0, 0, 0); s.drive({ speed: 1 }); run(s, 180); out.push(`stuck: ${line(s)}`);
  s.drive({ speed: -1 }); run(s, 120); out.push(`backing out: ${line(s)}`);
  s.dispose();
  return out.join('\n');
}

/** Every hard route in turn, for screenshots: pose(name) is awaited at the end of each one. */
export async function allRoutes(mmc, pose) {
  const spots = hardSpots(mmc.field, mmc.rocks), out = [];
  for (const [name, spot] of Object.entries(spots)) {
    const back = name === 'sand climb' ? 6 : 0;
    const start = { ...spot, x: spot.x - Math.sin(spot.heading) * back, z: spot.z - Math.cos(spot.heading) * back };
    out.push(`## ${name}\n${route(mmc.sim, start, 180, 60, mmc.tracks.userData.lay)}`);
    await pose?.(name);
  }
  return out.join('\n');
}
