// Execution seen as a film: low passes ahead of the rover, close on the wheels, a slow aerial. The user takes the camera
// back by touching the mouse.
const SHOTS = ['pass', 'side', 'wheel', 'aerial'];
const LENGTH = { pass: 11, side: 9, wheel: 7, aerial: 9 }; // seconds

export class Director {
  constructor(explorer, field, sim) {
    Object.assign(this, { explorer, field, sim });
    this.on = false;
  }

  start() { this.on = true; this.turn = -1; this.cut(); }
  stop() { this.on = false; }

  cut() {
    this.turn++;
    this.kind = SHOTS[this.turn % SHOTS.length];
    this.age = 0;
    this.hand = this.turn % 2 ? 1 : -1;
    const { position: p, heading } = this.sim.state;
    this.focus = { x: p.x, z: p.z };
    this.heading = heading;
    if (this.kind === 'pass') {
      // Stand beside the way ahead, low, where the rover is in sight.
      const s = Math.sin(heading), c = Math.cos(heading);
      this.stand = null;
      for (const side of [this.hand, -this.hand]) {
        for (const ahead of [13, 9, 6]) {
          const x = p.x + s * ahead + c * side * 5, z = p.z + c * ahead - s * side * 5, y = this.field.heightAt(x, z) + 0.8;
          let clear = Math.abs(y - p.y) < 4;
          for (let t = 0.1; t < 0.9 && clear; t += 0.1) {
            clear = this.field.heightAt(x + (p.x - x) * t, z + (p.z - z) * t) < y + (p.y + 1.2 - y) * t - 0.1;
          }
          if (clear && !this.stand) this.stand = { x, y, z };
        }
      }
      if (!this.stand) { this.cut(); return; }
    }
    this.frame(true);
  }

  update(dt) {
    if (!this.on) return;
    this.age += dt;
    const { position: p, heading } = this.sim.state;
    const ease = 1 - Math.exp(-dt * 4);
    this.focus.x += (p.x - this.focus.x) * ease;
    this.focus.z += (p.z - this.focus.z) * ease;
    this.heading += Math.atan2(Math.sin(heading - this.heading), Math.cos(heading - this.heading)) * (1 - Math.exp(-dt * 1.2));
    const gone = this.kind === 'pass' && Math.hypot(p.x - this.stand.x, p.z - this.stand.z) > 17;
    if (this.age > LENGTH[this.kind] || gone) this.cut(); else this.frame();
  }

  frame() {
    const { heading, hand, age, explorer } = this;
    // Look ahead of the rover: it is never dead centre and has room to move into.
    const lead = { pass: 0, side: 1.1, wheel: 0.7, aerial: 3.5 }[this.kind];
    const focus = { x: this.focus.x + Math.sin(heading) * lead, z: this.focus.z + Math.cos(heading) * lead };
    if (this.kind === 'pass') {
      const dx = this.stand.x - focus.x, dz = this.stand.z - focus.z;
      focus.x += dz * 0.09 * hand; focus.z -= dx * 0.09 * hand;
    }
    const state = { x: focus.x, z: focus.z };
    if (this.kind === 'pass') {
      const { x, y, z } = this.stand, dx = x - focus.x, dz = z - focus.z, flat = Math.hypot(dx, dz);
      const lift = 1.15, base = this.field.coarseAt(focus.x, focus.z) + lift;
      Object.assign(state, { lift, yaw: Math.atan2(dx, dz), pitch: Math.atan2(y - base, flat), dist: Math.hypot(flat, y - base) });
    } else if (this.kind === 'side') Object.assign(state, { lift: 0.95, yaw: heading + hand * (1.9 - age * 0.05), pitch: 0.07, dist: 7.6 * Math.max(1, 1.6 / explorer.camera.aspect) });
    else if (this.kind === 'wheel') Object.assign(state, { lift: 0.4, yaw: heading + hand * (0.75 + age * 0.03), pitch: 0.12, dist: 3.9 });
    else Object.assign(state, { lift: 0.5, yaw: heading + Math.PI + hand * (0.6 - age * 0.04), pitch: 0.55, dist: 21 });
    explorer.set(state);
  }
}
