// Connects the mission to the world: which camera each phase uses, the keys, free driving, and time passing.
//   G  free driving; there, WASD switch between rover and camera      Esc  back to the mission; there, pause
//   M  hazard map     N  sound on and off
//   C  film camera / chase     + -  time     R  rover upright (free driving)     H  see rover and destination
import { FreeDrive } from '../sim/freeDrive.js';
import { sunAt, DAY_END } from '../sim/sol.js';
import { STORM_FROM } from '../sim/storm.js';
import { Director } from '../camera/director.js';

const FREE_SCALE = 30, RUN_SCALE = 60, AWAY_SCALE = 180; // nothing to watch while the rover is out of sight: time goes faster
const KEY = 'mars-mission-control.operations';

export class Session {
  constructor({ mission, sim, clock, explorer, field }) {
    Object.assign(this, { mission, sim, clock, explorer });
    this.free = new FreeDrive(sim);
    this.director = new Director(explorer, field, sim);
    this.onStep = null; // after every physics step
    this.tracks = null; // { mark, rewind, clear } of the wheel tracks
    this.phase = mission.phase;
    this.hazards = true; // hazard map shown while planning
    this.viewing = null; // picture of the album on screen
    this.pulse = 0;
    this.paused = false;
    // Real operations: the player only sends orders. No free driving, and nothing is seen or heard of the rover from the
    // moment it starts until its data are on Earth. The simulation does not know about it.
    try { this.remote = localStorage.getItem(KEY) === 'real'; } catch { this.remote = false; }
    clock.scale = FREE_SCALE;
    this.rover = () => { const { position, heading } = sim.state; return { x: position.x, z: position.z, heading }; };
    explorer.onTake = () => {
      if (!this.director.on) return;
      this.director.stop();
      explorer.followFromHere(this.rover);
      mission.emit();
    };
    mission.subscribe(() => { if (mission.phase !== this.phase) this.enter(mission.phase); });
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range') return;
      this.key(e);
    });
  }

  key(e) {
    const { mission, free } = this;
    if (e.code !== 'KeyN' && document.querySelector('#ui [role=dialog]')) return; // a page over the game: its keys are not for the rover
    if (e.code === 'KeyG') { if (free.active) this.steer(!free.steering); else this.startFree(); }
    else if (e.code === 'Escape') { if (free.active) this.endFree(); else if (mission.moving) mission.startMoving(); else this.pause(true); }
    else if (e.code === 'KeyC') this.toggleCamera();
    else if (e.code === 'KeyR' && free.active) free.recover();
    else if (e.code === 'KeyH') this.overview();
    else if (e.code === 'KeyM') this.toggleHazards();
    else if (e.code === 'KeyN') this.sound?.toggle();
    else if (e.key === '+' || e.key === '=') this.changeTime(1);
    else if (e.key === '-') this.changeTime(-1);
    else if ((e.code === 'Delete' || e.code === 'Backspace') && mission.selected && !free.active) mission.remove(mission.selected);
  }

  setRemote(on) {
    this.remote = on;
    try { localStorage.setItem(KEY, on ? 'real' : 'live'); } catch { /* not remembered */ }
    this.mission.emit();
  }

  /** The rover is working and Earth does not know how it is going. */
  get away() { return this.remote && ['run', 'downlink'].includes(this.mission.phase); }

  // ---- pause: nothing moves, and the map is covered, or the radio window would mean nothing
  get canPause() { return !this.free.active && !['menu', 'briefing', 'end'].includes(this.mission.phase); }

  pause(on) {
    if (on === this.paused || on && !this.canPause) return;
    this.paused = on;
    this.explorer.freeze(on);
    this.sound?.rest();
    this.mission.emit();
  }

  /** Leaves the mission, whatever is going on. */
  quit() { this.pause(false); this.mission.openMenu(); }

  toggleHazards() { this.hazards = !this.hazards; this.mission.emit(); }

  /** Shows a picture of the album; null closes the viewer. */
  view(index) {
    const { album } = this.mission;
    this.viewing = index === null ? null : Math.max(0, Math.min(album.length - 1, index));
    this.mission.emit();
  }

  changeTime(dir) { if (this.away) return; this.clock.change(dir); this.mission.emit(); }

  // ---- free driving
  get canDrive() { return !this.remote && ['briefing', 'plan', 'report'].includes(this.mission.phase) && !this.mission.report?.lost; }

  startFree() {
    if (!this.canDrive) return;
    this.saved = this.rover(); // the mission's rover goes back here at the end
    this.tracks?.mark();
    this.free.set(true);
    this.clock.scale = FREE_SCALE;
    this.steer(true);
  }

  /** Who gets WASD: the rover (true) or the camera (false). */
  steer(on) {
    this.free.set(true, on);
    this.explorer.walk = !on;
    this.explorer.keys.clear();
    if (on) this.explorer.follow(this.rover);
    this.mission.emit();
  }

  endFree() {
    this.free.set(false);
    this.explorer.walk = true;
    this.tracks?.rewind();
    this.sim.place(this.saved.x, this.saved.z, this.saved.heading);
    this.mission.replan();
    this.enter(this.mission.phase);
    this.mission.emit();
  }

  // ---- cameras
  enter(phase) {
    this.phase = phase;
    this.viewing = null;
    const { explorer, director } = this;
    if (this.away) { // the camera stays over the plan
      if (phase === 'run') { this.clock.scale = AWAY_SCALE; this.overview(); }
      return;
    }
    if (phase === 'run') { this.clock.scale = RUN_SCALE; explorer.follow(null); director.start(); return; }
    director.stop();
    explorer.follow(null);
    if (phase === 'menu') { this.tracks?.clear(); explorer.flyTo(this.opening()); }
    else if (phase === 'end') explorer.flyTo(this.opening(this.mission.storm ? STORM_FROM : undefined), 1.8);
    else if (phase === 'briefing') { this.tracks?.clear(); explorer.flyTo(this.mission.def.spot ? this.departure() : explorer.home); }
    else if (phase === 'plan' || phase === 'report') this.overview();
    else if (phase === 'downlink' || phase === 'idle' || phase === 'night') this.sunset();
  }

  /** Planning: rover and destination in one view, from behind the rover. Report: the drive just done, beside the card. */
  overview() {
    if (this.director.on || this.free.active || ['menu', 'end'].includes(this.mission.phase)) return;
    const { goal, phase, report, before } = this.mission, r = this.away ? before : this.rover(), done = phase === 'report' && !report.missed;
    const from = done ? before : r, to = done ? r : goal;
    const dx = to.x - from.x, dz = to.z - from.z, d = Math.hypot(dx, dz), yaw = Math.atan2(-dx, -dz) + 0.4;
    const far = Math.min(1, Math.max(0, d - 130) / 70); // a long way needs a higher view, or the rover ends up under the plan
    const along = done ? 0.55 : 0.24 - 0.09 * far, dist = done ? Math.max(24, 16 + d * 1.5) : Math.max(34, 22 + d * (1.35 + 0.3 * far));
    const aside = done ? -0.17 * dist : 0; // the card covers the left
    this.explorer.flyTo({
      x: from.x + dx * along + Math.cos(yaw) * aside, z: from.z + dz * along - Math.sin(yaw) * aside, lift: 0, yaw, pitch: 0.6, dist,
    }, 2);
  }

  /** The rover against the last light, or against the storm, on the right; the page is on the left and the light in between. */
  opening(behind = sunAt(DAY_END)) {
    const r = this.rover(), yaw = Math.atan2(-behind.x, -behind.z) - 0.05, dist = 11, aside = -0.2 * dist * Math.min(1.6, window.innerWidth / window.innerHeight) * 0.7;
    return { x: r.x + Math.cos(yaw) * aside, z: r.z - Math.sin(yaw) * aside, lift: 1.9, yaw, pitch: -0.05, dist };
  }

  /** Behind the rover at the start of a mission, looking at where it has to go. */
  departure() {
    const r = this.rover(), yaw = r.heading + Math.PI + 0.25, dist = 13, aside = -0.2 * dist;
    return { x: r.x + Math.cos(yaw) * aside, z: r.z - Math.sin(yaw) * aside, lift: 1.6, yaw, pitch: 0.12, dist };
  }

  /** Low shot of the rover against the setting sun, or the storm once it is near, while the hours run. */
  sunset() {
    const r = this.rover(), sun = this.mission.storm?.near > 0.1 ? STORM_FROM : sunAt(DAY_END);
    this.explorer.flyTo({ x: r.x - sun.z * 1.2, z: r.z + sun.x * 1.2, lift: 1.5, yaw: Math.atan2(-sun.x, -sun.z) + 0.3, pitch: -0.02, dist: 10 }, 1.8);
  }

  toggleCamera() {
    const { explorer, director, mission, free } = this;
    if (this.away) return;
    if (mission.phase === 'run') {
      if (director.on) { director.stop(); explorer.follow(this.rover); } else { explorer.follow(null); director.start(); }
    } else if (free.active) explorer.follow(explorer.chase ? null : this.rover);
    mission.emit();
  }

  /** The plan is drawn on the ground, except over the film shots. */
  get overlay() { return this.away || !this.free.active && !this.director.on && !['menu', 'end', 'briefing', 'downlink', 'idle', 'night'].includes(this.mission.phase); }

  update(dt) {
    if (this.paused) return;
    const { free, mission, clock, sim } = this;
    dt = Math.min(dt, 0.25);
    if (free.active) {
      free.apply();
      clock.run(dt, () => { sim.step(); this.onStep?.(sim); });
      if ((this.pulse += dt) > 0.12) { this.pulse = 0; mission.emit(); }
    } else {
      if (mission.phase === 'run') clock.run(dt, () => { const on = mission.step(); this.onStep?.(sim); return on; });
      mission.tick(dt);
    }
    this.director.work = mission.sequencer?.work ?? null;
    this.director.update(dt);
  }
}
