// What rocks do to the rover (docs/GAME-DESIGN.md, "Rischi"): the cameras stop it before a tall one; the wheels that climb
// over sharp ones wear out, for good, and a rover with worn wheels is slower. Used by the sequencer and by the forecast.
export const ROCK_LIMIT = 0.26; // metres above the ground: the camera-guided drive stops in front of anything taller
const SHARP = 0.13; // lower than this a rock does no harm
const HALF_WIDTH = 1.2, FRONT = 2.3; // metres from the middle of the rover: outside of the wheels, and clear of the nose

/** Metres from the middle of a rock that the middle of the rover must keep, not to be stopped by it. */
export const berth = (r) => HALF_WIDTH + r.size * 0.7;

/** First tall rock in the way within the next step, or undefined. dir: 1 forwards, -1 backwards; left: metres still to go;
 * spare: extra room at the sides. */
export function rockAhead(rocks, x, z, heading, dir, left, spare = 0) {
  const s = Math.sin(heading) * dir, c = Math.cos(heading) * dir;
  return rocks.find((r) => {
    if (r.size < 0.28) return false;
    const dx = r.x - x, dz = r.z - z, along = dx * s + dz * c, aside = Math.abs(dx * c - dz * s), body = r.size * 0.7;
    return along > 0.8 && along - body < Math.min(FRONT, left + 1.4) && aside < berth(r) + spare && r.top > ROCK_LIMIT;
  });
}

/** Counts each rock once per drive. Returns a function: damage (0..1) done by the wheels at this pose. */
export function createHits(hubs) {
  const done = new Set();
  return (rocks, x, z, heading, careful) => {
    const s = Math.sin(heading), c = Math.cos(heading);
    let damage = 0;
    for (const r of rocks) {
      if (r.size < 0.2 || Math.hypot(r.x - x, r.z - z) > 2.4 + r.size) continue;
      const key = `${r.x.toFixed(2)},${r.z.toFixed(2)}`;
      if (done.has(key)) continue;
      if (r.top < SHARP || !hubs.some((h) => Math.hypot(x + h.x * c + h.z * s - r.x, z - h.x * s + h.z * c - r.z) < r.size * 0.6)) continue;
      done.add(key);
      damage += (0.03 + (r.top - SHARP) * 0.6) * (careful ? 0.4 : 1);
    }
    return damage;
  };
}

/** Part of the top speed left with worn wheels. */
export const wheelSpeed = (systems) => 1 - 0.5 * systems.wear;
export const wearOut = (systems, damage) => { systems.wear = Math.min(1, systems.wear + damage); };
