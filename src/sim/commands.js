// Rover commands and the on-board sequencer that runs them on the simulated rover (docs/GAME-DESIGN.md, "Comandi").
//   { type: 'drive', mode: 'blind' | 'visual' | 'auto', x, z }   { type: 'turn', angle }   { type: 'wait', minutes }
//   { type: 'photo', kind: 'navcam' | 'panorama' }   { type: 'relay' }: sleep until the next orbiter, then transmit
//   { type: 'sample' }: face the rock of the mission, drill it and store the data
// Angles in radians, positive = left. A command that fails stops the sequence: the rover waits for Earth.
import { MAX_SPEED, STEP } from './roverSim.js';
import { DAY_END } from './sol.js';
import { SINK_DRAG } from './soil.js';
import { CUTOFF, LOADS, PHOTOS, SAMPLE, WARM, drivePower, level, nextPass, pass, store, stored, transmit } from './systems.js';
import { createHits, rockAhead, wearOut, wheelSpeed } from './rockHits.js';
import { findWay, HAZARD_RANGE, wrap } from './autonav.js';
import { SWING, armStops, inTheWay, reachRock } from './arm.js';

/**
 * speed: fraction of the top speed (the camera modes stop to look and think). tilt, slip: on-board safety limits,
 * degrees and ratio. Blind driving has none, and counts wheel turns: where the wheels slip, it falls short.
 */
export const DRIVE_MODES = {
  blind: { speed: 1, tilt: Infinity, slip: Infinity },
  visual: { speed: 0.5, tilt: 27, slip: 0.65 },
  auto: { speed: 0.35, tilt: 26, slip: 0.6 },
};
export const TURN_RATE = MAX_SPEED / 1.5; // rad/s, as in RoverSim
export const ARRIVED = 0.35; // metres
const NEAR_ENOUGH = 3; // metres, for the turning points of a route
const REPLAN = 4; // metres between two looks at the map, autonomous drive
const LOOKAHEAD = 5; // metres
const MAX_CURVATURE = 0.22;
const REVERSE_RANGE = 12; // a waypoint this close and behind is reached backwards, without turning
const SPEEDUP = { wait: 20, heat: 12, photo: 6, relay: 5, sample: 4 }; // with the wheels still, time is shown even faster

/** Steering toward a goal d metres away, err radians off the nose. */
export const pursuit = (err, d) => Math.min(MAX_CURVATURE, Math.max(-MAX_CURVATURE, (2 * Math.sin(err)) / Math.max(d, 2)));
/**
 * Where to point the nose to stay on the line drawn in the plan: LOOKAHEAD metres further along it, then its end.
 * Pointing at a far waypoint instead, a rover off the line never comes back to it.
 */
export function onLine(from, to, at) {
  const dx = to.x - from.x, dz = to.z - from.z, length = Math.hypot(dx, dz);
  const t = length > 0.01 ? ((at.x - from.x) * dx + (at.z - from.z) * dz) / length + LOOKAHEAD : Infinity;
  return t >= length ? to : { x: from.x + (dx * t) / length, z: from.z + (dz * t) / length };
}
/** Drops the turning points of a route already reached, or left behind while steering around something. True if any was. */
export function passLegs(legs, at) {
  let passed = false;
  for (; legs.length > 1; legs.shift(), passed = true) {
    const [a, b] = legs, dx = at.x - a.x, dz = at.z - a.z;
    if (Math.hypot(dx, dz) > NEAR_ENOUGH && dx * (b.x - a.x) + dz * (b.z - a.z) < 0) break;
  }
  return passed;
}
export const goesBackwards = (err, d) => Math.abs(err) > 2.1 && d < REVERSE_RANGE;

