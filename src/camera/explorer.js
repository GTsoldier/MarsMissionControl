// Exploration camera: orbits a focus point on the ground. Left drag = pan, right drag = orbit, wheel = zoom,
// WASD = move, Q/E = turn, Shift = faster. A left click without dragging is reported through onClick. Everything eases
// toward a goal state.
import * as THREE from 'three/webgpu';
import { keepOut } from './keepOut.js';

const CLEARANCE = 0.5; // metres kept between camera and ground
const MAX_ALTITUDE = 300;
const MIN_DIST = 2.5, MAX_DIST = 520;
const MIN_PITCH = -0.45, MAX_PITCH = 1.5; // radians above the focus point's horizon

const CLICK = 5; // pixels a pointer may move and still be a click

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const TAU = Math.PI * 2;

export class ExplorerCamera {
  /** home: { position, target } world vectors of the opening shot. */
  constructor(camera, dom, field, home) {
    Object.assign(this, { camera, dom, field });
    this.limit = field.size / 2 - 40;
    this.home = this.stateFrom(home.position, home.target);
    this.now = { ...this.home };
    this.goal = { ...this.home };
    this.flight = null;
    this.keys = new Set();
    this.pointers = new Map();
    this.moved = false; // true once the user has taken control
    this.walk = true; // false: WASD belong to the rover
    this.onClick = null; // (clientX, clientY)
    this.onTake = null; // the user has just touched the camera
    this.obstacle = null; // () => the rover the camera must not enter, or null
    this.staged = true; // placed by set(): film shots may go as close as they like
    this.kept = 0; // 0..1, how much the obstacle counts: it comes in gently after a film shot
    this.bind();
    this.apply();
  }

  /** state: focus x, z and height above ground (lift), yaw, pitch, distance. */
  stateFrom(position, target) {
    const d = position.clone().sub(target);
    const dist = d.length();
    return {
      x: target.x, z: target.z, lift: target.y - this.field.coarseAt(target.x, target.z),
      yaw: Math.atan2(d.x, d.z), pitch: Math.asin(clamp(d.y / dist, -1, 1)), dist,
    };
  }

  /** Smooth flight to a state (seconds). */
  flyTo(state, duration = 2.8) {
    this.staged = false;
    const from = { ...this.now };
    const to = { ...state };
    to.yaw = from.yaw + ((((to.yaw - from.yaw + Math.PI) % TAU) + TAU) % TAU) - Math.PI; // shortest way round
    const travel = Math.hypot(to.x - from.x, to.z - from.z);
    this.flight = { from, to, t: 0, duration: duration + Math.min(travel / 400, 2.5), arc: Math.min(travel * 0.25, 140) };
    this.goal = { ...to };
  }

  goHome() { this.follow(null); this.flyTo(this.home); }

  /**
   * Chase: read() gives { x, z, heading } of a moving target; the camera moves along and swings behind it, while drag
   * and zoom keep working. WASD ends it. null stops.
   */
  follow(read) {
    this.chase = read ? { read, last: read() } : null;
    if (read) {
      const t = this.chase.last;
      this.flyTo({ x: t.x, z: t.z, lift: 0.9, yaw: t.heading + Math.PI + 0.35, pitch: 0.3, dist: 6.5 }, 1.6);
    }
  }

  /** Chase from wherever the camera is, without flying behind the target. */
  followFromHere(read) { this.staged = false; this.chase = { read, last: read() }; }

  trackTarget() {
    const t = this.chase.read(), { last } = this.chase;
    const turn = Math.atan2(Math.sin(t.heading - last.heading), Math.cos(t.heading - last.heading));
    const states = this.flight ? [this.flight.to] : [this.goal, this.now];
    for (const s of states) { s.x += t.x - last.x; s.z += t.z - last.z; }
    (this.flight ? this.flight.to : this.goal).yaw += turn;
    this.chase.last = t;
  }

  /** Jump without easing (benchmarks, debug). */
  set(state) {
    this.flight = null;
    this.staged = true;
    this.kept = 0;
    Object.assign(this.goal, state);
    this.now = { ...this.goal };
    this.apply();
  }

