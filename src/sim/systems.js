// Rover systems: battery, temperature of the motors, on-board memory, time of day. A plain object and a few functions,
// used both by the sequencer (what happens) and by the forecast (on a copy).
//
// Energy as on Perseverance: the MMRTG gives a constant 110 W and two batteries cover the peaks. Driving takes more than
// comes in, sleeping less. The sun does not charge anything: it decides temperature and visibility. Loads are game tuning.
import { airTemperature, passesOf, DAY_START } from './sol.js';
import { GRAVITY, MASS } from './roverSim.js';

export const MMRTG = 110; // W
export const CAPACITY = 2400; // Wh, two 43 Ah batteries at about 28 V
export const SAFE_LEVEL = 0.25; // below this at the end of the sol: safe mode, a sol is lost
export const CUTOFF = 0.08; // the rover stops whatever it is doing
export const START_LEVEL = 0.7;
export const WARM = -50; // Celsius the motors need before they may turn
export const MEMORY = 800; // Mbit
/** W while doing each thing, computer included. Driving adds the work against slope and soil. */
export const LOADS = { sleep: 70, awake: 110, blind: 850, visual: 720, auto: 680, hand: 1050, turn: 700, heat: 500, navcam: 300, panorama: 320, relay: 260, sample: 380 };
/** minutes: time taken; size: Mbit; reach: metres within which the ground is resolved, where it is in sight. */
export const PHOTOS = {
  navcam: { minutes: 5, size: 60, reach: 45 },
  panorama: { minutes: 30, size: 260, reach: 90 },
};
/** The arm: abrade, drill and analyse one rock. size: Mbit of data; tilt: steepest ground it works on; warm: its own limit. */
export const SAMPLE = { minutes: 90, size: 360, tilt: 15, warm: -30 };
const HEATING = 1 / 60; // degrees per second
const COOLING = 2 * 3600; // seconds for the motors to follow the air
const MOTOR_EFFICIENCY = 0.3;

/** wear: damage of the wheels, 0..1 (rockHits.js). */
export const createSystems = (sol = 1) => ({
  battery: START_LEVEL * CAPACITY, temperature: airTemperature(DAY_START), hour: DAY_START, sol, wear: 0, memory: [], passes: passesOf(sol),
});
/** An independent copy, for the forecast. */
export const copySystems = (s) => ({ ...s, memory: s.memory.map((p) => ({ ...p })) });

export const level = (s) => s.battery / CAPACITY;
export const stored = (s) => s.memory.reduce((n, p) => n + p.size - p.sent, 0);

/** Time passes: seconds, with a load in W. heater: motors being warmed; moving: motors keep themselves warm. */
export function pass(s, seconds, load, { heater = false, moving = false } = {}) {
  s.battery = Math.min(CAPACITY, Math.max(0, s.battery + ((MMRTG - load) * seconds) / 3600));
  s.hour += seconds / 3600;
  if (heater) s.temperature += HEATING * seconds;
  else {
    const air = airTemperature(s.hour);
    s.temperature = air + (s.temperature - air) * Math.exp(-seconds / COOLING);
    if (moving) s.temperature = Math.max(s.temperature, WARM);
  }
}

export function sleepUntil(s, hour) {
  while (s.hour < hour - 1e-6) pass(s, Math.min(900, (hour - s.hour) * 3600), LOADS.sleep);
}

/** A new sol begins: hours restart, the orbiters come at other times. */
export function newSol(s, sol) {
  s.hour -= 24 * (sol - s.sol);
  s.sol = sol;
  s.passes = passesOf(sol);
}

/** Extra W for driving. need: traction over weight (slope, rolling resistance); rim: wheel speed in m/s. */
export const drivePower = (need, rim) => (MASS * GRAVITY * Math.max(0, need) * Math.abs(rim)) / MOTOR_EFFICIENCY;

/** Stores a picture, or the data of the sample, if there is room for it, and returns it. */
export function store(s, kind, x, z) {
  const { size } = PHOTOS[kind] ?? SAMPLE;
  if (stored(s) + size > MEMORY) return null;
  const photo = { kind, x, z, size, sent: 0, sol: s.sol, hour: s.hour };
  s.memory.push(photo);
  return photo;
}

/** The pass going on, or the next one today; undefined when there are no more. */
export const nextPass = (s) => s.passes.find((p) => s.hour < p.end - 1e-4);

/** Sends for some seconds during a pass, oldest pictures first. Returns false when nothing is left to send. */
export function transmit(s, orbiter, seconds) {
  let room = (orbiter.capacity * seconds) / ((orbiter.end - orbiter.start) * 3600);
  for (const p of s.memory) {
    const part = Math.min(room, p.size - p.sent);
    p.sent += part; room -= part;
    if (p.size - p.sent < 1e-6) p.sent = p.size;
  }
  return stored(s) > 0;
}
