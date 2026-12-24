// A sol with a person at the wheel: the same rover, battery, clock and rocks as the sequencer, but the moves come from
// hand() and the other commands (photo, relay, sample, wait) one at a time, when they are asked for.
import { STEP } from './roverSim.js';
import { Sequencer } from './commands.js';
import { DAY_END } from './sol.js';
import { HAZARD_RANGE } from './autonav.js';
import { CUTOFF, LOADS, WARM, copySystems, level, sleepUntil } from './systems.js';
import { wearOut, wheelSpeed } from './rockHits.js';

const GIVE_UP = 600; // seconds of spinning wheels after which the rover is stuck for good

export class HandDrive extends Sequencer {
  /** hand(): { speed, curvature, turn } wanted now, as for RoverSim.drive. */
  constructor(sim, rocks, systems, hand, options) {
    super(sim, rocks, [], systems, options);
    this.hand = hand;
  }

  /** No more commands: the wheel goes back to the driver. */
  ended() {}

  /** Runs a command now. False if the rover is busy, or the sol is over. */
  order(command) {
    if (this.current || this.done || this.sim.rolled) return false;
    this.commands.push(command);
    this.log.push({ status: 'running', duration: 0, maxTilt: 0, maxSlip: 0, note: null });
    this.startHeading = this.sim.state.heading;
    this.activity = null;
    this.sim.drive();
    return true;
  }

  /** The driver calls it a day. */
  stop() { if (!this.current && !this.done) this.finish(); }

  /** Battery at the end of the day if the rover stopped here. */
  get evening() {
    const s = copySystems(this.systems);
    sleepUntil(s, DAY_END);
    return level(s);
  }

  step() {
    if (this.done || this.current || this.sim.rolled) return super.step();
    const { sim, systems } = this, s = sim.state, wish = this.hand(), wants = !!(wish.speed || wish.turn);
    if (systems.hour >= DAY_END) { this.finish(); return false; }
    if (level(systems) < CUTOFF) { this.fail('power'); return false; }
    if (sim.stuckFor > GIVE_UP) { this.fail('stuck'); return false; }
    this.observe(s);
    this.belief = { ...this.last };
    this.maxTilt = Math.max(this.maxTilt ?? 0, s.tilt);
    if (!sim.parked) this.maxSlip = Math.max(this.maxSlip ?? 0, this.slip);
    if (systems.temperature >= WARM) this.warm = true; else if (!wants && systems.temperature < WARM - 3) this.warm = false;
    let dt = STEP, load = LOADS.awake;
    this.activity = null;
    if (wants && !this.warm) {
      this.activity = 'heat';
      dt = this.still('heat');
      load = LOADS.heat;
    } else if (wants) {
      this.activity = 'move';
      sim.drive(wish.speed ? { speed: wish.speed * wheelSpeed(systems), curvature: wish.curvature } : { turn: wish.turn });
      load = this.effort(wish.speed ? LOADS.hand : LOADS.turn, s);
      if ((this.think -= STEP) <= 0) {
        this.think = 1;
        wearOut(systems, this.hits(this.rocks?.userData.near(s.position.x, s.position.z, HAZARD_RANGE) ?? [], s.position.x, s.position.z, s.heading, false));
      }
    } else sim.drive();
    this.spend(dt, load);
    return true;
  }
}

