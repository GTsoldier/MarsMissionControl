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

/** The suggested way, only as far as the ground has been photographed. */
export function seen({ mission, knowledge, sim }) {
  const out = [];
  let a = { ...sim.state.position }, gone = 0;
  for (const p of mission.suggestion?.points ?? [mission.goal]) {
    const d = Math.hypot(p.x - a.x, p.z - a.z);
    for (let i = 1; i <= d; i++) {
      const x = a.x + ((p.x - a.x) * i) / d, z = a.z + ((p.z - a.z) * i) / d;
      if (gone + i > 4 && !knowledge.known(x, z)) { if (i > 2) out.push({ x: x - ((p.x - a.x) * 2) / d, z: z - ((p.z - a.z) * 2) / d }); return out; }
    }
    out.push(p);
    gone += d;
    a = p;
  }
  return out;
}

/** Plays a whole mission. how: 'straight', a function of mmc that gives the points, or 'safe' along the suggested way, `reach` metres a sol (or a list, one per sol). Returns every report and the ending. */
export async function play(mmc, id, { how = 'safe', reach = 80, photos = ['navcam'], relays = 2, sols = 5 } = {}) {
  const { mission } = mmc, log = [];
  mission.begin(id);
  await mission.survey.shot.ready;
  for (let i = 0; i < sols; i++) {
    mission.openPlanning();
    await until(mmc, 'plan');
    mission.driveMode = 'visual';
    let at = { ...mmc.sim.state.position }, left = [reach].flat()[i] ?? [reach].flat().at(-1);
    const way = typeof how === 'function' ? how(mmc) : how === 'safe' && mission.suggestion ? mission.suggestion.points : [mission.goal];
    if (mission.goalDistance > 6) for (const p of way) {
      const d = Math.hypot(p.x - at.x, p.z - at.z), t = Math.min(1, left / d);
      mission.add({ type: 'drive', mode: 'visual', x: at.x + (p.x - at.x) * t, z: at.z + (p.z - at.z) * t });
      if ((left -= d) <= 0) break;
      at = p;
    }
    for (const kind of photos) mission.add({ type: 'photo', kind });
    for (let k = 0; k < relays; k++) mission.add({ type: 'relay' });
    const f = mission.forecast, r = await run(mmc);
    log.push({ expected: f.problem?.reason ?? null, ...r, left: +mission.goalDistance.toFixed(0), complete: mission.report.complete, loss: mission.report.loss });
    if (mission.report.complete || mission.report.loss) { mission.finish(); break; }
  }
  return { log, outcome: mission.outcome };
}

/** Mission 3 with one list of steps per sol: 'goal' along the straight line, 'safe' along the suggested way, 'half', or a command. */
export async function storm(mmc, plans) {
  const { mission } = mmc, log = [];
  mission.begin('storm');
  await mission.survey.shot.ready;
  for (const steps of plans) {
    mission.openPlanning();
    await until(mmc, 'plan');
    const { goal } = mission, at = { ...mmc.sim.state.position };
    for (const step of steps) {
      const [name, mode = 'visual'] = typeof step === 'string' ? step.split(' ') : [];
      mission.driveMode = mode;
      if (name === 'goal') mission.add({ type: 'drive', mode, x: goal.x, z: goal.z });
      else if (name === 'half') mission.add({ type: 'drive', mode, x: (at.x + goal.x) / 2, z: (at.z + goal.z) / 2 });
      else if (name === 'safe') mission.followSuggestion();
      else mission.add(step);
    }
    const f = mission.forecast, r = await run(mmc), { report } = mission;
    log.push({ expected: f.problem?.reason ?? 'ok', finish: [+f.finish.toFixed(1), +mission.sequencer.history.at(-1).hour.toFixed(1)], ...r, notes: report.entries.map((e) => e.note ?? '-').join(' '), aboard: report.aboard, drilled: report.drilled, loss: report.loss });
    if (report.complete || report.loss) { mission.finish(); break; }
  }
  return { log, outcome: mission.outcome && { stars: mission.outcome.stars, loss: mission.outcome.loss, sols: mission.outcome.sols } };
}

/** From the start of the endless mission to the plan of the second sol. */
export async function firstSol(mmc) {
  mmc.mission.begin('explore');
  await mmc.mission.survey.shot.ready;
  mmc.mission.openPlanning();
  const plan = choose(mmc, 'safe', ['panorama', 'navcam']), report = await run(mmc);
  mmc.mission.openPlanning();
  await until(mmc, 'plan');
  return { plan, report, goal: +mmc.mission.goalDistance.toFixed(0), trap: mmc.mission.goal.trap };
}
