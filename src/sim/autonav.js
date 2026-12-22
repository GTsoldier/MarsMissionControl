// Path choice of the autonomous drive: tries a fan of arcs and keeps the one that nears the goal clear of rocks and
// steep ground. Used by the rover itself (it sees what is around it) and by the forecast (only what is known).
const CURVATURES = [0, 0.05, -0.05, 0.1, -0.1, 0.16, -0.16, 0.22, -0.22];
const LOOK = 5, STEP = 0.6; // metres
const HAZARD = 0.28; // rock radius worth avoiding: smaller ones pass under the wheels
const WALL = 0.55; // rock radius never driven over, even when there is no other way
const LOOK_AROUND = [0.45, -0.45, 0.9, -0.9, 1.4, -1.4, 1.9, -1.9]; // radians
const MAX_DETOURS = 5; // turns on the spot per command before giving up
export const HAZARD_RANGE = 8;

export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Curvature (1/m, positive = left), or null when every way is blocked. */
function chooseArc(x, z, heading, goal, heightAt, rocks, hazard = HAZARD) {
  const distance = Math.hypot(goal.x - x, goal.z - z), look = Math.min(LOOK, distance);
  const near = rocks.filter((r) => r.size > hazard && Math.hypot(r.x - goal.x, r.z - goal.z) > r.size + 1)
    .map((r) => ({ ...r, now: Math.hypot(r.x - x, r.z - z) - r.size - 1.35 })); // 1.35: half the rover, with the wheels
  let best = null, bestCost = Infinity;
  for (const k of CURVATURES) {
    let px = x, pz = z, h = heading, cost = Math.abs(k) * 1.5, blocked = false;
    for (let s = STEP; s <= look + 0.01 && !blocked; s += STEP) {
      h += k * STEP;
      const sx = Math.sin(h), cz = Math.cos(h);
      px += sx * STEP; pz += cz * STEP;
      for (const r of near) {
        const gap = Math.hypot(r.x - px, r.z - pz) - r.size - 1.35;
        if (gap < 0 && gap < r.now - 0.1) { // a rock already alongside only matters if the arc nears it
          if (s < 3) blocked = true;
          cost += 4 * (1 - s / (LOOK + 1));
        } else if (gap < 0.4) cost += 0.4;
      }
      const along = (heightAt(px + sx, pz + cz) - heightAt(px - sx, pz - cz)) / 2;
      const across = (heightAt(px + cz, pz - sx) - heightAt(px - cz, pz + sx)) / 2;
      const slope = Math.hypot(along, across);
      if (slope > 0.44) blocked = true; else if (slope > 0.3) cost += (slope - 0.3) * 12;
    }
    if (blocked) continue;
    const left = Math.hypot(goal.x - px, goal.z - pz);
    cost += (left - (distance - look)) * 1.2 + Math.abs(wrap(Math.atan2(goal.x - px, goal.z - pz) - h)) * (left > 1 ? 1.1 : 0);
    if (cost < bestCost) { bestCost = cost; best = k; }
  }
  return best;
}

/**
 * What to do next: { arc } to drive on, { turn: heading } to look for a way elsewhere when every arc is blocked, or null
 * to give up. detours: turns already made. As a last resort it drives over rocks it would rather avoid.
 */
export function findWay(x, z, heading, goal, heightAt, rocks, detours) {
  const arc = chooseArc(x, z, heading, goal, heightAt, rocks);
  if (arc !== null) return { arc };
  if (detours < MAX_DETOURS) {
    const straight = Math.atan2(goal.x - x, goal.z - z);
    const turn = LOOK_AROUND.map((a) => wrap(heading + a))
      .sort((a, b) => Math.abs(wrap(a - straight)) - Math.abs(wrap(b - straight)))
      .find((h) => chooseArc(x, z, h, goal, heightAt, rocks) !== null);
    if (turn !== undefined) return { turn };
  }
  const over = chooseArc(x, z, heading, goal, heightAt, rocks, WALL);
  return over === null ? null : { arc: over };
}
