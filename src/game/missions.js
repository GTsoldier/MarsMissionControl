// The missions of the game (docs/GAME-DESIGN.md, "Le 3 missioni della v1"): where, what for, how they are lost, what each star
// asks. No rendering and no DOM. The rules are applied by Mission.

export const SOFT_SAND = 0.75; // sand softer than this is a trap (soil.js)
export const GOOD_CHARGE = 0.3; // battery at the end that earns a star

/**
 * spot: start and goal on the real terrain, by source of the heightfield; without it the rover starts from the landing site
 * and the goal is searched. sols: how many there are. photo: the picture wanted from the goal, on Earth.
 * mapped: the ground up to the goal was photographed during the descent, so that nothing depends on luck.
 * sample: the goal is the drill on the rock; the ring on the ground is where to stop. storm: the last
 * pass of the last sol is the last chance, and safe mode only costs time. forgiving: a tutorial, nothing is final. endless: a new goal after each.
 * stars: the first is for getting there; each of the others has test(tally).
 */
export const MISSIONS = {
  first: {
    number: 1, name: 'First sol', photo: 'panorama', forgiving: true, mapped: true,
    goal: 'Reach the boulder 60 m away and take a panorama',
    stars: [
      { text: 'Panorama received on Earth' },
      { text: 'All in a single sol', test: (t) => t.sols <= 1 },
      { text: 'No sharp rocks hit', test: (t) => t.wear === 0 },
    ],
  },
  crest: {
    number: 2, name: 'The ridge', sols: 3,
    goal: 'Reach the top of the ridge, 200 m away, in 3 sols',
    // A real crest: from orbit the straight line looks fine, but it crosses soft sand after 60 m.
    spot: { hirise: { start: { x: -237, z: 214 }, goal: { x: -96, z: 72 } } },
    stars: [
      { text: 'On top of the ridge within 3 sols' },
      { text: 'Never on soft sand without photographing it first', test: (t) => !t.blindSand },
      { text: `Battery above ${GOOD_CHARGE * 100}% at the end`, test: (t) => t.charge > GOOD_CHARGE },
    ],
  },
  storm: {
    number: 3, name: 'Before the storm', sols: 3, sample: true, storm: true,
    goal: 'Sample the boulder and send the data before the storm hits',
    // A dark boulder in the open, toward the storm. goal: 1.5 m from its near side.
    spot: { hirise: { start: { x: 670.95, z: -429.45 }, goal: { x: 681.01, z: -544.08 }, rock: { x: 681.32, z: -547.72 } } },
    stars: [
      { text: 'Sample data on Earth before the storm' },
      { text: 'All photos on Earth too, nothing left on board', test: (t) => t.aboard === 0 },
      { text: 'Everything done one sol early', test: (t) => t.sols <= 2 },
    ],
  },
  explore: { name: 'Exploration', endless: true, goal: 'Targets farther and farther away, with no time limit' },
};

/** Why a mission is lost with this report, or null. sol: the one just ended. */
export function lossOf(def, report, sol) {
  if (def.forgiving) return null;
  if (report.lost) return 'rolled';
  if (def.endless) return null;
  if (report.failure?.reason === 'stuck') return 'stuck';
  if (report.complete) return null;
  if (def.storm) return sol + (report.safe ? 1 : 0) >= def.sols ? 'storm' : null; // a sol in safe mode is a sol less
  if (report.safe) return 'safe';
  return sol >= def.sols ? 'late' : null;
}

/** One boolean per star. tally: { sols, wear, charge, blindSand, aboard }. */
export const starsOf = (def, tally) => def.stars.map((s) => !s.test || s.test(tally));

const KEY = 'mars-mission-control.stars';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };
/** Best result so far, 0 when never completed. */
export const bestOf = (id) => read()[id] ?? 0;
export function remember(id, stars) {
  if (stars <= bestOf(id)) return;
  try { localStorage.setItem(KEY, JSON.stringify({ ...read(), [id]: stars })); } catch { /* private browsing */ }
}
