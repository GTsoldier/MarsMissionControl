// The dust storm of mission 3 (docs/GAME-DESIGN.md): where its front is at every hour, and what it does to light and sight.
// No rendering code. Licence: a front this sharp and tall belongs to the Earth; on Mars the sky darkens little by little.
export const STORM_FROM = { x: Math.sin(2.7), z: Math.cos(2.7) }; // north-north-east: open plain, and side light at sunset
export const STORM_HEIGHT = 1700; // metres

// Hours since the first morning at 0:00 of sol 1, and metres from the front to the rover.
const FRONT = [[-8, 70000], [8, 58000], [17, 45000], [32, 26000], [41, 14500], [56, 9500], [62.5, 6200], [65, 5000]];
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export function stormDistance(sol, hour) {
  const t = (sol - 1) * 24 + hour, i = FRONT.findIndex(([h]) => h >= t);
  if (i < 0) return FRONT[FRONT.length - 1][1];
  if (i === 0) return FRONT[0][1];
  const [a, da] = FRONT[i - 1], [b, db] = FRONT[i];
  return da * (db / da) ** ((t - a) / (b - a)); // slows down as it comes closer: constant speed on a scale of ratios
}

/**
 * engulf: 0..1, the last minutes, when the front runs over the rover.
 * Returns distance (m); near, 0..1: how much of the sky it darkens; inside, 0..1: how deep in the dust the rover is; sight, part
 * of the usual range of the cameras.
 */
export function stormAt(sol, hour, engulf = 0) {
  const distance = stormDistance(sol, hour) * (1 - engulf) ** 1.5;
  const near = smooth(26000, 5500, distance);
  return { distance, near, inside: smooth(1100, 60, distance), sight: 1 - 0.5 * smooth(14000, 9000, distance) };
}