  bind() {
    const { dom } = this;
    dom.style.touchAction = 'none';
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    dom.addEventListener('pointerdown', (e) => {
      dom.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, pan: e.button === 0, left: e.button === 0, travel: 0 });
    });
    dom.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (p.travel <= CLICK) {
        p.travel += Math.abs(dx) + Math.abs(dy);
        if (p.travel <= CLICK) return;
        this.take();
      }
      if (p.pan) {
        const k = (this.goal.dist * 1.2) / dom.clientHeight;
        this.shift(-dx * k, (dy * k) / Math.max(Math.sin(Math.abs(this.goal.pitch)), 0.35));
      } else {
        this.goal.yaw -= dx * 0.0045;
        this.goal.pitch = clamp(this.goal.pitch + dy * 0.0035, MIN_PITCH, MAX_PITCH);
      }
    });
    dom.addEventListener('pointerup', (e) => {
      const p = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      if (p?.left && p.travel <= CLICK) this.onClick?.(e.clientX, e.clientY);
    });
    dom.addEventListener('pointercancel', (e) => this.pointers.delete(e.pointerId));
    dom.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.take();
      const lines = e.deltaMode === 1 ? 33 : 1;
      this.goal.dist = clamp(this.goal.dist * Math.exp(clamp(e.deltaY * lines, -300, 300) * 0.0011), MIN_DIST, MAX_DIST);
    }, { passive: false });
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (this.frozen) return;
      if (!/^(Key[WASDQE]|Shift(Left|Right))$/.test(e.code)) return;
      if (!this.walk && /^Key[WASD]$/.test(e.code)) return;
      this.keys.add(e.code);
      if (!e.code.startsWith('Shift')) this.take();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.pointers.clear(); });
  }

  /** Paused: no key and no drag reaches the camera. */
  freeze(on) { this.frozen = on; this.keys.clear(); this.pointers.clear(); }

  /** The user interrupts a flight: continue from where the camera is. */
  take() {
    this.moved = true;
    this.staged = false;
    this.onTake?.();
    if (this.flight) { this.flight = null; this.goal = { ...this.now }; }
  }

  /** Move the focus: right and forward are metres in view axes. */
  shift(right, forward) {
    const s = Math.sin(this.goal.yaw), c = Math.cos(this.goal.yaw);
    this.goal.x = clamp(this.goal.x + right * c - forward * s, -this.limit, this.limit);
    this.goal.z = clamp(this.goal.z - right * s - forward * c, -this.limit, this.limit);
  }

  update(dt) {
    dt = Math.min(dt, 0.1);
    const { now, goal, keys } = this;
    if (this.chase) this.trackTarget();
    if (!this.staged) this.kept = Math.min(1, this.kept + dt / 0.4);
    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / f.duration);
      const k = f.t * f.t * f.t * (f.t * (f.t * 6 - 15) + 10);
      for (const key of ['x', 'z', 'lift', 'yaw', 'pitch']) now[key] = f.from[key] + (f.to[key] - f.from[key]) * k;
      now.dist = f.from.dist * (f.to.dist / f.from.dist) ** k;
      now.lift += Math.sin(Math.PI * k) * f.arc;
      if (f.t >= 1) { this.flight = null; Object.assign(now, f.to); Object.assign(goal, f.to); }
    } else {
      const on = (code) => (keys.has(code) ? 1 : 0);
      const speed = Math.max(goal.dist * 0.65, 3) * (on('ShiftLeft') || on('ShiftRight') ? 3 : 1) * dt;
      const right = on('KeyD') - on('KeyA'), forward = on('KeyW') - on('KeyS');
      if (right || forward) {
        this.chase = null;
        const n = 1 / Math.hypot(right, forward);
        this.shift(right * speed * n, forward * speed * n);
      }
      // No dead zone on the wheel: distance stops where the altitude ceiling would take over.
      goal.dist = Math.min(goal.dist, (MAX_ALTITUDE * 1.03) / Math.max(Math.sin(goal.pitch), 0.01));
      goal.yaw += (on('KeyQ') - on('KeyE')) * 1.1 * dt;
      const ease = 1 - Math.exp(-dt * 7);
      for (const key of ['x', 'z', 'lift', 'yaw', 'pitch']) now[key] += (goal[key] - now[key]) * ease;
      now.dist *= (goal.dist / now.dist) ** ease;
    }
    this.apply();
  }

  apply() {
    const { now, camera, field } = this;
    const focusY = field.coarseAt(now.x, now.z) + now.lift;
    const cp = Math.cos(now.pitch);
    const x = now.x + Math.sin(now.yaw) * cp * now.dist;
    const z = now.z + Math.cos(now.yaw) * cp * now.dist;
    const ground = field.heightAt(x, z);
    // Never through the ground (nor its surroundings within the near plane), never above the ceiling.
    let floor = ground;
    for (const [dx, dz] of [[0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]]) floor = Math.max(floor, field.heightAt(x + dx, z + dz));
    let y = clamp(focusY + Math.sin(now.pitch) * now.dist, floor + CLEARANCE, ground + MAX_ALTITUDE);
    camera.position.set(x, y, z);
    camera.lookAt(now.x, focusY, now.z);
    // Nor through the rover: moved aside, still looking the same way.
    const rover = this.kept ? this.obstacle?.() : null;
    let gap = Infinity;
    if (rover && camera.position.distanceTo(rover.position) < 8) {
      gap = keepOut(camera.position, rover, this.kept);
      y = camera.position.y = Math.max(camera.position.y, field.heightAt(camera.position.x, camera.position.z) + CLEARANCE);
    }
    // Near plane grows with altitude to keep depth precision for the far crater rim.
    const near = clamp(Math.min((y - floor) * 0.12, gap * 0.4), 0.1, 8);
    if (Math.abs(near - camera.near) > camera.near * 0.02) {
      camera.near = near;
      camera.updateProjectionMatrix();
    }
    this.altitude = y - ground;
  }
}
