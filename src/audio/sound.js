// The sound of the game: volume, start, and which short sounds go with what happens. Everything is made up in the browser.
// Browsers keep a page silent until the first click or key: the context is born then.
import { listen } from './scene.js';
import { createCues } from './cues.js';
import { createVoices } from './voices.js';

const KEY = 'mars-mission-control.sound';
const BEGIN = ['pointerdown', 'keydown'];

/** Volume, a gentle limiter, then the speakers. */
export function createMaster(ctx, volume) {
  const master = ctx.createGain(), limiter = ctx.createDynamicsCompressor();
  master.gain.value = volume;
  Object.entries({ threshold: -9, knee: 6, ratio: 12, attack: 0.003, release: 0.2 }).forEach(([k, v]) => { limiter[k].value = v; });
  master.connect(limiter).connect(ctx.destination);
  return master;
}

/** The short sounds a little above the lasting ones. */
export function cueLevel(ctx, master) {
  const g = ctx.createGain();
  g.gain.value = 1.6;
  g.connect(master);
  return g;
}

export class Sound {
  /** game: { mission, session, sim, camera, clock, arm } */
  constructor(game) {
    this.game = game;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY)); } catch { /* storage off, or damaged: defaults */ }
    this.volume = Number.isFinite(saved?.volume) ? Math.min(1, Math.max(0, saved.volume)) : 0.7;
    this.muted = !!saved?.muted;
    this.last = this.look();
    this.clankIn = 2;
    this.beat = 0;
    this.begin = () => { if (!this.muted) this.wake(); };
    for (const e of BEGIN) window.addEventListener(e, this.begin, true);
    document.addEventListener('visibilitychange', () => this.rest());
    // A button that changes the plan makes the sound of the change, any other a click.
    document.addEventListener('click', (e) => {
      const button = e.target.closest?.('#ui button');
      if (!button || !this.ready) return;
      this.react();
      if (this.ctx.currentTime > (this.spoke ?? -1) + 0.05) this.cue('click');
    });
    game.mission.subscribe(() => this.react());
  }

  get ready() { return this.ctx?.state === 'running' && !this.muted; }

  wake() {
    if (!this.ctx) {
      const Context = window.AudioContext ?? window.webkitAudioContext;
      if (!Context) return;
      this.ctx = new Context({ latencyHint: 'playback' });
      this.master = createMaster(this.ctx, 0);
      this.voices = createVoices(this.ctx, this.master);
      this.cues = createCues(this.ctx, cueLevel(this.ctx, this.master));
      this.voices.start();
      this.turnUp();
      for (const e of BEGIN) window.removeEventListener(e, this.begin, true);
    }
    this.rest();
  }

  /** No sound, and no work for the processor, while muted, paused or behind another tab. */
  rest() {
    if (!this.ctx) return;
    clearTimeout(this.pause);
    if (this.muted || document.hidden || this.game.session.paused) this.pause = setTimeout(() => this.ctx.suspend(), document.hidden ? 0 : 250);
    else this.ctx.resume().catch(() => {});
  }

  /** The ear hears ratios: half way on the slider is a quarter of the gain. */
  turnUp() { this.master?.gain.setTargetAtTime(this.muted ? 0 : this.volume ** 2 * 1.6, this.ctx.currentTime, 0.06); }

  save() {
    try { localStorage.setItem(KEY, JSON.stringify({ volume: this.volume, muted: this.muted })); } catch { /* not remembered */ }
    this.game.mission.emit();
  }

  setVolume(volume) { this.volume = volume; this.muted = volume === 0; if (!this.muted) this.wake(); this.turnUp(); this.rest(); this.save(); }

  toggle() {
    this.muted = !this.muted;
    if (!this.muted) { if (this.volume === 0) this.volume = 0.7; this.wake(); }
    this.turnUp();
    this.rest();
    this.save();
  }

  cue(name, ...args) {
    if (!this.ready) return;
    this.cues[name](this.ctx.currentTime + 0.01, ...args);
    this.spoke = this.ctx.currentTime;
  }

  /** What the short sounds depend on. */
  look() {
    const { mission: m, sim, session } = this.game, q = m.phase === 'run' && !session.away ? m.sequencer : null; // out of sight, out of hearing
    return {
      phase: m.phase, commands: m.commands.length, left: Math.ceil(m.left ?? 0), rolled: sim.rolled,
      photo: q?.activity === 'photo' && !q.done ? q.index : -1, failed: !!q?.failure,
    };
  }

  /** Compares the game with a moment ago and plays what has changed. */
  react() {
    const a = this.last, b = this.last = this.look(), { mission: m } = this.game;
    if (!this.ready) return;
    if (a.phase === b.phase && b.phase === 'plan') {
      if (b.commands > a.commands) this.cue('mark');
      else if (b.commands < a.commands) this.cue('unmark');
      if (b.left < a.left && (b.left === 60 || b.left === 30)) this.cue('hurry');
      else if (b.left < a.left && b.left > 0 && b.left <= 10) this.cue('second');
    }
    if (b.photo >= 0 && b.photo !== a.photo) this.beat = 0;
    if (b.failed && !a.failed) this.cue('warn');
    if (a.phase === b.phase) return;
    if (b.phase === 'uplink') this.cue('send', m.commands.length);
    else if (b.phase === 'run') this.cue('arrived');
    else if (b.phase === 'idle') this.cue('warn');
    else if (b.phase === 'report') this.cue(m.report.loss || m.report.lost ? 'lost' : m.report.safe || m.report.missed ? 'warn' : m.report.reached || m.report.complete ? 'good' : 'arrived');
    else if (b.phase === 'end' && m.outcome.count) for (let i = 0; i < m.outcome.count; i++) this.cues.star(this.ctx.currentTime + 0.7 + i * 0.45, i);
  }

  /** Every frame. */
  update(dt) {
    const { sim, mission } = this.game;
    const { away } = this.game.session;
    if (!away && (sim.rolled !== this.last.rolled || mission.sequencer?.failure)) this.react();
    if (!this.ready) return;
    if ((this.wait = (this.wait ?? 0) - dt) > 0) return; // twenty times a second is plenty: the levels glide
    dt = 0.05 - this.wait;
    this.wait = 0.05;
    const levels = listen(this.game);
    this.voices.set(levels, this.ctx.currentTime);
    if (this.fell !== sim.rolled) { if (sim.rolled && mission.phase === 'run' && !away || sim.rolled && this.game.session.free.active) this.cue('crash', levels.near); this.fell = sim.rolled; }
    if (levels.drive > 0.1 && (this.clankIn -= dt * (0.4 + levels.pace)) < 0) { this.clankIn = 1.2 + Math.random() * 5; this.cue('clank', levels.near); }
    if ((this.beat -= dt) > 0) return;
    this.beat = 0.6 + Math.random() * 0.25;
    if (this.last.photo >= 0) this.cue('shutter', levels.near);
    else if (levels.radio) this.cue('packet');
  }
}
