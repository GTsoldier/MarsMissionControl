// Manual driving for tests (tappa 2.3). Commands in sequence replace it in tappa 3.
// Arrows drive (left/right alone = turn on the spot), + and - change the time scale, R puts the rover upright.
import { STEP } from './roverSim.js';

export const TIME_SCALES = [1, 5, 10, 20, 60];
const ARROWS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
const CURVATURE = 0.22; // 1/m
const MAX_STEPS = 120; // per frame: on slow machines time slows down instead of piling up

export class TestDrive {
  constructor(sim) {
    this.sim = sim;
    this.scale = 2; // index in TIME_SCALES
    this.debt = 0;
    this.keys = new Set();
    this.onStart = null; // called when the user first touches the controls
    this.onStep = null; // called after every physics step
    this.active = false;
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (ARROWS.includes(e.code)) {
        e.preventDefault();
        this.keys.add(e.code);
        if (!this.active) { this.active = true; this.onStart?.(); }
      } else if (e.key === '+' || e.key === '=') this.scale = Math.min(this.scale + 1, TIME_SCALES.length - 1);
      else if (e.key === '-') this.scale = Math.max(this.scale - 1, 0);
      else if (e.code === 'KeyR' && this.active) this.recover();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  get timeScale() { return TIME_SCALES[this.scale]; }

  recover() {
    const { position, heading } = this.sim.state;
    this.sim.place(position.x, position.z, heading);
  }

  update(dt) {
    const { sim, keys } = this;
    if (this.active) {
      const on = (k) => (keys.has(k) ? 1 : 0);
      const speed = on('ArrowUp') - on('ArrowDown'), side = on('ArrowLeft') - on('ArrowRight');
      sim.drive(speed ? { speed, curvature: side * CURVATURE } : { turn: side });
    }
    this.debt = Math.min(this.debt + Math.min(dt, 0.1) * this.timeScale, MAX_STEPS * STEP);
    while (this.debt >= STEP) {
      this.debt -= STEP;
      sim.step();
      this.onStep?.(sim);
    }
  }
}
