// The plan's forecast, shown by the ghost rover: where it will arrive, how long it takes, where it is at risk.
// Quasi-static and instant: along the path, the attitude comes from the ground under the six wheels and the slip from
// the same soil model as the real thing. It only uses what is known: elsewhere small rocks and soft sand are missing.
import { soilAt, SINK_DRAG } from './soil.js';
import { DAY_END } from './sol.js';
import {
  CUTOFF, LOADS, PHOTOS, SAMPLE, WARM, copySystems, drivePower, level, nextPass, pass, sleepUntil, store, stored, transmit,
} from './systems.js';
import { MAX_SPEED, TIP_ANGLE } from './roverSim.js';
import { DRIVE_MODES, TURN_RATE, ARRIVED, onLine, passLegs, pursuit, goesBackwards } from './commands.js';
import { createHits, rockAhead, wearOut, wheelSpeed } from './rockHits.js';
import { findWay, HAZARD_RANGE, wrap } from './autonav.js';
import { SWING, armStops, inTheWay, reachRock } from './arm.js';

const DS = 0.25; // metres of wheel travel per sample
const DEG = 180 / Math.PI;
const STEER_TIME = 8; // seconds to line up the wheels
// Metres a wheel has to climb on a rock. The rocker-bogie gets over almost anything, but it tilts and slips doing so.
const HIGH_ROCK = 0.26, HUGE_ROCK = 0.42;

