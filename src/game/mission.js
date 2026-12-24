// The mission being played (missions.js): menu, briefing, the sol cycle (briefing/report -> night -> planning ->
// uplink -> execution -> downlink), the ending; and the plan being edited.
// No rendering and no DOM: the interface subscribes and calls the methods, the scene reads the state.
import { MISSIONS, SOFT_SAND, lossOf, remember, starsOf } from './missions.js';
import { Sequencer } from '../sim/commands.js';
import { HandDrive } from '../sim/handDrive.js';
import { DAY_START, DAY_END } from '../sim/sol.js';
import { stormAt } from '../sim/storm.js';
import { SAFE_LEVEL, createSystems, level, newSol, sleepUntil } from '../sim/systems.js';

export const PLAN_TIME = 240; // real seconds before the uplink window closes
export const FIRST_PLAN_TIME = 420; // the first sol leaves time to learn
const UPLINK_TIME = 5; // real seconds the light delay is compressed to
const EVENING_TIME = 6, NIGHT_TIME = 6; // real seconds from the last command to sunset, and from there to the morning
const GOAL_RADIUS = 6; // metres
const SPOT_RADIUS = 1.2, SNAP = 2.5; // metres from the place to drill from: near enough, and a click that means it
const ENGULF_TIME = 26; // real seconds the storm takes to run over the rover, on the last page
const FELT = 3; // metres around the rover known without a picture: its wheels have been there
const DOUBT = 0.15; // part of the way never photographed above which a plan is not sound
const DUSK = 17.1; // hour of the opening and of the ending: the sun a few degrees up
const MAX_COMMANDS = 12;

export class Mission {
  /**
   * findGoal(from, visited, stage): search for the next destination, a generator. route(from, to): way on the hazard map.
   * pilot(): the same for the autonomous drive, which learns as it goes.
   * cameras (set later, needs the scene): shoot(kind, info), hazcams(info).
   */
  constructor({ sim, rocks, knowledge, forecaster, findGoal, route, pilot, clock }) {
    Object.assign(this, { sim, rocks, knowledge, forecaster, findGoal, route, pilot, clock });
    this.cameras = null;
    this.survey = null; // picture taken after landing
    this.surveys = {}; // one per mission, kept
    this.onLanding = null; // (set later, needs the scene) takes the first look around, by calling lookAround()
    this.listeners = new Set();
    this.version = 0;
    const { position, heading } = sim.state;
    this.site = { x: position.x, z: position.z, heading }; // landing site
    this.landing = this.site;
    this.id = 'first';
    this.manual = false; // the player drives: no plan and no light delay, each sol is spent at the wheel (handDrive.js)
    this.hand = () => ({}); // (set later, needs the keys) what the driver wants
    this.nextId = 1;
    this.start();
    this.phase = 'menu';
  }

  get def() { return MISSIONS[this.id]; }

  /** From the menu, or again: the rover goes to the start of the mission. */
  begin(id = this.id) {
    this.id = id;
    const spot = this.def.spot?.[this.sim.field.source];
    this.landing = spot ? { ...spot.start, heading: Math.atan2(spot.goal.x - spot.start.x, spot.goal.z - spot.start.z) } : this.site;
    this.sim.place(this.landing.x, this.landing.z, this.landing.heading);
    this.survey = this.surveys[id] ?? null;
    this.start();
    if (!this.survey) this.onLanding?.();
    this.emit();
  }

  /** At any moment: what was going on is dropped. */
  openMenu() {
    if (this.phase === 'menu') return;
    this.begin('first'); // the menu shows the rover at the landing site
    this.phase = 'menu';
    this.emit();
  }

