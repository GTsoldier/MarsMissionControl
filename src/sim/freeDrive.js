// The rover driven with the keys. Free driving is a sandbox to feel how it handles, outside the mission; in the missions
// played at the wheel (handDrive.js) the same keys count. WASD (or arrows) drive, turning alone turns on the spot; G hands
// WASD to the camera and back.
const CURVATURE = 0.22; // 1/m
const DRIVE_KEYS = {
  KeyW: 'forward', ArrowUp: 'forward', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
};

export class FreeDrive {
  constructor(sim) {
    this.sim = sim;
    this.active = false; // the sandbox is on
    this.engaged = false; // the keys belong to a mission
    this.steering = true; // false: WASD move the camera
    this.held = new Set();
    window.addEventListener('keydown', (e) => {
      if (!(this.active || this.engaged) || !this.steering || !DRIVE_KEYS[e.code] || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      this.held.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.held.delete(e.code));
    window.addEventListener('blur', () => this.held.clear());
  }

  set(active, steering = true) {
    Object.assign(this, { active, steering });
    this.held.clear();
    this.sim.drive();
  }

  /** The mission takes the keys, or lets them go. */
  engage(engaged, steering = true) {
    Object.assign(this, { engaged, steering });
    this.held.clear();
  }

  recover() {
    const { position, heading } = this.sim.state;
    this.sim.place(position.x, position.z, heading);
  }

  apply() { this.sim.drive(this.command()); }

  /** What the keys held down ask for. */
  command() {
    const held = new Set([...this.held].map((k) => DRIVE_KEYS[k]));
    const on = (k) => (held.has(k) ? 1 : 0);
    const speed = on('forward') - on('back'), side = on('left') - on('right');
    return speed ? { speed, curvature: side * CURVATURE } : { turn: side };
  }
}