/** route(from, to): way on the hazard map for the autonomous drive (route.js). */
export function createForecaster({ field, rocks, knowledge, geometry, route = null }) {
  const { hubs, radius } = geometry;
  const midZ = hubs.reduce((s, h) => s + h.z, 0) / 6;
  const soil = {};
  const seenRocks = (x, z, r) => (rocks ? rocks.userData.near(x, z, r).filter((k) => knowledge.sees(k)) : []);
  const ground = (x, z) => (knowledge.known(x, z) ? field.heightAt(x, z) : field.coarseAt(x, z));

  /** Attitude and soil with the rover standing at (x, z). */
  function pose(x, z, heading, list) {
    const s = Math.sin(heading), c = Math.cos(heading);
    let sum = 0, sx = 0, sz = 0, xx = 0, zz = 0, climb = 0, sand = 0;
    for (const hub of hubs) {
      const px = x + hub.x * c + hub.z * s, pz = z - hub.x * s + hub.z * c;
      const base = ground(px, pz);
      let h = base;
      for (const r of list) {
        const d = Math.hypot(r.x - px, r.z - pz) / (r.size * 0.95);
        if (d < 1) h = Math.max(h, r.y + r.size * 0.62 * Math.sqrt(1 - d * d));
      }
      climb = Math.max(climb, h - base);
      if (field.surface) sand += field.surface.sand.bilinear(px, pz) / 6;
      sum += h; sx += h * hub.x; xx += hub.x * hub.x; sz += h * (hub.z - midZ); zz += (hub.z - midZ) ** 2;
    }
    const across = sx / xx, along = sz / zz; // rise per metre to the left and ahead
    const known = knowledge.known(x, z);
    // From orbit dark sand looks all the same: how soft it is shows only up close.
    soilAt(known ? sand : Math.min(sand, 0.7), false, soil);
    return {
      y: sum / 6 - along * midZ, across, along, climb, known,
      tilt: Math.atan(Math.hypot(across, along)) * DEG, roll: Math.atan(across) * DEG,
    };
  }

  /** now: state of the rover when the plan starts; left untouched. target: the rock to sample. */
  function run(commands, start, now, target = null) {
    const systems = copySystems(now), history = [{ hour: systems.hour, level: level(systems) }];
    let { x, z, heading } = start, time = 0, travelled = 0, sink = 0, problem = null, rock = null;
    const hits = createHits(hubs);
    const belief = { x, z }, path = [], results = [];
    /** Time passes with a load in W; stops the plan when the battery or the day are over. */
    const spend = (index, seconds, load, options) => {
      for (let left = seconds; left > 0 && !problem;) {
        const dt = Math.min(left, 300);
        pass(systems, dt, load, options);
        time += dt; left -= dt;
        if (systems.hour - history[history.length - 1].hour > 0.04) history.push({ hour: systems.hour, level: level(systems) });
        if (systems.hour >= DAY_END) problem = { index, reason: 'time', x, z };
        else if (level(systems) < CUTOFF) problem = { index, reason: 'power', x, z };
      }
    };
    const sample = (p, slip, result) => {
      const risk = Math.abs(p.roll) > TIP_ANGLE - 4 || p.tilt > 27 || slip > 0.8 || p.climb > HUGE_ROCK ? 2
        : p.tilt > 18 || slip > 0.4 || p.climb > HIGH_ROCK ? 1 : 0;
      path.push({ x, z, y: p.y, heading, across: p.across, along: p.along, known: p.known, risk, time });
      if (!result) return;
      result.maxTilt = Math.max(result.maxTilt, p.tilt);
      result.maxSlip = Math.max(result.maxSlip, slip);
      result.risk = Math.max(result.risk, risk);
      result.samples++;
      if (!p.known) result.unknown++;
    };
    sample(pose(x, z, heading, seenRocks(x, z, 2.5)), 0, null);

    commands.forEach((command, index) => {
      const result = { duration: 0, maxTilt: 0, maxSlip: 0, risk: 0, samples: 0, unknown: 0, reached: true, skipped: !!problem, note: null, heat: 0, from: systems.hour, charge: level(systems) };
      results.push(result);
      const began = time;
      const moving = { moving: true };
      if (!problem && (command.type === 'drive' || command.type === 'turn') && systems.temperature < WARM) {
        result.heat = (WARM - systems.temperature) * 60;
        spend(index, result.heat, LOADS.heat, { heater: true });
      }
      if (!problem && command.type === 'wait') spend(index, command.minutes * 60, LOADS.sleep);
      if (!problem && command.type === 'photo') {
        spend(index, PHOTOS[command.kind].minutes * 60, LOADS[command.kind]);
        if (!problem && !store(systems, command.kind, x, z)) result.note = 'memory';
      }
      if (!problem && command.type === 'relay') {
        const orbiter = nextPass(systems);
        if (!orbiter) result.note = 'nopass';
        else {
          spend(index, Math.max(0, orbiter.start - systems.hour) * 3600, LOADS.sleep);
          for (let more = true; more && systems.hour < orbiter.end && !problem;) {
            more = transmit(systems, orbiter, 30);
            spend(index, 30, LOADS.relay);
          }
          if (stored(systems) > 0) result.note = 'partial';
        }
      }
      if (!problem && command.type === 'sample') {
        const spot = target && reachRock(rocks, target, x, z, heading);
        result.note = armStops(spot, pose(x, z, heading, seenRocks(x, z, 2.5)).tilt, systems);
        if (!result.note) {
          result.heat = Math.max(0, SAMPLE.warm - systems.temperature) * 60;
          spend(index, result.heat, LOADS.heat, { heater: true });
          if (Math.abs(spot.turn) >= SWING) {
            spend(index, Math.abs(spot.turn) / TURN_RATE + STEER_TIME, LOADS.turn, moving);
            heading = wrap(heading + spot.turn);
            sample(pose(x, z, heading, seenRocks(x, z, 2.5)), 0, result);
          }
          spend(index, SAMPLE.minutes * 60, LOADS.sample);
          if (!problem) { store(systems, 'sample', x, z); systems.sampled = true; }
        }
      }
      if (!problem && command.type === 'turn') {
        spend(index, Math.abs(command.angle) / TURN_RATE + STEER_TIME, LOADS.turn, moving);
        heading = wrap(heading + command.angle);
        sample(pose(x, z, heading, seenRocks(x, z, 2.5)), 0, result);
      }
      if (!problem && command.type === 'drive') {
        const mode = DRIVE_MODES[command.mode];
        const legs = command.mode === 'auto' && route ? [...route(belief, command).points] : [command];
        const origin = { ...belief };
        const aim = () => {
          passLegs(legs, belief);
          const to = command.mode === 'auto' ? legs[0] : onLine(origin, command, belief), dx = to.x - belief.x, dz = to.z - belief.z;
          return { d: Math.hypot(legs[0].x - belief.x, legs[0].z - belief.z), bearing: Math.atan2(dx, dz), reach: Math.hypot(dx, dz) };
        };
        let { d, bearing, reach } = aim();
        const back = legs.length < 2 && goesBackwards(wrap(bearing - heading), d), dir = back ? -1 : 1;
        const turn = wrap(bearing + (back ? Math.PI : 0) - heading);
        if (Math.abs(turn) > 0.35 && d > ARRIVED) { heading = wrap(heading + turn); spend(index, Math.abs(turn) / TURN_RATE + STEER_TIME, LOADS[command.mode], moving); }
        let list = [], listAt = null, arc = 0, stalled = 0, detours = 0;
        for (let i = 0; i < 8000 && d > ARRIVED && !problem; i++) {
          if (!listAt || Math.hypot(x - listAt.x, z - listAt.z) > 2) { list = seenRocks(x, z, HAZARD_RANGE + 2); listAt = { x, z }; }
          let err = wrap(bearing + (back ? Math.PI : 0) - heading);
          if (d < 1.5 && Math.abs(err) > 1.2) break;
          let k = pursuit(err, reach);
          if (command.mode === 'auto' && !back && d > 2.5) {
            if (i % 3 === 0) {
              const goal = { x: legs[0].x + x - belief.x, z: legs[0].z + z - belief.z };
              const way = findWay(x, z, heading, goal, ground, list, detours);
              if (!way) { problem = { index, reason: 'blocked', x, z }; break; }
              if (way.turn !== undefined) {
                detours++;
                spend(index, Math.abs(wrap(way.turn - heading)) / TURN_RATE + STEER_TIME, LOADS[command.mode], moving);
                heading = way.turn;
                i--;
                continue;
              }
              arc = way.arc;
            }
            k = arc;
          }
          heading = wrap(heading + k * DS);
          if (i % 2 === 0) wearOut(systems, hits(list, x, z, heading, command.mode !== 'blind'));
          if (command.mode === 'visual' && rockAhead(inTheWay(list, target, { x, z }, command), x, z, heading, dir, d)) { problem = { index, reason: 'rock', x, z }; break; }
          if (command.mode === 'visual' && !rock && rockAhead(inTheWay(list, target, { x, z }, command), x, z, heading, dir, d, 0.35)) rock = { index, x, z };
          const speed = MAX_SPEED * mode.speed * wheelSpeed(systems);
          const p = pose(x, z, heading, list);
          // Traction needed on this slope, and the slip that gives it.
          const climb = p.along * dir, need = climb + soil.drag + (SINK_DRAG * sink) / radius;
          const slip = need <= 0 ? 0 : need >= soil.grip * 0.985 ? 1 : Math.min(1, -soil.slip0 * Math.log(1 - need / soil.grip));
          sink += soil.dig * slip * DS - (sink - soil.rest) * Math.min(1, (DS * (1 - slip)) / 0.5);
          sink = Math.max(0, Math.min(sink, radius * 0.85));
          const level = 1 / Math.hypot(1, p.along), step = DS * (1 - slip) * level * dir;
          const sx = Math.sin(heading) * step, sz = Math.cos(heading) * step;
          x += sx; z += sz;
          travelled += Math.abs(step);
          if (command.mode === 'blind') { belief.x += Math.sin(heading) * DS * level * dir; belief.z += Math.cos(heading) * DS * level * dir; } else { belief.x += sx; belief.z += sz; }
          spend(index, DS / speed, LOADS[command.mode] + drivePower(need, speed), moving);
          sample(p, slip, result);
          stalled = slip > 0.95 ? stalled + 1 : 0;
          if (problem) break;
          if (Math.abs(p.roll) > TIP_ANGLE) problem = { index, reason: 'rolled', x, z };
          else if (p.tilt > mode.tilt) problem = { index, reason: 'tilt', x, z };
          else if (slip > mode.slip && stalled > 2) problem = { index, reason: 'slip', x, z };
          else if (stalled > 16) problem = { index, reason: 'stuck', x, z };
          if (p.climb > HIGH_ROCK) rock ??= { index, x, z };
          if (problem) break;
          ({ d, bearing, reach } = aim());
        }
        if (!problem) spend(index, STEER_TIME, LOADS[command.mode], moving);
      }
      result.reached = !problem;
      result.duration = time - began;
      result.to = systems.hour;
      result.used = result.charge - level(systems);
      result.end = path.length - 1;
    });
    history.push({ hour: systems.hour, level: level(systems) });
    // The rest of the day asleep, until the battery is judged.
    const finish = systems.hour;
    while (systems.hour < DAY_END - 1e-6) { sleepUntil(systems, Math.min(DAY_END, systems.hour + 0.5)); history.push({ hour: systems.hour, level: level(systems) }); }
    const total = path.length - 1;
    return {
      path, results, duration: time, travelled, problem, rock, history, finish, dusk: level(systems), memory: systems.memory, sampled: !!systems.sampled, wear: systems.wear,
      end: path[path.length - 1],
      maxTilt: Math.max(0, ...results.map((r) => r.maxTilt)),
      maxSlip: Math.max(0, ...results.map((r) => r.maxSlip)),
      unknown: total > 0 ? path.filter((p) => !p.known).length / path.length : 0,
    };
  }
  return { run, pose: (x, z, h) => pose(x, z, h, seenRocks(x, z, 2.5)) };
}
