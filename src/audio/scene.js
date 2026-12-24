// What there is to hear at this moment, as plain numbers read from the game. No sound is made here.
import * as THREE from 'three/webgpu';
import { MAX_SPEED } from '../sim/roverSim.js';

const right = new THREE.Vector3(), way = new THREE.Vector3();
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

/**
 * near: how loud the rover is from the camera; pan: -1..1; drive: speed of the wheels, 0..1; pace: how fast time runs, 0..1;
 * load, sand, stone, slip: 0..1; servo, drill: the arm; radio: 0..1 data being sent; away: only the control room is heard; storm, inside: as in sim/storm.js.
 */
export function listen({ mission, session, sim, camera, clock, arm }) {
  const { phase, sequencer: q, storm } = mission, at = sim.at;
  const running = phase === 'run' && q && !q.done && !session.away, wheels = sim.wheels, moving = (running || session.free.active) && !sim.parked && !sim.rolled;
  way.set(at.x, at.y + 1, at.z).sub(camera.position);
  const distance = way.length();
  right.setFromMatrixColumn(camera.matrixWorld, 0);
  const mean = (f) => wheels.reduce((s, w) => s + f(w), 0) / wheels.length;
  const work = running ? q.work : null, drilling = !!work && !!arm?.isDrilling(work.done);
  return {
    near: 1 / (1 + (distance / 9) ** 1.6), distance, pan: clamp(way.dot(right) / Math.max(distance, 3), -1, 1) * 0.6,
    drive: moving ? clamp(mean((w) => Math.abs(w.omega)) * sim.geo.radius / MAX_SPEED, 0, 1.3) : 0,
    pace: clamp(Math.log(clock.scale) / Math.log(120)),
    load: clamp(Math.abs(Math.sin((sim.state.pitch * Math.PI) / 180)) * 2.2),
    slip: moving ? clamp(sim.slip ?? 0) : 0,
    sand: clamp(mean((w) => w.soil.sand)),
    servo: work && !drilling ? 1 : 0, drill: drilling ? 1 : 0,
    radio: running && q.activity === 'relay' ? 0.5 : phase === 'uplink' || phase === 'downlink' ? 1 : 0,
    storm: storm?.near ?? 0, inside: storm?.inside ?? 0,
    away: session.away, night: phase === 'night' || phase === 'menu' ? 1 : 0,
  };
}