export class Sequencer {
  /**
   * systems: battery, temperature, memory and clock (systems.js), changed as the sequence runs. route(from, to): way for the
   * autonomous drive, asked again as it moves on (createPilot in route.js). shoot(kind): takes the pictures, returns { pending } (tiles to go).
   * target: the rock to sample.
   */
  constructor(sim, rocks, commands, systems, { route = null, shoot = null, target = null } = {}) {
    Object.assign(this, { sim, rocks, commands, systems, route, shoot, target });
    this.work = null; // { at, normal, done: 0..1 } while the arm is on the rock
    this.index = -1;
    this.hits = createHits(sim.geo.hubs);
    this.time = 0;
    this.done = false;
    this.failure = null; // { index, reason }
    this.log = commands.map(() => ({ status: 'pending', duration: 0, maxTilt: 0, maxSlip: 0, note: null }));
    this.history = [{ hour: systems.hour, level: level(systems) }]; // battery through the day
    const { position: p } = sim.state;
    this.orbiter = null;
    this.activity = null; // what the rover is busy with: heat, wait, photo, relay, sample or move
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
    this.work = null;
    this.elapsed = 0;
    this.trouble = 0;
    this.best = Infinity;
    this.settle = 0;
    this.detours = 0;
    this.think = 0;
    this.warm = false;
    this.shot = null;
    this.legs = null; // points of the route still to reach, autonomous drive only
    if (this.index >= this.commands.length) { this.ended(); return; }
    this.log[this.index].status = 'running';
    this.startHeading = this.sim.state.heading;
  }

  ended() { this.finish(); }

  fail(reason) {
    this.failure = { index: this.index, reason };
    if (this.index < this.log.length) this.log[this.index].status = 'failed';
    this.finish();
  }

  finish() {
    this.sim.drive();
    this.work = null;
    this.done = true;
    this.history.push({ hour: this.systems.hour, level: level(this.systems) });
    const { position: p } = this.sim.state;
    this.path.push({ x: p.x, z: p.z });
  }

  /** Seconds that pass in this step while the wheels are still: waits are shown faster. */
  still(activity) {
    this.activity = activity;
    return this.sim.parked ? STEP * SPEEDUP[activity] : STEP;
  }

  /** Where the rover has gone, and how much it slips. Returns what it moved in this step. */
  observe({ position, slip }) {
    const dx = position.x - this.last.x, dz = position.z - this.last.z, tip = this.path[this.path.length - 1];
    this.last = { x: position.x, z: position.z };
    const moved = Math.hypot(position.x - tip.x, position.z - tip.z);
    if (moved > 0.5) { this.path.push({ ...this.last }); this.travelled += moved; }
    this.slip += (Math.min(slip, 1) - this.slip) * Math.min(1, STEP / 4);
    return { dx, dz };
  }

  /** W for driving on this ground, on top of what the mode takes. */
  effort(base, s) {
    const { sim } = this;
    let need = 0, rim = 0;
    for (const w of sim.wheels) { need += w.soil.drag + (SINK_DRAG * w.sink) / sim.geo.radius; rim += w.omega * sim.geo.radius; }
    return base + drivePower(need / 6 + Math.tan((s.pitch * Math.PI) / 180) * Math.sign(rim), rim / 6);
  }

