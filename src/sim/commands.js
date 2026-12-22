// Rover commands and the on-board sequencer that runs them on the simulated rover (docs/GAME-DESIGN.md, "Comandi").
//   { type: 'drive', mode: 'blind' | 'visual' | 'auto', x, z }   { type: 'turn', angle }   { type: 'wait', minutes }
// Angles in radians, positive = left. A command that fails stops the sequence: the rover waits for Earth.
import { MAX_SPEED, STEP } from './roverSim.js';
import { findWay, HAZARD_RANGE, wrap } from './autonav.js';

/**
 * speed: fraction of the top speed (the camera modes stop to look and think). tilt, slip: on-board safety limits,
 * degrees and ratio. Blind driving has none, and counts wheel turns: where the wheels slip, it falls short.
 */
export const DRIVE_MODES = {
  blind: { speed: 1, tilt: Infinity, slip: Infinity },
  visual: { speed: 0.5, tilt: 27, slip: 0.65 },
  auto: { speed: 0.35, tilt: 26, slip: 0.6 },
};
export const WINDOW = 4 * 3600; // seconds of activity in a sol
export const TURN_RATE = MAX_SPEED / 1.5; // rad/s, as in RoverSim
export const ARRIVED = 0.35; // metres
const MAX_CURVATURE = 0.22;
const REVERSE_RANGE = 12; // a waypoint this close and behind is reached backwards, without turning
const WAIT_SPEEDUP = 20; // waiting is shown even faster

/** Steering toward a goal d metres away, err radians off the nose. */
export const pursuit = (err, d) => Math.min(MAX_CURVATURE, Math.max(-MAX_CURVATURE, (2 * Math.sin(err)) / Math.max(d, 2)));
export const goesBackwards = (err, d) => Math.abs(err) > 2.1 && d < REVERSE_RANGE;

export class Sequencer {
  constructor(sim, rocks, commands, limit = WINDOW) {
    Object.assign(this, { sim, rocks, commands, limit });
    this.index = -1;
    this.time = 0;
    this.done = false;
    this.failure = null; // { index, reason }
    this.log = commands.map(() => ({ status: 'pending', duration: 0, maxTilt: 0, maxSlip: 0 }));
    const { position: p } = sim.state;
    this.last = { x: p.x, z: p.z };
    this.belief = { x: p.x, z: p.z }; // where the rover thinks it is
    this.path = [{ x: p.x, z: p.z }];
    this.slip = 0;
    this.travelled = 0;
    this.next();
  }

  get current() { return this.commands[this.index]; }

  next() {
    if (this.index >= 0) this.log[this.index].status = 'done';
    this.sim.drive();
    this.index++;
    this.phase = null;
    this.elapsed = 0;
    this.trouble = 0;
    this.best = Infinity;
    this.settle = 0;
    this.detours = 0;
    this.think = 0;
    if (this.index >= this.commands.length) { this.finish(); return; }
    this.log[this.index].status = 'running';
    this.startHeading = this.sim.state.heading;
  }

  fail(reason) {
    this.failure = { index: this.index, reason };
    if (this.index < this.log.length) this.log[this.index].status = 'failed';
    this.finish();
  }

  finish() {
    this.sim.drive();
    this.done = true;
    const { position: p } = this.sim.state;
    this.path.push({ x: p.x, z: p.z });
  }

  /** Runs one physics step. Returns false once the sequence is over. */
  step() {
    if (this.done) return false;
    const { sim } = this, s = sim.state, command = this.current, log = this.log[this.index];
    if (sim.rolled) {
      sim.step();
      this.time += STEP;
      if (sim.speed < 0.01 || (this.tumble = (this.tumble ?? 0) + STEP) > 12) this.fail('rolled');
      return !this.done;
    }
    if (this.time > this.limit) { this.fail('time'); return false; }

    // Position as the rover believes it: wheel turns when blind, camera tracking otherwise.
    const dx = s.position.x - this.last.x, dz = s.position.z - this.last.z;
    this.last = { x: s.position.x, z: s.position.z };
    if (command.type === 'drive' && command.mode === 'blind' && this.phase === 'go') {
      const rim = ((sim.wheels[1].omega + sim.wheels[4].omega) / 2) * sim.geo.radius * STEP * Math.cos((s.pitch * Math.PI) / 180);
      this.belief.x += Math.sin(s.heading) * rim;
      this.belief.z += Math.cos(s.heading) * rim;
    } else { this.belief.x += dx; this.belief.z += dz; }
    const tip = this.path[this.path.length - 1];
    const moved = Math.hypot(s.position.x - tip.x, s.position.z - tip.z);
    if (moved > 0.5) { this.path.push({ ...this.last }); this.travelled += moved; }

    this.slip += (Math.min(s.slip, 1) - this.slip) * Math.min(1, STEP / 4);
    log.maxTilt = Math.max(log.maxTilt, s.tilt);
    if (!sim.parked) log.maxSlip = Math.max(log.maxSlip, this.slip);

    let dt = STEP;
    if (command.type === 'wait') {
      if (sim.parked) dt *= WAIT_SPEEDUP;
      if (this.elapsed >= command.minutes * 60) { this.next(); return !this.done; }
    } else if (this.phase === 'settle') {
      this.settle += STEP;
      if (sim.parked || this.settle > 4) { this.next(); return !this.done; }
    } else if (command.type === 'turn') this.turnTo(this.startHeading + command.angle, s.heading, 'settle');
    else this.driveTo(command, s);
    if (this.done) return false;
    sim.step();
    this.time += dt;
    this.elapsed += dt;
    log.duration = this.elapsed;
    return true;
  }

