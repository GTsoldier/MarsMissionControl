// Free driving: a sandbox to feel how the rover handles, outside the mission. WASD (or arrows) drive, turning alone
// turns on the spot; G hands WASD to the camera and back.
const CURVATURE = 0.22; // 1/m
const DRIVE_KEYS = {
  KeyW: 'forward', ArrowUp: 'forward', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
};

export class FreeDrive {
  constructor(sim) {
    this.sim = sim;
    this.active = false;
    this.steering = true; // false: WASD move the camera
    this.held = new Set();
    window.addEventListener('keydown', (e) => {
      if (!this.active || !this.steering || !DRIVE_KEYS[e.code] || e.ctrlKey || e.metaKey || e.altKey) return;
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

  recover() {
    const { position, heading } = this.sim.state;
    this.sim.place(position.x, position.z, heading);
  }

  /** Commands for this frame, from the keys held down. */
  apply() {
    const held = new Set([...this.held].map((k) => DRIVE_KEYS[k]));
    const on = (k) => (held.has(k) ? 1 : 0);
    const speed = on('forward') - on('back'), side = on('left') - on('right');
    this.sim.drive(speed ? { speed, curvature: side * CURVATURE } : { turn: side });
  }
}
