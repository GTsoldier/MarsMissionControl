// The missions of the game (docs/GAME-DESIGN.md, "Le 3 missioni della v1"): where, what for, how they are lost, what each star
// asks. No rendering and no DOM. The rules are applied by Mission.

export const SOFT_SAND = 0.75; // sand softer than this is a trap (soil.js)
export const GOOD_CHARGE = 0.3; // battery at the end that earns a star

/**
 * spot: start and goal on the real terrain, by source of the heightfield; without it the rover starts from the landing site
 * and the goal is searched. sols: how many there are. photo: the picture wanted from the goal, on Earth.
 * mapped: the ground up to the goal was photographed during the descent, so that nothing depends on luck.
 * forgiving: a tutorial, nothing is final. endless: a new goal after each.
 * stars: the first is for getting there; each of the others has test(tally).
 */
export const MISSIONS = {
  first: {
    number: 1, name: 'Primo sol', photo: 'panorama', forgiving: true, mapped: true,
    goal: 'Raggiungi il masso a 60 m e scatta un panorama',
    stars: [
      { text: 'Panorama arrivato a Terra' },
      { text: 'Tutto in un solo sol', test: (t) => t.sols <= 1 },
      { text: 'Nessuna roccia appuntita urtata', test: (t) => t.wear === 0 },
    ],
  },
  crest: {
    number: 2, name: 'La cresta', sols: 3,
    goal: 'Porta il rover in cima alla cresta, a 200 m, entro 3 sol',
    // A real crest: from orbit the straight line looks fine, but it crosses soft sand after 60 m.
    spot: { hirise: { start: { x: -237, z: 214 }, goal: { x: -96, z: 72 } } },
    stars: [
      { text: 'Rover sulla cima entro 3 sol' },
      { text: 'Mai su sabbia soffice non fotografata prima', test: (t) => !t.blindSand },
      { text: `Batteria oltre il ${GOOD_CHARGE * 100} % alla fine`, test: (t) => t.charge > GOOD_CHARGE },
    ],
  },
  explore: { name: 'Esplorazione', endless: true, goal: 'Obiettivi sempre più lontani, senza limiti di tempo' },
};

/** Why a mission is lost with this report, or null. sol: the one just ended. */
export function lossOf(def, report, sol) {
  if (def.forgiving) return null;
  if (report.lost) return 'rolled';
  if (def.endless) return null;
  if (report.failure?.reason === 'stuck') return 'stuck';
  if (report.complete) return null;
  if (report.safe) return 'safe';
  return sol >= def.sols ? 'late' : null;
}

/** One boolean per star. tally: { sols, wear, charge, blindSand }. */
export const starsOf = (def, tally) => def.stars.map((s) => !s.test || s.test(tally));

const KEY = 'mars-mission-control.stars';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };
/** Best result so far, 0 when never completed. */
export const bestOf = (id) => read()[id] ?? 0;
export function remember(id, stars) {
  if (stars <= bestOf(id)) return;
  try { localStorage.setItem(KEY, JSON.stringify({ ...read(), [id]: stars })); } catch { /* private browsing */ }
}
