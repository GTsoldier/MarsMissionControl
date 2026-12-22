// The robotic arm, as far as the rules go: whether the rock is within reach, and what a sample costs. The joints are in
// rover/arm.js.
import { MEMORY, SAMPLE, stored } from './systems.js';
import { berth } from './rockHits.js';

export const FRONT = 1.2; // metres from the middle of the rover to its nose
export const REACH = 2; // metres from the nose the drill can work at
export const SWING = 0.5; // radians the arm covers at each side; beyond, the rover turns first
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Rock seen from the rover standing at (x, z): gap, metres from the nose to its near side; turn, radians from the nose to it;
 * at and normal: where the drill touches it, in world axes.
 */
export function reachRock(rocks, rock, x, z, heading) {
  const dx = rock.x - x, dz = rock.z - z, d = Math.hypot(dx, dz) || 1, top = rock.y + rock.size * 0.62;
  let y, hit = null;
  for (const down of [0.6, 0.75, 0.9]) { // half way up its side, or lower if it slopes away
    y = top - rock.top * down;
    hit = rocks.userData.cast(rock, { x, y, z }, { x: dx / d, y: 0, z: dz / d });
    if (hit && hit.normal.y < 0.6) break;
  }
  const distance = hit?.distance ?? d;
  return {
    gap: distance - FRONT, turn: wrap(Math.atan2(dx, dz) - heading),
    at: { x: x + (dx / d) * distance, y, z: z + (dz / d) * distance }, normal: hit?.normal ?? { x: -dx / d, y: 0, z: -dz / d },
  };
}

/** The rocks the camera-guided drive must stop for: not the one to sample, when the way (from, to) keeps clear of it. */
export function inTheWay(seen, target, from, to) {
  if (!target) return seen;
  const dx = to.x - from.x, dz = to.z - from.z, t = ((target.x - from.x) * dx + (target.z - from.z) * dz) / (dx * dx + dz * dz || 1), k = Math.min(1, Math.max(0, t));
  if (Math.hypot(from.x + dx * k - target.x, from.z + dz * k - target.z) < berth(target)) return seen;
  return seen.filter((r) => r.x !== target.x || r.z !== target.z);
}

/** Whether the arm could work from here. */
export const within = (spot) => !!spot && spot.gap <= REACH;

/** Why the arm stays folded, or null. The rover checks before spending time and energy. */
export function armStops(spot, tilt, systems) {
  if (systems.sampled) return 'again';
  if (!within(spot)) return 'reach';
  if (tilt > SAMPLE.tilt) return 'slope';
  return stored(systems) + SAMPLE.size > MEMORY ? 'memory' : null;
}