  start() {
    const spot = this.def.spot?.[this.sim.field.source];
    this.visited = [];
    this.search = null;
    if (spot) this.goal = { ...spot.goal, rock: spot.rock && this.rocks.userData.near(spot.rock.x, spot.rock.z, 1, 0.5)[0], distance: Math.hypot(spot.goal.x - spot.start.x, spot.goal.z - spot.start.z) };
    else {
      this.search = this.findGoal(this.landing, this.visited, this.def.sols ? 2 : 0);
      this.seek(true);
    }
    this.arrive = null;
    this.lapsing = null;
    this.outcome = null;
    this.tally = { sols: 0, wear: 0, charge: 0, blindSand: false, travelled: 0, photos: 0, aboard: 0 };
    this.engulf = 0; // the storm over the rover, on the last page
    this.systems = createSystems(1);
    this.sol = 1;
    this.phase = 'briefing';
    this.report = null;
    this.sequencer = null;
    this.reached = false;
    this.used = 0; // sols with an executed plan
    this.driveMode = 'visual';
    this.delay = 11 * 60 + 20;
    const kept = new Set(Object.values(this.surveys).map((s) => s.shot));
    for (const { shot } of this.album ?? []) if (shot?.url && !kept.has(shot)) URL.revokeObjectURL(shot.url);
    this.album = []; // pictures on Earth, oldest first
    this.knowledge.clear();
    this.knowledge.reveal(this.landing.x, this.landing.z, FELT);
    if (this.def.mapped) this.knowledge.reveal((this.landing.x + this.goal.x) / 2, (this.landing.z + this.goal.z) / 2, this.goalDistance / 2 + 15);
    if (this.survey) this.receive(this.survey);
    this.clearPlan();
  }

  /** The first look around, taken by the Navcam after the landing. Resolves once the picture is on the map. */
  async lookAround() {
    const survey = this.surveys[this.id] = { kind: 'navcam', sol: 0, hour: 15.5, shot: this.cameras.shoot('navcam', { sol: 0, hour: 15.5 }) };
    this.survey = survey;
    this.receive(survey);
    return survey.shot.ready.catch(() => { if (this.surveys[this.id] === survey) delete this.surveys[this.id]; });
  }

  /** A picture reaches Earth: into the album, and what it shows onto the map. */
  receive(photo) {
    if (photo.kind === 'sample') return;
    this.album.push(photo);
    photo.shot?.ready?.then(({ scan }) => {
      if (!this.album.includes(photo)) return; // the mission was restarted meanwhile
      this.knowledge.merge(scan);
      if (this.phase === 'plan') this.replan(); // elsewhere the forecast is the one that was sent
      this.emit();
    }).catch(() => {});
  }

  subscribe = (fn) => { this.listeners.add(fn); return () => this.listeners.delete(fn); };
  snapshot = () => this.version;
  emit() { this.version++; for (const fn of this.listeners) fn(); }

  // ---- planning
  clearPlan() {
    this.commands = [];
    this.selected = null;
    this.moving = false;
    this.replan();
  }

  replan() {
    const { position, heading } = this.sim.state;
    this.forecast = this.forecaster.run(this.commands, { x: position.x, z: position.z, heading }, this.systems, this.target);
    this.suggestion = this.suggest();
    this.planVersion = (this.planVersion ?? 0) + 1;
  }

  /**
   * The safest way to the destination on the hazard map: { points, length, risk, from, keep }. It starts where the last good
   * command ends; keep: how many commands to keep. When the plan gets there but over doubtful ground, a whole new way
   * from the start; null when the plan is sound, or is already that way.
   */
  suggest() {
    if (this.phase !== 'plan' || !this.route) return null;
    const { forecast: f, goal, commands } = this, bad = f.problem?.index ?? commands.length;
    if (['power', 'time'].includes(f.problem?.reason)) return null; // another way does not help
    if (f.problem && commands[bad].type !== 'drive' && commands[bad].type !== 'turn') return null;
    const at = bad < commands.length ? f.path[bad ? f.results[bad - 1].end : 0] : f.end;
    if (Math.hypot(goal.x - at.x, goal.z - at.z) >= this.radius) return { ...this.route(at, goal), from: { x: at.x, z: at.z }, keep: bad };
    if (f.unknown < DOUBT && !f.rock && f.maxTilt < 18) return null;
    const drives = commands.filter((c) => c.type === 'drive'), start = f.path[0];
    if (drives.some((c) => c.mode === 'auto')) return null; // it finds the way by itself
    const way = this.route(start, goal);
    const same = drives.length === way.points.length && way.points.every((p, i) => Math.hypot(p.x - drives[i].x, p.z - drives[i].z) < 1);
    return same ? null : { ...way, from: { x: start.x, z: start.z }, keep: 0 };
  }

