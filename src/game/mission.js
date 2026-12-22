// One mission: the sol cycle (briefing/report -> planning -> uplink -> execution -> downlink) and the plan being edited.
// No rendering and no DOM: the interface subscribes and calls the methods, the scene reads the state.
import { Sequencer } from '../sim/commands.js';

export const PLAN_TIME = 240; // real seconds before the uplink window closes
export const FIRST_PLAN_TIME = 420; // the first sol leaves time to learn
const UPLINK_TIME = 5, DOWNLINK_TIME = 4; // real seconds the light delay is compressed to
const GOAL_RADIUS = 6; // metres
const KNOWN_AT_REST = 30, KNOWN_ON_THE_WAY = 14; // metres mapped around the rover, until tappa 5 brings the cameras
const MAX_COMMANDS = 12;

export class Mission {
  constructor({ sim, rocks, knowledge, forecaster, goal, clock }) {
    Object.assign(this, { sim, rocks, knowledge, forecaster, goal, clock });
    this.listeners = new Set();
    this.version = 0;
    const { position, heading } = sim.state;
    this.landing = { x: position.x, z: position.z, heading };
    this.nextId = 1;
    this.start();
  }

  start() {
    this.sol = 1;
    this.phase = 'briefing';
    this.report = null;
    this.sequencer = null;
    this.reached = false;
    this.used = 0; // sols with an executed plan
    this.driveMode = 'visual';
    this.delay = 11 * 60 + 20;
    this.knowledge.cells.fill(0);
    this.knowledge.reveal(this.landing.x, this.landing.z, KNOWN_AT_REST);
    this.clearPlan();
  }

  restart() {
    this.sim.place(this.landing.x, this.landing.z, this.landing.heading);
    this.start();
    this.emit();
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
    this.forecast = this.forecaster.run(this.commands, { x: position.x, z: position.z, heading });
    this.planVersion = (this.planVersion ?? 0) + 1;
  }

  edit(fn) {
    if (this.phase !== 'plan') return;
    fn();
    this.replan();
    this.emit();
  }

  /** A click on the ground: moves the selected waypoint if asked to, otherwise adds one. */
  pick(x, z) {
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
  openPlanning() {
    if (this.phase === 'report') { this.sol++; this.report = null; }
    this.sequencer = null;
    this.phase = 'plan';
    this.left = this.sol === 1 ? FIRST_PLAN_TIME : PLAN_TIME;
    this.clearPlan();
    this.emit();
  }

  send() {
    if (this.phase !== 'plan' || !this.commands.length) return;
    this.travel('uplink', UPLINK_TIME);
  }

  travel(phase, seconds) {
    this.phase = phase;
    this.moving = false;
    this.selected = null;
    this.progress = 0;
    this.travelTime = seconds;
    this.emit();
  }

  execute() {
    this.phase = 'run';
    this.before = { ...this.sim.state.position };
    this.sequencer = new Sequencer(this.sim, this.rocks, this.commands);
    this.clock.debt = 0;
    this.emit();
  }

  /** Real time goes by. The physics itself is advanced by the clock, through step(). */
  tick(dt) {
    const said = this.second;
    if (this.phase === 'plan') {
      this.left = Math.max(0, this.left - dt);
      this.second = Math.ceil(this.left);
      if (this.left === 0) this.miss();
      else if (this.second !== said) this.emit();
    } else if (this.phase === 'uplink' || this.phase === 'downlink') {
      this.progress = Math.min(1, this.progress + dt / this.travelTime);
      if (this.progress < 1) this.emit();
      else if (this.phase === 'uplink') this.execute();
      else this.debrief();
    } else if (this.phase === 'run') {
      this.pulse = (this.pulse ?? 0) + dt;
      if (this.sequencer.done) this.travel('downlink', DOWNLINK_TIME);
      else if (this.pulse > 0.15) { this.pulse = 0; this.emit(); }
    }
  }

  step = () => this.sequencer?.step() ?? false;

  /** The window closed without a plan: the rover sits still for a sol. */
  miss() {
    this.report = { missed: true, sol: this.sol, planned: this.commands.length };
    this.phase = 'report';
    this.commands = [];
    this.replan();
    this.emit();
  }

  /** Downlink complete: what happened, against what was expected. */
  debrief() {
    const { sequencer: q, sim, forecast, goal, before } = this, s = sim.state, p = s.position;
    q.path.forEach((k) => this.knowledge.reveal(k.x, k.z, KNOWN_ON_THE_WAY));
    this.knowledge.reveal(p.x, p.z, KNOWN_AT_REST);
    this.used++;
    const away = Math.hypot(goal.x - p.x, goal.z - p.z);
    this.reached = away < GOAL_RADIUS && !sim.rolled;
    this.report = {
      sol: this.sol, failure: q.failure, reached: this.reached, lost: sim.rolled, away,
      travelled: q.travelled, straight: Math.hypot(p.x - before.x, p.z - before.z), duration: q.time,
      miss: Math.hypot(forecast.end.x - p.x, forecast.end.z - p.z), foreseen: !!forecast.problem,
      planned: { travelled: forecast.travelled, duration: forecast.duration, maxTilt: forecast.maxTilt, maxSlip: forecast.maxSlip },
      maxTilt: Math.max(0, ...q.log.map((l) => l.maxTilt)), maxSlip: Math.max(0, ...q.log.map((l) => l.maxSlip)),
      entries: this.commands.map((c, i) => ({ ...c, ...q.log[i] })),
      path: q.path, stuck: s.sink > 0.08,
    };
    this.phase = 'report';
    this.emit();
  }

  get goalDistance() {
    const { position: p } = this.sim.state;
    return Math.hypot(this.goal.x - p.x, this.goal.z - p.z);
  }

  get over() { return this.phase === 'report' && !!(this.report.lost || this.report.reached); }
}

/**
 * A destination for the first mission: a boulder 50-75 m away with a gentle, mostly clear way to it. The goal is a spot
 * a few metres short of the boulder.
 */
export function pickGoal(field, rocks, start) {
  let best = null, bestCost = Infinity;
  for (const r of rocks.userData.near(start.x, start.z, 78, 0.8)) {
    const d = Math.hypot(r.x - start.x, r.z - start.z);
    if (d < 50) continue;
    const ux = (r.x - start.x) / d, uz = (r.z - start.z) / d, stop = d - r.size - 3;
    let steepest = 0;
    for (let s = 2; s < stop; s += 2) {
      const x = start.x + ux * s, z = start.z + uz * s;
      const a = (field.coarseAt(x + 1.5, z) - field.coarseAt(x - 1.5, z)) / 3, b = (field.coarseAt(x, z + 1.5) - field.coarseAt(x, z - 1.5)) / 3;
      steepest = Math.max(steepest, Math.hypot(a, b));
    }
    const cost = Math.max(0, steepest - 0.2) * 20 - Math.min(r.size, 1.6);
    if (cost < bestCost) { bestCost = cost; best = { x: start.x + ux * stop, z: start.z + uz * stop, rock: r, distance: stop, steepest }; }
  }
  return best ?? { x: start.x + 40, z: start.z + 40, distance: 56 };
}
