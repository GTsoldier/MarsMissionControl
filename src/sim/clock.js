// Runs the simulation in fixed steps, faster than real time.
import { STEP } from './roverSim.js';

export const TIME_SCALES = [1, 10, 30, 60, 120];
const MAX_STEPS = 260; // per frame: on slow machines time slows down instead of piling up

export class SimClock {
  constructor() {
    this.scale = 30;
    this.debt = 0;
  }

  /** dir: +1 faster, -1 slower. */
  change(dir) {
    const i = TIME_SCALES.indexOf(this.scale) + dir;
    this.scale = TIME_SCALES[Math.min(Math.max(i, 0), TIME_SCALES.length - 1)];
  }

  /** Calls step() as many times as dt real seconds are worth; stops early when it returns false. */
  run(dt, step) {
    this.debt = Math.min(this.debt + Math.min(dt, 0.1) * this.scale, MAX_STEPS * STEP);
    while (this.debt >= STEP) {
      this.debt -= STEP;
      if (step() === false) { this.debt = 0; return; }
    }
  }
}