  /** Puts the suggested way into the plan, before the pictures and the transmission that follow the last drive. */
  followSuggestion() {
    const s = this.suggestion;
    if (!s) return;
    this.edit(() => {
      const kept = this.commands.filter((c, i) => i < s.keep || (c.type !== 'drive' && c.type !== 'turn'));
      const at = kept.findLastIndex((c) => c.type === 'drive' || c.type === 'turn') + 1;
      const leading = at || kept.findIndex((c) => c.type !== 'wait'); // after the waits, if nothing moves yet
      const drives = (this.driveMode === 'auto' ? s.points.slice(-1) : s.points) // the autonomous drive finds the same way by itself
        .slice(0, MAX_COMMANDS - kept.length).map(({ x, z }) => ({ type: 'drive', mode: this.driveMode, x, z, id: this.nextId++ }));
      kept.splice(leading < 0 ? kept.length : leading, 0, ...drives);
      this.commands = kept;
      this.selected = null;
      this.moving = false;
    });
  }

  edit(fn) {
    if (this.phase !== 'plan') return;
    fn();
    this.replan();
    this.emit();
  }

  /** The rock to drill, if the mission asks for it. */
  get target() { return this.def.sample ? this.goal.rock ?? null : null; }

  /** How close to the destination counts: the arm needs the right spot. */
  get radius() { return this.def.sample ? SPOT_RADIUS : GOAL_RADIUS; }

  /** Where the storm is, in the mission that has one. */
  get storm() {
    if (!this.def.storm || this.phase === 'menu') return null;
    return this.phase === 'briefing' ? stormAt(0, 16) : stormAt(this.sol, this.phase === 'end' ? DUSK : this.systems.hour, this.engulf);
  }

  /** A click on the ground: moves the selected waypoint if asked to, otherwise adds one. */
  pick(x, z) {
    if (this.def.sample && Math.hypot(x - this.goal.x, z - this.goal.z) < SNAP) ({ x, z } = this.goal);
    this.edit(() => {
      const target = this.moving && this.commands.find((c) => c.id === this.selected);
      if (target) { target.x = x; target.z = z; this.moving = false; return; }
      this.insert({ type: 'drive', mode: this.driveMode, x, z });
    });
  }

  insert(command) {
    if (this.commands.length >= MAX_COMMANDS) return;
    const c = { ...command, id: this.nextId++ };
    this.commands = [...this.commands, c];
    this.selected = c.id;
    this.moving = false;
  }

  get full() { return this.commands.length >= MAX_COMMANDS; }

  add(command) { this.edit(() => this.insert(command)); }

  change(id, values) {
    this.edit(() => {
      this.commands = this.commands.map((c) => (c.id === id ? { ...c, ...values } : c));
      if (values.mode) this.driveMode = values.mode; // the next waypoints follow the last choice
    });
  }

  remove(id) {
    this.edit(() => {
      const i = this.commands.findIndex((c) => c.id === id);
      this.commands = this.commands.filter((c) => c.id !== id);
      this.selected = this.commands[Math.min(i, this.commands.length - 1)]?.id ?? null;
      this.moving = false;
    });
  }