  turnTo(heading, current, then) {
    const err = wrap(heading - current);
    if (this.watch(Math.abs(err), 0.05)) return;
    if (Math.abs(err) < 0.03) { this.sim.drive(); this.phase = then; this.best = Infinity; return; }
    this.sim.drive({ turn: Math.sign(err) * Math.min(1, Math.max(0.3, Math.abs(err) * 4)) });
  }

  driveTo({ mode, x, z }, s) {
    const { sim, belief } = this, limits = DRIVE_MODES[mode];
    const d = Math.hypot(x - belief.x, z - belief.z), bearing = Math.atan2(x - belief.x, z - belief.z);
    if (this.phase === null) {
      this.backwards = goesBackwards(wrap(bearing - s.heading), d);
      this.phase = 'aim';
    }
    const err = wrap(bearing + (this.backwards ? Math.PI : 0) - s.heading);
    if (d < ARRIVED || (d < 1.5 && Math.abs(err) > 1.2)) { sim.drive(); this.phase = 'settle'; return; }
    if (this.phase === 'aim') {
      if (Math.abs(err) < 0.35) { this.phase = 'go'; this.best = Infinity; } else this.turnTo(bearing + (this.backwards ? Math.PI : 0), s.heading, 'go');
      return;
    }
    if (this.phase === 'avoid') { this.turnTo(this.escape, s.heading, 'go'); return; }
    if (Math.abs(err) > 0.9 && mode !== 'auto') { this.phase = 'aim'; this.best = Infinity; return; }

    // On-board safety: the camera modes stop by themselves, blind driving goes on whatever happens.
    this.trouble = s.tilt > limits.tilt || this.slip > limits.slip ? this.trouble + STEP : 0;
    if (this.trouble > 3) { this.fail(s.tilt > limits.tilt ? 'tilt' : 'slip'); return; }
    const truth = Math.hypot(x - s.position.x, z - s.position.z);
    if (this.watch(mode === 'blind' ? Math.min(truth, d) : truth, 0.1)) return;

    let k = pursuit(err, d);
    if (mode === 'auto' && !this.backwards) {
      if ((this.think -= STEP) <= 0) {
        this.think = 1;
        const { x: px, z: pz } = s.position;
        const seen = this.rocks ? this.rocks.userData.near(px, pz, HAZARD_RANGE) : [];
        // The goal is shifted by the position error, so the rover steers to where it believes the waypoint is.
        const goal = { x: x + px - belief.x, z: z + pz - belief.z };
        const way = d < 2.5 ? { arc: k }
          : findWay(px, pz, s.heading, goal, (a, b) => sim.field.heightAt(a, b), seen, this.detours);
        if (!way) { this.fail('blocked'); return; }
        if (way.turn !== undefined) {
          this.detours++;
          this.escape = way.turn;
          this.phase = 'avoid';
          this.best = Infinity;
          return;
        }
        this.arc = way.arc;
      }
      k = d < 2.5 ? k : this.arc;
    }
    sim.drive({ speed: limits.speed * (this.backwards ? -1 : 1), curvature: this.backwards ? -k : k });
  }

  /** Gives up after three minutes without progress (a remaining distance or angle that does not shrink). */
  watch(remaining, margin) {
    if (remaining < this.best - margin) { this.best = remaining; this.idle = 0; return false; }
    this.idle = (this.idle ?? 0) + STEP;
    if (this.idle < 180) return false;
    this.idle = 0;
    this.fail(Math.max(...this.sim.wheels.map((w) => w.sink)) > 0.08 ? 'stuck' : 'blocked');
    return true;
  }
}
