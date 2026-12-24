// Runs the simulation in fixed steps, faster than real time.
import { STEP } from './roverSim.js';

export const TIME_SCALES = [1, 10, 30, 60, 120];
export const AWAY_SCALES = [60, 180, 600]; // nothing to watch: as fast as the computer can follow
const BUDGET = 11; // ms of physics per picture: on slow machines time slows down instead of piling up

export class SimClock {
  constructor() {
    this.scales = TIME_SCALES;
    this.scale = 30;
    this.debt = 0;
    this.budget = BUDGET;
  }

  /** dir: +1 faster, -1 slower. */
  change(dir) {
    const { scales } = this, i = scales.indexOf(this.scale) + dir;
    this.scale = scales[Math.min(Math.max(i, 0), scales.length - 1)];
  }

  /** Calls step() as many times as dt real seconds are worth; stops early when it returns false. boost: faster still, when there is only to wait. */
  run(dt, step, boost = 1) {
    this.debt += Math.min(dt, 0.1) * this.scale * boost;
    const end = performance.now() + this.budget;
    for (let i = 1; this.debt >= STEP; i++) {
      if (i % 16 === 0 && performance.now() > end) { this.debt = 0; return; }
      this.debt -= STEP;
      if (step() === false) { this.debt = 0; return; }
    }
  }
}
