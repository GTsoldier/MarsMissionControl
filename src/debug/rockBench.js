// Dev only: how deep the wheels sink into the rocks as they are drawn, not as physics sees them.
//   const r = await import('/src/debug/rockBench.js'); await r.climbs(__mmc)
import * as THREE from 'three/webgpu';
import { RoverSim, STEP } from '../sim/roverSim.js';

const shapes = new Map();
/** Vertices of a rock, metres, in the world. */
function cloud(rocks, r) {
  const key = `${r.x},${r.z}`;
  if (shapes.has(key)) return shapes.get(key);
  const src = rocks.userData.shape(r), q = new THREE.Quaternion(...r.q), v = new THREE.Vector3(), out = [];
  for (let i = 0; i < src.length; i += 3) { v.set(src[i], src[i + 1], src[i + 2]).multiplyScalar(r.size).applyQuaternion(q).add(r); out.push(v.x, v.y, v.z); }
  shapes.set(key, out);
  return out;
}

/** Centre of a wheel as the model shows it: the same chain of joints as `pose` in rig.js. */
export function drawn(sim, n) {
  const { geo, links, wheels, at } = sim, left = n < 3, front = n % 3 === 0, { hub, lift } = wheels[n];
  const a = left ? links[2] : -links[2], b = left ? links[0] : links[1], angle = front ? a : b;
  const turn = (y, z, t) => ({ y: y * Math.cos(t) - z * Math.sin(t), z: y * Math.sin(t) + z * Math.cos(t) });
  const pivot = front ? { y: geo.rockerY, z: geo.rockerZ } : turn(geo.bogieY - geo.rockerY, geo.bogieZ - geo.rockerZ, a);
  if (!front) { pivot.y += geo.rockerY; pivot.z += geo.rockerZ; }
  const arm = turn(hub.y - (front ? geo.rockerY : geo.bogieY), hub.z - (front ? geo.rockerZ : geo.bogieZ), angle);
  const up = (hub.y + lift - pivot.y - arm.y) / Math.cos(angle); // the fork slides to reach the height of the wheel
  return new THREE.Vector3(hub.x, hub.y + lift, pivot.z + arm.z + up * Math.sin(angle)).applyQuaternion(new THREE.Quaternion().copy(sim.body.rotation())).add(at);
}

/** Deepest point of a rock inside each wheel, metres (0 = none): how far the wheel would have to move to be out of it. */
export function depth(sim, rocks) {
  const { radius, width } = sim.geo, q = new THREE.Quaternion(), a = new THREE.Vector3(), axle = new THREE.Vector3();
  q.copy(sim.body.rotation());
  const near = rocks.userData.near(sim.at.x, sim.at.z, 5);
  return sim.wheels.map((w, n) => {
    if (!w.hubWorld) return 0;
    const hub = drawn(sim, n);
    axle.set(Math.cos(w.steer), 0, -Math.sin(w.steer)).applyQuaternion(q);
    let worst = 0;
    for (const r of near) {
      if (Math.hypot(r.x - hub.x, r.z - hub.z) > r.size * 1.8 + 0.4) continue;
      const pts = cloud(rocks, r);
      for (let i = 0; i < pts.length; i += 3) {
        a.set(pts[i] - hub.x, pts[i + 1] - hub.y, pts[i + 2] - hub.z);
        const side = a.dot(axle), rim = Math.sqrt(Math.max(0, a.lengthSq() - side * side));
        worst = Math.max(worst, Math.min(radius - rim, width / 2 - Math.abs(side)));
      }
    }
    return worst;
  });
}

/** As a person would, close to a rock: turning on the spot, back and forth, against it with every side of the wheels. */
export async function fumble(mmc, { count = 12, seconds = 150, seed = 3 } = {}) {
  const { field, rocks } = mmc, sim = new RoverSim(field, rocks, mmc.sim.geo), out = [];
  const list = rocks.userData.near(0, 0, 500, 0.45), moves = [{ turn: 1 }, { speed: 1 }, { turn: -1 }, { speed: -1, curvature: 0.2 }, { speed: 1, curvature: -0.2 }];
  let total = 0, over = [0, 0, 0];
  for (let k = 0; k < count; k++) {
    const rock = list[(k * 53 + seed) % list.length], a = k * 1.7, d = 1.5 + rock.size * 0.7;
    sim.place(rock.x + Math.sin(a) * d, rock.z + Math.cos(a) * d, a * 2.3);
    let worst = 0;
    for (let i = 0; i < seconds * 60 && !sim.rolled; i++) {
      if (i % 1200 === 0) sim.drive(moves[(i / 1200 + k) % moves.length]);
      sim.step();
      if (i % 15 || i < 600) continue; // it may have been put down on the rock
      const m = Math.max(...depth(sim, rocks));
      total++; [0.02, 0.04, 0.08].forEach((l, j) => { if (m > l) over[j]++; });
      worst = Math.max(worst, m);
    }
    out.push(`${rock.size.toFixed(2)} m: ${(worst * 100).toFixed(1)} cm, tilt ${sim.state.tilt.toFixed(0)}${sim.rolled ? ' ROLLED' : ''}`);
    await new Promise((r) => { setTimeout(r); });
  }
  sim.dispose();
  return { deeperThan: Object.fromEntries(['2cm', '4cm', '8cm'].map((n, i) => [n, `${((over[i] / total) * 100).toFixed(1)}%`])), out };
}

