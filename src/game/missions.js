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
  storm: {
    number: 3, name: 'Prima della tempesta', sols: 3, sample: true, storm: true,
    goal: 'Preleva un campione dal masso e trasmetti i dati prima della tempesta',
    // A dark boulder in the open, toward the storm. goal: 1.5 m from its near side.
    spot: { hirise: { start: { x: 670.95, z: -429.45 }, goal: { x: 681.01, z: -544.08 }, rock: { x: 681.32, z: -547.72 } } },
    stars: [
      { text: 'Dati del campione a Terra prima della tempesta' },
      { text: 'Anche tutte le foto a Terra, niente rimasto a bordo', test: (t) => t.aboard === 0 },
      { text: 'Tutto finito con un sol di anticipo', test: (t) => t.sols <= 2 },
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