  shift(id, by) {
    this.edit(() => {
      const list = [...this.commands], i = list.findIndex((c) => c.id === id), j = i + by;
      if (j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      this.commands = list;
    });
  }

  select(id) { this.selected = this.selected === id ? null : id; this.moving = false; this.emit(); }

  startMoving() { this.moving = !this.moving; this.emit(); }

  // ---- phases
  /** From the briefing straight to the plan; from a report, through the night. */
  openPlanning() {
    if (this.phase === 'briefing') { this.plan(); return; }
    if (this.phase !== 'report' || this.report.loss || this.report.complete) return;
    if (this.report.lost) { const { x, z, heading } = this.before; this.sim.place(x, z, heading); } // the tutorial forgives: back to the morning
    const sols = this.report.safe ? 2 : 1; // in safe mode the rover only charges for a whole sol
    if (this.report.reached && this.def.endless) this.nextGoal();
    this.night = { from: level(this.systems), sols, sol: this.sol + sols };
    this.lapse('night', DAY_START + 24 * sols, NIGHT_TIME + 2 * (sols - 1), () => {
      this.sol += sols;
      newSol(this.systems, this.sol);
      this.report = null;
      this.plan();
    });
  }

  plan() {
    this.seek(true);
    this.sequencer = null;
    if (this.manual) { this.commands = []; this.replan(); this.execute(); return; }
    this.phase = 'plan';
    this.left = this.sol === 1 ? FIRST_PLAN_TIME : PLAN_TIME;
    this.clearPlan();
    this.emit();
  }

  /** Looks for the next destination a little at a time, while the night goes by. */
  nextGoal() {
    const { position: p } = this.sim.state;
    this.visited.push(this.goal);
    this.search = this.findGoal({ x: p.x, z: p.z }, this.visited, this.visited.length);
    this.reached = false;
  }

  /** One step of the search, or all that is left of it. */
  seek(all = false) {
    while (this.search) {
      const { done, value } = this.search.next();
      if (done) { this.goal = value; this.search = null; }
      if (!all) return;
    }
  }

  send() {
    if (this.phase !== 'plan' || !this.commands.length) return;
    this.travel('uplink', UPLINK_TIME, () => this.execute());
  }

  /** A phase that lasts some real seconds, then moves on by itself. */
  travel(phase, seconds, then) {
    this.moving = false;
    this.selected = null;
    this.progress = 0;
    this.travelTime = seconds;
    this.arrive = then;
    this.phase = phase;
    this.emit();
  }

  /** The rover sleeps while the sun runs to the given hour. */
  lapse(phase, hour, seconds, then) {
    this.lapsing = { from: this.systems.hour, to: hour };
    this.travel(phase, seconds, () => { sleepUntil(this.systems, hour); this.lapsing = null; then(); });
  }

  execute() {
    this.phase = 'run';
    this.before = { ...this.sim.state.position, heading: this.sim.state.heading, level: level(this.systems), wear: this.systems.wear };
    const options = {
      route: this.pilot(), shoot: (kind) => this.cameras?.shoot(kind, { sol: this.sol, hour: this.systems.hour, sight: this.storm?.sight }),
      target: this.target,
    };
    this.sequencer = this.manual ? new HandDrive(this.sim, this.rocks, this.systems, () => this.hand(), options) : new Sequencer(this.sim, this.rocks, this.commands, this.systems, options);
    this.commands = this.sequencer.commands;
    this.hazcams = [];
    this.clock.debt = 0;
    this.emit();
  }

  /** Real time goes by. The physics itself is advanced by the clock, through step(). */
  tick(dt) {
    const said = this.second;
    if (this.phase === 'end' && this.def.storm) this.engulf = Math.min(1, this.engulf + dt / ENGULF_TIME);
    if (this.phase === 'plan') {
      this.left = Math.max(0, this.left - dt);
      this.second = Math.ceil(this.left);
      if (this.left === 0) this.miss();
      else if (this.second !== said) this.emit();
    } else if (this.arrive) {
      this.progress = Math.min(1, this.progress + dt / this.travelTime);
      this.seek();
      if (this.lapsing) sleepUntil(this.systems, this.lapsing.from + (this.lapsing.to - this.lapsing.from) * this.progress);
      if (this.progress < 1) { this.emit(); return; }
      const next = this.arrive;
      this.arrive = null;
      next();
    } else if (this.phase === 'run') {
      this.pulse = (this.pulse ?? 0) + dt;
      if (this.sequencer.done) {
        const { sol } = this, { hour } = this.systems;
        this.hazcams = (this.cameras?.hazcams({ sol, hour }) ?? []).map((shot) => ({ kind: 'hazcam', sol, hour, shot }));
        this.evening = level(this.systems); this.lapse('downlink', DAY_END, EVENING_TIME, () => this.debrief());
      } else if (this.pulse > 0.15) { this.pulse = 0; this.emit(); }
    }
  }

  step = () => this.sequencer?.step() ?? false;

  /** At the wheel: a photo, a pass, the arm or a rest, now. */
  order(command) {
    if (this.phase === 'run' && this.manual && this.sequencer.order({ ...command, id: this.nextId++ })) this.emit();
  }

  /** At the wheel: enough for today. */
  endSol() {
    if (this.phase !== 'run' || !this.manual) return;
    this.sequencer.stop();
    this.emit();
  }

  /** How far the objective is: at the target, the picture or the sample on board, and on Earth. */
  get objective() {
    const { photo, sample } = this.def, { memory } = this.systems, wanted = (k) => k.kind === photo && Math.hypot(this.goal.x - k.x, this.goal.z - k.z) < GOAL_RADIUS;
    const data = sample ? memory.find((k) => k.kind === 'sample') : memory.filter(wanted).sort((a, b) => b.sent - a.sent)[0];
    const there = this.goalDistance < this.radius, have = !!data || !!this.systems.sampled;
    return { there: there || have, have, sent: !!data && data.sent >= data.size };
  }

  /** The window closed without a plan: the rover sits still for a sol. */
  miss() {
    const planned = this.commands.length;
    this.commands = [];
    this.lapse('idle', DAY_END, EVENING_TIME, () => {
      this.report = { missed: true, sol: this.sol, planned, safe: false };
      Object.assign(this.tally, { sols: this.sol, charge: level(this.systems) });
      this.report.loss = lossOf(this.def, this.report, this.sol);
      this.phase = 'report';
      this.replan();
      this.emit();
    });
  }

  /** Downlink complete: what happened, against what was expected. */
  debrief() {
    const { sequencer: q, sim, forecast, goal, before } = this, s = sim.state, p = s.position;
    const { tally } = this, { sand } = sim.field.surface;
    if (q.path.some((k) => !this.knowledge.known(k.x, k.z) && sand.bilinear(k.x, k.z) > SOFT_SAND)) tally.blindSand = true;
    q.path.forEach((k) => this.knowledge.reveal(k.x, k.z, FELT));
    this.knowledge.reveal(p.x, p.z, FELT);
    // Pictures count once they are on Earth. The small ones of the hazard cameras come with the telemetry.
    const { systems } = this, received = [...systems.memory.filter((k) => k.sent >= k.size), ...this.hazcams];
    systems.memory = systems.memory.filter((k) => k.sent < k.size);
    const dusk = level(systems);
    this.used++;
    const away = Math.hypot(goal.x - p.x, goal.z - p.z);
    this.reached = away < this.radius && !sim.rolled;
    this.report = {
      sol: this.sol, failure: q.failure, reached: this.reached, lost: sim.rolled, away,
      travelled: q.travelled, straight: Math.hypot(p.x - before.x, p.z - before.z), duration: q.time,
      miss: Math.hypot(forecast.end.x - p.x, forecast.end.z - p.z), foreseen: !!forecast.problem,
      planned: { travelled: forecast.travelled, duration: forecast.duration, maxTilt: forecast.maxTilt, maxSlip: forecast.maxSlip },
      wear: systems.wear, worn: systems.wear - before.wear, plannedWear: forecast.wear - before.wear,
      maxTilt: Math.max(0, q.maxTilt ?? 0, ...q.log.map((l) => l.maxTilt)), maxSlip: Math.max(0, q.maxSlip ?? 0, ...q.log.map((l) => l.maxSlip)),
      manual: this.manual,
      entries: this.commands.map((c, i) => ({ ...c, ...q.log[i] })),
      path: q.path, stuck: s.sink > 0.08,
      received, aboard: systems.memory.length, before: before.level, evening: this.evening, dusk, plannedDusk: forecast.dusk,
      safe: dusk < SAFE_LEVEL && !sim.rolled,
    };
    const { photo } = this.def, wanted = (k) => k.kind === photo && Math.hypot(goal.x - k.x, goal.z - k.z) < GOAL_RADIUS;
    const { sample } = this.def, data = received.some((k) => k.kind === 'sample');
    const complete = !this.def.endless && !sim.rolled && (sample ? data : photo ? received.some(wanted) : this.reached);
    const drilled = !!sample && q.log.some((l, i) => this.commands[i].type === 'sample' && l.status === 'done' && !l.note);
    Object.assign(this.report, { complete, drilled, sampled: !!systems.sampled, waiting: sample ? !!systems.sampled && !data : !!photo && systems.memory.some(wanted) });
    this.report.loss = lossOf(this.def, this.report, this.sol);
    Object.assign(tally, { sols: this.sol, wear: systems.wear, charge: dusk, travelled: tally.travelled + q.travelled, photos: tally.photos + received.filter((k) => k.kind !== 'sample').length, aboard: systems.memory.length });
    this.phase = 'report';
    received.forEach((k) => this.receive(k));
    this.emit();
  }

  /** The last page: how it went, after the report that decided it. */
  finish() {
    const r = this.report;
    if (this.phase !== 'report' || !(r.complete || r.loss)) return;
    const stars = r.complete ? starsOf(this.def, this.tally) : [];
    this.outcome = { ...this.tally, loss: r.complete ? null : r.loss, stars, count: stars.filter(Boolean).length };
    if (r.complete) remember(this.id, this.outcome.count);
    this.phase = 'end';
    this.emit();
  }

  get goalDistance() {
    const { position: p } = this.sim.state;
    return Math.hypot(this.goal.x - p.x, this.goal.z - p.z);
  }

  /** Local time that lights the scene. The briefing has the light of the evening before. */
  get hour() { return this.phase === 'menu' || this.phase === 'end' ? DUSK : this.phase === 'briefing' ? DAY_END : this.systems.hour; }
}

const STAGES = [[50, 78], [75, 130], [110, 175]]; // metres to the first destination, the second, the others

const TRIES = 150; // destinations examined for a hidden danger
const DANGERS = ['rock', 'tilt', 'slip', 'stuck', 'rolled'];

/**
 * A destination: a boulder with a gentle way to it, as seen from orbit; the goal is a spot a few metres short of it. The
 * first is easy. The others are chosen so that seeing matters: the straight line, fine on the orbital map, is stopped by
 * something only a picture shows, and a safe way around exists; better still when the way suggested from the orbital map
 * runs into it too. The ground itself is never changed.
 * world: field and rocks; orbit, truth: { route, forecaster } with nothing photographed and, for truth, everything known
 * around reveal(x, z, r). visited: goals already reached, not to be offered again. A generator: it stops after each
 * destination examined (about 25 ms), so that the search can be spread over many frames.
 */
export function* searchGoal({ field, rocks, orbit, truth }, start, visited = [], stage = 0) {
  const [least, most] = STAGES[Math.min(stage, STAGES.length - 1)], limit = field.size / 2 - 60, found = [];
  for (const r of rocks.userData.near(start.x, start.z, most, stage ? 0.55 : 0.8)) {
    const d = Math.hypot(r.x - start.x, r.z - start.z);
    if (d < least || Math.max(Math.abs(r.x), Math.abs(r.z)) > limit) continue;
    if (visited.some((g) => Math.hypot(g.x - r.x, g.z - r.z) < 40)) continue;
    // Which side of the boulder to stop at: the near one, or also the flanks.
    for (const side of stage ? [0, 1, -1] : [0]) {
      const a = Math.atan2(start.x - r.x, start.z - r.z) + side, gx = r.x + Math.sin(a) * (r.size + 3), gz = r.z + Math.cos(a) * (r.size + 3);
      const stop = Math.hypot(gx - start.x, gz - start.z), ux = (gx - start.x) / stop, uz = (gz - start.z) / stop;
      let steepest = 0;
      for (let s = 2; s < stop; s += 2) {
        const x = start.x + ux * s, z = start.z + uz * s;
        const across = (field.coarseAt(x + 1.5, z) - field.coarseAt(x - 1.5, z)) / 3, along = (field.coarseAt(x, z + 1.5) - field.coarseAt(x, z - 1.5)) / 3;
        steepest = Math.max(steepest, Math.hypot(across, along));
      }
      found.push({ x: gx, z: gz, rock: r, distance: stop, steepest, cost: Math.max(0, steepest - 0.2) * 20 - Math.min(r.size, 1.6) });
    }
  }
  found.sort((a, b) => a.cost - b.cost);
  if (!found.length) return { x: start.x + (start.x > 0 ? -40 : 40), z: start.z + (start.z > 0 ? -40 : 40), distance: 56 };
  if (stage === 0 || !truth) return found[0];

  const from = { x: start.x, z: start.z, heading: Math.atan2(found[0].x - start.x, found[0].z - start.z) };
  const danger = ({ forecaster }, points, aside = 0) => {
    const at = { ...from, x: from.x + aside * Math.cos(from.heading), z: from.z - aside * Math.sin(from.heading) };
    const { problem } = forecaster.run(points.map((p) => ({ type: 'drive', mode: 'visual', x: p.x, z: p.z })), at, createSystems(1));
    return problem && DANGERS.includes(problem.reason) ? problem.reason : null;
  };
  let sound = null, narrow = null, plain = null;
  for (const goal of found.slice(0, TRIES)) {
    yield;
    truth.reveal((start.x + goal.x) / 2, (start.z + goal.z) / 2, goal.distance / 2 + 25);
    if (danger(truth, truth.route(from, goal).points)) continue; // no safe way that we know of
    // A danger that a step aside avoids is luck, not a decision.
    const trap = danger(orbit, [goal]) ? null : danger(truth, [goal]);
    if (trap) {
      goal.trap = trap;
      const wide = danger(truth, [goal], 0.7) && danger(truth, [goal], -0.7);
      goal.deep = !!danger(truth, orbit.route(from, goal).points);
      if (wide && goal.deep) return goal;
      if (wide) plain ??= goal; else narrow ??= goal;
    }
    sound ??= goal;
  }
  return plain ?? narrow ?? sound ?? found[0];
}

/** The same search, all at once. */
export function pickGoal(...args) {
  const search = searchGoal(...args);
  for (;;) { const { done, value } = search.next(); if (done) return value; }
}