  /** One step of physics, and the time and energy it takes. */
  spend(dt, load) {
    const { systems } = this;
    this.sim.step();
    pass(systems, dt, load, { heater: this.activity === 'heat', moving: this.activity === 'move' });
    if (systems.hour - this.history[this.history.length - 1].hour > 0.05) this.history.push({ hour: systems.hour, level: level(systems) });
    this.time += dt;
    this.elapsed += dt;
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
    if (this.systems.hour >= DAY_END) { this.fail('time'); return false; }
    if (level(this.systems) < CUTOFF) { this.fail('power'); return false; }

    // Position as the rover believes it: wheel turns when blind, camera tracking otherwise.
    const { dx, dz } = this.observe(s);
    if (command.type === 'drive' && command.mode === 'blind' && this.phase === 'go') {
      const rim = ((sim.wheels[1].omega + sim.wheels[4].omega) / 2) * sim.geo.radius * STEP * Math.cos((s.pitch * Math.PI) / 180);
      this.belief.x += Math.sin(s.heading) * rim;
      this.belief.z += Math.cos(s.heading) * rim;
    } else { this.belief.x += dx; this.belief.z += dz; }
    log.maxTilt = Math.max(log.maxTilt, s.tilt);
    if (!sim.parked) log.maxSlip = Math.max(log.maxSlip, this.slip);

    const { systems } = this, moves = command.type === 'drive' || command.type === 'turn' || (command.type === 'sample' && this.phase === 'face');
    if (command.type === 'sample' && this.phase === null) {
      const spot = this.target && reachRock(this.rocks, this.target, s.position.x, s.position.z, s.heading);
      log.note = armStops(spot, s.tilt, systems);
      if (log.note) { this.next(); return !this.done; }
      this.phase = 'cold';
      this.toRock = s.heading + spot.turn;
      this.facing = Math.abs(spot.turn) < SWING;
    }
    if (systems.temperature >= (command.type === 'sample' ? SAMPLE.warm : WARM)) this.warm = true;
    let dt = STEP, load = LOADS.sleep;
    const still = (activity) => { dt = this.still(activity); };
    if ((moves || this.phase === 'cold') && !this.warm) {
      still('heat');
      load = LOADS.heat;
    } else if (command.type === 'wait') {
      still('wait');
      if (this.elapsed >= command.minutes * 60) { this.next(); return !this.done; }
    } else if (command.type === 'photo') {
      still('photo');
      load = LOADS[command.kind];
      if (sim.parked) this.shot ??= this.shoot?.(command.kind) ?? {};
      if (this.elapsed >= PHOTOS[command.kind].minutes * 60) {
        if (this.shot?.pending > 0) return false; // the cameras are still at work: time waits
        const photo = store(systems, command.kind, s.position.x, s.position.z);
        if (photo) Object.assign(photo, { shot: this.shot, hour: this.shot?.hour ?? photo.hour }); else log.note = 'memory';
        this.next();
        return !this.done;
      }
    } else if (command.type === 'relay') {
      const orbiter = (this.orbiter ??= nextPass(systems));
      if (!orbiter || systems.hour >= orbiter.end) {
        log.note = !orbiter ? 'nopass' : stored(systems) > 0 ? 'partial' : null;
        this.orbiter = null;
        this.next();
        return !this.done;
      }
      if (systems.hour < orbiter.start) still('wait');
      else {
        still('relay');
        load = LOADS.relay;
        if (!transmit(systems, orbiter, dt)) { this.orbiter = null; this.next(); return !this.done; }
      }
    } else if (this.phase === 'cold') {
      this.phase = this.facing ? 'ready' : 'face';
    } else if (this.phase === 'face') {
      this.turnTo(this.toRock, s.heading, 'ready');
    } else if (this.phase === 'ready') { // stands still before unfolding the arm
      this.activity = null;
      if (sim.parked) {
        const { at, normal } = reachRock(this.rocks, this.target, s.position.x, s.position.z, s.heading);
        this.work = { at, normal, done: 0 };
        this.phase = 'work';
        this.drilling = 0;
      }
    } else if (this.phase === 'work') {
      still('sample');
      load = LOADS.sample;
      this.drilling += dt;
      this.work.done = Math.min(1, this.drilling / (SAMPLE.minutes * 60));
      if (this.work.done === 1) {
        store(systems, 'sample', s.position.x, s.position.z);
        systems.sampled = true;
        this.work = null;
        this.next();
        return !this.done;
      }
    } else if (this.phase === 'settle') {
      this.settle += STEP;
      if (sim.parked || this.settle > 4) { this.next(); return !this.done; }
    } else if (command.type === 'turn') this.turnTo(this.startHeading + command.angle, s.heading, 'settle');
    else this.driveTo(command, s);
    if (this.done) return false;
    if (moves && this.warm) {
      this.activity = 'move';
      load = this.effort(LOADS[command.mode ?? 'turn'], s);
    }
    this.spend(dt, load);
    log.duration = this.elapsed;
    return true;
  }

