// Soil under a wheel, from firm crust (sand = 0) to loose basaltic sand (sand = 1), or bare rock.
// Simplified terramechanics: traction saturates with slip, resistance grows as the wheel digs in. Game tuning, measured
// with debug/simBench.js: firm ground is climbable to about 33 degrees; ordinary sand (0.7) slips 20% at 10 degrees and
// 26% at 13. The darkest, softest patches (sand > 0.75) are traps, as the one that held Spirit: 15% slip when level and
// crossed straight, stuck from about 6 degrees, and a turn on the spot digs the wheels in.
const DIG = 0.07; // metres dug per metre of slip on sand, at nominal load
const lerp = (a, b, t) => a + (b - a) * t;

/** grip: peak traction / load; slip0: slip ratio giving 63% of the peak; drag: rolling resistance / load; dig: depth / slip. */
export function soilAt(sand, onRock, out) {
  if (onRock) {
    out.grip = 0.85; out.slip0 = 0.04; out.drag = 0.02; out.rest = 0; out.sand = 0; out.dig = 0;
    return out;
  }
  const t = Math.min(1, Math.max(0, (sand - 0.75) / 0.25)), loose = t * t * (3 - 2 * t);
  out.grip = lerp(0.68, 0.4, sand) - 0.1 * loose;
  out.slip0 = lerp(0.06, 0.35, sand);
  out.drag = lerp(0.03, 0.05, sand);
  out.rest = lerp(0.004, 0.03, sand); // sinkage of a wheel that rolls without slipping, metres
  out.dig = DIG * sand * (1 + 1.8 * loose);
  out.sand = sand;
  return out;
}

export const SINK_DRAG = 0.3; // extra resistance / load per wheel radius of sinkage
const REFILL = 0.5; // metres of travel over which a rut is left behind

/**
 * New sinkage after dt. slipSpeed and travelSpeed in m/s; load relative to nominal. scrub: turning on the spot, the
 * wheels keep working the same circle of soil, so they dig as they go and find no fresh ground.
 */
export function updateSinkage(z, soil, radius, slipSpeed, travelSpeed, load, dt, scrub = false) {
  const deepest = radius * 0.85;
  if (scrub) { slipSpeed += Math.abs(travelSpeed) * 0.35; travelSpeed *= 0.1; }
  z += soil.dig * slipSpeed * load * (1 - z / deepest) * dt;
  z += (soil.rest - z) * Math.min(1, (Math.abs(travelSpeed) * dt) / REFILL);
  if (soil.sand < 0.05) z += (soil.rest - z) * Math.min(1, dt * 0.5);
  return Math.min(Math.max(z, 0), deepest);
}