/** The rover of the game with its middle wheel against a tall rock and the bogie turned: the worst case for the eye. Returns the best view of it. */
export function lean(mmc, { seed = 0, size = 0.8 } = {}) {
  const { sim, field, rocks } = mmc, h = (x, z) => field.heightAt(x, z);
  const list = rocks.userData.near(sim.at.x, sim.at.z, 700, 0.5).filter((r) => Math.abs(r.size - size) < 0.2 && Math.abs(h(r.x + 3, r.z) - h(r.x - 3, r.z)) < 0.6 && Math.abs(h(r.x, r.z + 3) - h(r.x, r.z - 3)) < 0.6);
  const rock = list[seed % list.length], heading = seed * 1.3, s = Math.sin(heading), c = Math.cos(heading), k = seed % 2 ? 1 : -1;
  sim.place(rock.x + s * (2.6 + size) - c * k, rock.z + c * (2.6 + size) + s * k, heading);
  sim.drive({ speed: -1 });
  let best = null;
  for (let i = 0; i < 60 * 140 && !sim.rolled; i++) {
    sim.step();
    const bogie = Math.max(Math.abs(sim.links[0]), Math.abs(sim.links[1]));
    if (i % 30 === 0 && bogie > (best?.bogie ?? 0.1)) best = { bogie, i, depth: depth(sim, rocks) };
  }
  sim.place(rock.x + s * (2.6 + size) - c * k, rock.z + c * (2.6 + size) + s * k, heading);
  sim.drive({ speed: -1 });
  for (let i = 0; i <= (best?.i ?? 0); i++) sim.step();
  sim.drive();
  return { rock: { x: rock.x, z: rock.z, size: rock.size }, k, heading, ...best };
}

/** Drives over (or into) rocks of every size, straight, askew and grazing; how much time the wheels spend deeper than 2, 4 and 8 cm, and the worst case. */
export async function climbs(mmc, { count = 16, seconds = 170, seed = 5 } = {}) {
  const { field, rocks } = mmc, sim = new RoverSim(field, rocks, mmc.sim.geo), sizes = [0.2, 0.3, 0.42, 0.6, 0.85, 1.2], out = [];
  let total = 0, over = [0, 0, 0], ms = 0, steps = 0, apart = 0;
  const list = rocks.userData.near(0, 0, 500, 0.18).filter((r) => { const h = field.heightAt; return Math.hypot(h(r.x + 3, r.z) - h(r.x - 3, r.z), h(r.x, r.z + 3) - h(r.x, r.z - 3)) < 1.2; });
  for (let k = 0; k < count; k++) {
    const size = sizes[k % sizes.length], pool = list.filter((r) => Math.abs(r.size - size) < size * 0.2), rock = pool[(k * 37 + seed) % pool.length];
    if (!rock) continue;
    const heading = k * 2.4, aside = [1.02, 0.85, 1.25, 0.6, 1.4][k % 5] * (k % 2 ? 1 : -1), s = Math.sin(heading), c = Math.cos(heading);
    sim.place(rock.x - s * (2 + size) - c * aside, rock.z - c * (2 + size) + s * aside, heading);
    sim.drive({ speed: 1, curvature: k % 3 === 2 ? 0.1 : 0 });
    let worst = 0, when = null;
    for (let i = 0; i < seconds * 60 && !sim.rolled; i++) {
      if (i % 600 === 0) apart = Math.max(apart, ...sim.wheels.map((w, n) => drawn(sim, n).distanceTo(w.hubWorld ?? drawn(sim, n))));
      const t = performance.now(); sim.step(); ms += performance.now() - t; steps++;
      if (i % 15) continue;
      const d = depth(sim, rocks), m = Math.max(...d);
      total++; [0.02, 0.04, 0.08].forEach((l, j) => { if (m > l) over[j]++; });
      if (m > worst) { worst = m; when = { wheel: d.indexOf(m), t: +(i * STEP).toFixed(0) }; }
    }
    const { position: p, tilt } = sim.state;
    out.push(`${rock.size.toFixed(2)} m: ${(worst * 100).toFixed(1)} cm, wheel ${when?.wheel} at ${when?.t} s; went ${sim.odometer.toFixed(1)}, now ${Math.hypot(p.x - rock.x, p.z - rock.z).toFixed(1)} away, tilt ${tilt.toFixed(0)}${sim.rolled ? ' ROLLED' : ''}`);
    await new Promise((r) => { setTimeout(r); });
  }
  sim.dispose();
  return { deeperThan: Object.fromEntries(['2cm', '4cm', '8cm'].map((n, i) => [n, `${((over[i] / total) * 100).toFixed(1)}%`])), apart: +apart.toFixed(3), msPerStep: +(ms / steps).toFixed(4), out };
}