  turnTo(heading, current, then) {
    const err = wrap(heading - current);
    if (this.watch(Math.abs(err), 0.05)) return;
    if (Math.abs(err) < 0.03) { this.sim.drive(); this.phase = then; this.best = Infinity; return; }
    this.sim.drive({ turn: Math.sign(err) * Math.min(1, Math.max(0.3, Math.abs(err) * 4)) });
  }

  driveTo({ mode, ...end }, s) {
    const { sim, belief } = this, limits = DRIVE_MODES[mode];
    if (mode === 'auto' && this.route) {
      if (!this.legs || Math.hypot(belief.x - this.asked.x, belief.z - this.asked.z) > REPLAN) {
        this.legs = [...this.route(belief, end).points];
        this.asked = { ...belief };
        this.detours = 0;
        this.best = Infinity;
      }
      if (passLegs(this.legs, belief)) this.best = Infinity;
    }
    const { x, z } = this.legs?.[0] ?? end;
    if (this.phase === null) this.origin = { ...belief };
    const aim = mode === 'auto' ? { x, z } : onLine(this.origin, end, belief);
    const d = Math.hypot(x - belief.x, z - belief.z), bearing = Math.atan2(aim.x - belief.x, aim.z - belief.z);
    if (this.phase === null) {
      this.backwards = !(this.legs?.length > 1) && goesBackwards(wrap(bearing - s.heading), d);
      this.phase = 'aim';
    }
    const err = wrap(bearing + (this.backwards ? Math.PI : 0) - s.heading);
    if (d < ARRIVED || (d < 1.5 && Math.abs(err) > 1.2)) { sim.drive(); this.phase = 'settle'; return; }
    if (this.phase === 'aim') {
      if (Math.abs(err) < 0.35) { this.phase = 'go'; this.best = Infinity; } else this.phase = 'align';
      return;
    }
    if (this.phase === 'align') { this.turnTo(bearing + (this.backwards ? Math.PI : 0), s.heading, 'go'); return; }
    if (this.phase === 'avoid') { this.turnTo(this.escape, s.heading, 'go'); return; }
    if (Math.abs(err) > 0.9 && mode !== 'auto') { this.phase = 'aim'; this.best = Infinity; return; }

    // On-board safety: the camera modes stop by themselves, blind driving goes on whatever happens.
    this.trouble = s.tilt > limits.tilt || this.slip > limits.slip ? this.trouble + STEP : 0;
    if (this.trouble > 3) { this.fail(s.tilt > limits.tilt ? 'tilt' : 'slip'); return; }
    const truth = Math.hypot(x - s.position.x, z - s.position.z);
    if (this.watch(mode === 'blind' ? Math.min(truth, d) : truth, 0.1)) return;

    let k = pursuit(err, Math.hypot(aim.x - belief.x, aim.z - belief.z));
    const { x: px, z: pz } = s.position, heightAt = (a, b) => sim.field.heightAt(a, b), due = (this.think -= STEP) <= 0;
    if (due) {
      this.think = 1;
      const seen = this.rocks ? this.rocks.userData.near(px, pz, HAZARD_RANGE) : [];
      wearOut(this.systems, this.hits(seen, px, pz, s.heading, mode !== 'blind'));
      if (mode === 'visual' && rockAhead(inTheWay(seen, this.target, { x: px, z: pz }, end), px, pz, s.heading, this.backwards ? -1 : 1, d)) { this.fail('rock'); return; }
      if (mode === 'auto' && !this.backwards) {
        // The goal is shifted by the position error, so the rover steers to where it believes the waypoint is.
        const goal = { x: x + px - belief.x, z: z + pz - belief.z };
        const way = d < 2.5 ? { arc: k }
          : findWay(px, pz, s.heading, goal, heightAt, seen, this.detours);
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
    }
    if (mode === 'auto' && !this.backwards && d >= 2.5) k = this.arc ?? k;
    sim.drive({ speed: limits.speed * wheelSpeed(this.systems) * (this.backwards ? -1 : 1), curvature: this.backwards ? -k : k });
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
