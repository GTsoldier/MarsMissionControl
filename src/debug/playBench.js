// Plays the mission as a person would, through the same calls as the interface. From the console:
//   const g = await import('/src/debug/playBench.js'); await g.firstSol(__mmc); g.choose(__mmc, 'straight'); await g.run(__mmc)
/** Advances the game to a phase, faster than real time; then freezes it. */
export async function until(mmc, phase, { dt = 0.05, limit = 20000 } = {}) {
  const { mission, session } = mmc;
  delete session.update;
  for (let i = 0; i < limit && mission.phase !== phase; i++) {
    mmc.advance(dt);
    if (i % 20 === 0) await new Promise((done) => { setTimeout(done); });
  }
  session.update = () => {};
  await Promise.all(mission.album.map((p) => p.shot.ready));
  return mission.phase;
}

/** Drives to the destination: 'straight' or along the suggested way ('safe', 'auto'); then pictures and transmission. */
export function choose({ mission }, how, photos = ['navcam', 'panorama']) {
  mission.driveMode = how === 'auto' ? 'auto' : how === 'blind' ? 'blind' : 'visual';
  if (how === 'safe' && mission.suggestion) mission.followSuggestion();
  else mission.add({ type: 'drive', mode: mission.driveMode, x: mission.goal.x, z: mission.goal.z });
  for (const kind of photos) mission.add({ type: 'photo', kind });
  mission.add({ type: 'relay' });
  mission.add({ type: 'relay' });
  const f = mission.forecast;
  return { problem: f.problem?.reason ?? null, unknown: +f.unknown.toFixed(2), dusk: +f.dusk.toFixed(2), commands: mission.commands.length };
}

/** Sends the plan and waits for the report. */
export async function run(mmc) {
  mmc.mission.send();
  await until(mmc, 'report');
  const r = mmc.mission.report;
  return {
    sol: r.sol, reached: r.reached, failure: r.failure?.reason ?? null, away: +r.away.toFixed(1), travelled: +r.travelled.toFixed(1), miss: +r.miss.toFixed(1),
    dusk: [+r.plannedDusk.toFixed(2), +r.dusk.toFixed(2)], wear: +r.wear.toFixed(3), photos: r.received.map((p) => p.kind).join(' '),
  };
}

/** From the briefing to the plan of the second sol. */
export async function firstSol(mmc) {
  mmc.mission.openPlanning();
  const plan = choose(mmc, 'safe', ['panorama', 'navcam']), report = await run(mmc);
  mmc.mission.openPlanning();
  await until(mmc, 'plan');
  return { plan, report, goal: +mmc.mission.goalDistance.toFixed(0), trap: mmc.mission.goal.trap };
}
