// Rover dynamics. Rapier integrates one rigid body (chassis) and its collisions with ground and rocks; the six wheels
// and the rocker-bogie are solved here, because their physics is quasi-static and must stay exact and stable when
// time runs 60 times faster than real.
//
// Rocker-bogie: a linkage without springs. Its three free motions (left bogie, right bogie, the two rockers turning
// opposite ways through the differential) follow the ground at no cost, so wheel loads must do no work on them.
// Splitting the six wheel displacements into those motions (which pose the linkage) and the remainder (which loads
// the wheels) gives the real load sharing and a chassis that averages the terrain.
//
// Frames: rover local +Z forward, +X left, +Y up, origin on the ground under the chassis. No rendering code here:
// the planner's forecast (forecast.js) is a lighter model with the same soil and geometry.
import RAPIER from '@dimforge/rapier3d-compat';
import { LocalGround } from './localGround.js';
import { soilAt, updateSinkage, SINK_DRAG } from './soil.js';

export const GRAVITY = 3.71;
export const MASS = 1025;
export const MAX_SPEED = 0.042; // m/s: 0.15 km/h
export const STEP = 1 / 60;
// Game rule: rolling over starts around 30 degrees (docs/GAME-DESIGN.md), while the real rover is stable to about 45.
// The rule is a sideways moment, as if the centre of mass were higher, so slope, rocks and sinking wheels all count
// toward it. Sideways only: nose up, the load sits on the bogie pivots and a high mass would rear the rover.
export const TIP_ANGLE = 31;
const COM_HEIGHT = 0.7;
const TIPPED = Math.cos((72 * Math.PI) / 180); // well beyond the balance of the real masses, about 60 degrees: from less it can fall back on its wheels

const GROUND = 0x0001, ROVER = 0x0002;
const group = (member, filter) => (member << 16) | filter;
const STEER_RATE = 0.25; // rad/s
const LINK_LIMITS = [0.5, 0.5, 0.35]; // left bogie, right bogie, rockers (radians)
const SAMPLES = 17; // contact samples along the wheel
const CLEAR = 0.1; // m/s at which a wheel is pushed out of a wall
const COMPLIANCE = 0.014; // metres the wheels and soil give under the rover's own weight

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const v3 = (x = 0, y = 0, z = 0) => ({ x, y, z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const addScaled = (a, b, s) => { a.x += b.x * s; a.y += b.y * s; a.z += b.z * s; return a; };
const unit = (a) => { const l = Math.hypot(a.x, a.y, a.z) || 1; return v3(a.x / l, a.y / l, a.z / l); };
function rotate(q, v) {
  const tx = 2 * (q.y * v.z - q.z * v.y), ty = 2 * (q.z * v.x - q.x * v.z), tz = 2 * (q.x * v.y - q.y * v.x);
  return v3(v.x + q.w * tx + q.y * tz - q.z * ty, v.y + q.w * ty + q.z * tx - q.x * tz, v.z + q.w * tz + q.x * ty - q.y * tx);
}
const unrotate = (q, v) => rotate({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, v);

function invert3(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, k = 1 / (a * A + b * B + c * C);
  return [A * k, (c * h - b * i) * k, (b * f - c * e) * k, B * k, (a * i - c * g) * k, (c * d - a * f) * k,
    C * k, (b * g - a * h) * k, (a * e - b * d) * k];
}

let ready = null;
export const initPhysics = () => (ready ??= RAPIER.init());

/** Perseverance proportions, used when the model gives none. Wheels: left front, middle, rear, right front, ... */
export const DEFAULT_GEOMETRY = {
  radius: 0.253, width: 0.3,
  hubs: [1, -1].flatMap((s) => [[1.02 * s, 1.24], [1.14 * s, 0.1], [1.02 * s, -0.94]].map(([x, z]) => v3(x, 0.253, z))),
  rockerZ: 0.41, bogieZ: -0.34, rockerY: 0.97, bogieY: 0.72,
};

export class RoverSim {
  /** field: terrain; rocks: group from createRocks, or null. Await initPhysics() first. */
  constructor(field, rocks, geometry = DEFAULT_GEOMETRY) {
    this.field = field;
    this.geo = geometry;
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 }); // gravity is applied in step()
    this.world.timestep = STEP;
    this.ground = new LocalGround(this.world, field, rocks, group(GROUND, ROVER));

    const { hubs, radius, width } = geometry;
    this.midZ = hubs.reduce((s, h) => s + h.z, 0) / 6;
    const halfTrack = Math.min(...hubs.map((h) => Math.abs(h.x)));
    this.tipLever = halfTrack / Math.tan((TIP_ANGLE * Math.PI) / 180) - COM_HEIGHT;
    this.inertia = v3(760, 950, 560);
    this.body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setLinearDamping(0.02).setAngularDamping(0.1).setCanSleep(false));
    this.com = v3(0, COM_HEIGHT, this.midZ);
    this.at = v3(); // the body's position in double precision, see follow()
    this.body.setAdditionalMassProperties(MASS, this.com, this.inertia, { x: 0, y: 0, z: 0, w: 1 }, true);
    const part = (desc, x, y, z, enabled = true) => this.world.createCollider(
      desc.setTranslation(x, y, z).setDensity(0).setFriction(0.9).setCollisionGroups(group(ROVER, GROUND)).setEnabled(enabled),
      this.body,
    );
    part(RAPIER.ColliderDesc.cuboid(0.62, 0.2, 0.95), 0, 0.92, this.midZ - 0.05); // body box
    part(RAPIER.ColliderDesc.cuboid(0.3, 0.25, 0.3), 0, 1.1, this.midZ - 1.25); // MMRTG
    part(RAPIER.ColliderDesc.cylinder(0.55, 0.12), -0.4, 1.65, this.midZ + 0.75); // mast
    part(RAPIER.ColliderDesc.ball(0.34), 0.1, 0.95, this.midZ + 1.35); // arm and turret, stowed at the front
    // Wheels touch the world through the solver below; these colliders only matter once the rover is on its side.
    const roll = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 };
    this.wheelColliders = hubs.map((h) => part(RAPIER.ColliderDesc.cylinder(width / 2, radius * 0.95).setRotation(roll), h.x, h.y, h.z, false));

    // Free motions of the linkage: vertical wheel displacement per radian, wheels as columns.
    const { rockerZ: rz, bogieZ: bz } = geometry;
    const lever = (i, pivot) => -(hubs[i].z - pivot);
    this.modes = [
      [0, lever(1, bz), lever(2, bz), 0, 0, 0],
      [0, 0, 0, 0, lever(4, bz), lever(5, bz)],
      [lever(0, rz), -(bz - rz), -(bz - rz), -lever(3, rz), bz - rz, bz - rz],
    ];
    const gram = [];
    for (const a of this.modes) for (const b of this.modes) gram.push(a.reduce((s, v, i) => s + v * b[i], 0));
    this.gramInv = invert3(gram);

    this.stiffness = (MASS * GRAVITY) / COMPLIANCE / 6;
    this.damping = 1.5 * Math.sqrt((this.stiffness * MASS) / 6);
    this.links = [0, 0, 0];
    this.wheels = hubs.map((hub, i) => ({
      hub, steers: i % 3 !== 1, steer: 0, spin: 0, omega: 0, lift: 0, slide: 0, sink: 0, load: 0, slip: 0, slipSpeed: 0, gap: null,
      contact: v3(), normal: v3(0, 1, 0), wall: null, soil: soilAt(0, false, {}), touching: false,
    }));
    this.command = { speed: 0, curvature: 0, turn: 0 };
    this.time = 0;
    this.odometer = 0;
    this.stuckFor = 0;
    this.parked = false;
    this.rolled = false;
  }

  /** speed: -1..1 of MAX_SPEED; curvature: 1/m, positive = left; turn: -1..1 turning on the spot (positive = left). */
  drive({ speed = 0, curvature = 0, turn = 0 } = {}) {
    this.command = { speed: clamp(speed, -1, 1), curvature: clamp(curvature, -0.5, 0.5), turn: clamp(turn, -1, 1) };
    if (speed || turn) this.parked = false;
  }

  /** Put the rover on the ground and let it settle. heading: radians, 0 = +Z, positive toward +X. */
  place(x, z, heading = 0, { drop = 0, level = false } = {}) {
    this.ground.follow(x, z);
    let q = { x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) };
    const under = (px, pz) => {
      const o = rotate(q, v3(px, 0, pz));
      return this.ground.heightAt(x + o.x, z + o.z);
    };
    if (!level) { // lie along the plane through the wheels
      let sx = 0, sz = 0, xx = 0, zz = 0;
      for (const { hub } of this.wheels) {
        const h = under(hub.x, hub.z), dz = hub.z - this.midZ;
        sx += h * hub.x; xx += hub.x * hub.x; sz += h * dz; zz += dz * dz;
      }
      const n = rotate(q, unit(v3(-sx / xx, 1, -sz / zz)));
      const k = Math.sqrt(2 * (1 + n.y)); // shortest rotation from up to n
      const tilt = { x: n.z / k, y: 0, z: -n.x / k, w: k / 2 };
      q = { // tilt * q
        w: tilt.w * q.w - tilt.y * q.y, x: tilt.x * q.w - tilt.z * q.y,
        y: tilt.w * q.y + tilt.y * q.w, z: tilt.z * q.w + tilt.x * q.y,
      };
    }
    let y = -Infinity;
    for (const { hub } of this.wheels) {
      const o = rotate(q, v3(hub.x, 0, hub.z));
      y = Math.max(y, this.ground.heightAt(x + o.x, z + o.z) - o.y);
    }
    if (this.rolled) this.right();
    this.at = v3(x, y + drop, z);
    this.body.setTranslation(this.at, true);
    this.body.setRotation(q, true);
    this.body.setLinvel(v3(), true);
    this.body.setAngvel(v3(), true);
    for (const w of this.wheels) Object.assign(w, { steer: 0, omega: 0, lift: 0, slide: 0, sink: 0, load: 0, slip: 0, gap: null });
    this.links = [0, 0, 0];
    this.drive();
    Object.assign(this, { parked: false, stuckFor: 0, odometer: 0 });
    if (!drop) for (let i = 0; i < 240 && !this.parked; i++) this.step();
    this.time = 0;
    this.odometer = 0;
  }

  /**
   * Rapier keeps positions in single precision: a kilometre from the origin that is steps of 0.06 mm, against the 0.3 mm the
   * rover covers in one of ours, and the rounding made it up to a quarter slower or faster. So the position is added up here and
   * given back to Rapier, whose own is taken only when a collision has pushed the body elsewhere.
   */
  follow(before, dt) {
    const { body } = this, v = body.linvel(), t = body.translation();
    const com = addScaled({ ...before }, v, dt), o = rotate(body.rotation(), this.com);
    const at = addScaled(com, o, -1);
    if (this.rolled || Math.hypot(at.x - t.x, at.y - t.y, at.z - t.z) > 3e-4) this.at = v3(t.x, t.y, t.z);
    else { this.at = at; body.setTranslation(at, true); }
  }

  right() {
    this.rolled = false;
    this.world.gravity = { x: 0, y: 0, z: 0 };
    this.body.setAngularDamping(0.1);
    for (const c of this.wheelColliders) c.setEnabled(false);
  }

  /** Where the turned linkage carries each hub, ahead or behind its rest place: the joints are high above it. As `pose` in rig.js. */
  swing() {
    const { rockerY, rockerZ, bogieY, bogieZ } = this.geo, turnY = (y, z, t) => y * Math.cos(t) - z * Math.sin(t), turnZ = (y, z, t) => y * Math.sin(t) + z * Math.cos(t);
    this.wheels.forEach((w, i) => {
      const a = i < 3 ? this.links[2] : -this.links[2], b = this.links[i < 3 ? 0 : 1], front = i % 3 === 0;
      const angle = front ? a : b, { y, z } = w.hub, dy = bogieY - rockerY, dz = bogieZ - rockerZ;
      const py = front ? rockerY : rockerY + turnY(dy, dz, a), pz = front ? rockerZ : rockerZ + turnZ(dy, dz, a);
      const ay = y - (front ? rockerY : bogieY), az = z - (front ? rockerZ : bogieZ);
      const fork = (y + w.lift - py - turnY(ay, az, angle)) / Math.cos(angle); // slides to give the wheel its height
      w.slide = pz + turnZ(ay, az, angle) + fork * Math.sin(angle) - z;
    });
  }

  /** Wheel speeds and steering angles for the command: all wheels turn about one point on the middle axle's line. */
  steerWheels(dt) {
    const { speed, curvature, turn } = this.command;
    const v = speed * MAX_SPEED;
    const yawRate = turn ? (turn * MAX_SPEED) / 1.5 : v * curvature;
    const pivotZ = (this.wheels[1].hub.z + this.wheels[4].hub.z) / 2;
    const moving = v !== 0 || yawRate !== 0;
    let aligned = true;
    const targets = this.wheels.map((w) => {
      const vx = yawRate * (w.hub.z - pivotZ), vz = (turn ? 0 : v) - yawRate * w.hub.x;
      if (!w.steers) return { angle: 0, speed: vz };
      if (!moving) return { angle: w.steer, speed: 0 };
      const angle = Math.atan(vx / (Math.abs(vz) < 1e-9 ? 1e-9 : vz));
      return { angle, speed: Math.hypot(vx, vz) * (Math.sign(vz) || 1) };
    });
    this.wheels.forEach((w, i) => {
      const d = targets[i].angle - w.steer;
      if (w.steers) w.steer += clamp(d, -STEER_RATE * dt, STEER_RATE * dt);
      if (Math.abs(d) > 0.15) aligned = false;
    });
    // Like the real rover: steer first, then drive.
    this.wheels.forEach((w, i) => { w.omega = moving && aligned ? targets[i].speed / this.geo.radius : 0; });
    return moving;
  }

  /**
   * Height at which a wheel rests on the ground below hub position (x, z), and the slope felt there.
   * A wheel rides on the highest point under its rim; samples are blended softly so motion stays continuous.
   * Obstacles higher than the hub cannot be climbed: they push the wheel back the shortest way out (wall: { x, z, depth }).
   */
  touch(w, x, hubY, z, fwd, side) {
    const { radius: r, width } = this.geo;
    let best = -Infinity, back = 0, ahead = 0, right = 0, left = 0;
    for (let j = -2; j <= 2; j++) {
      const o = (j * width) / 4;
      for (let i = 0; i < SAMPLES; i += 2) {
        const s = (i / (SAMPLES - 1) - 0.5) * 2 * r;
        if (this.ground.heightAt(x + fwd.x * s + side.x * o, z + fwd.z * s + side.z * o) <= hubY) continue;
        back = Math.max(back, r - s); ahead = Math.max(ahead, r + s);
        right = Math.max(right, width / 2 - o); left = Math.max(left, width / 2 + o);
      }
    }
    const depth = Math.min(back, ahead, right, left), walled = depth > 0 && depth < 0.6 * r; // deeper than that, the wheel is on top of it
    if (walled) {
      const a = depth === back ? -1 : depth === ahead ? 1 : 0, b = a ? 0 : depth === right ? -1 : 1;
      w.wall = { x: fwd.x * a + side.x * b, y: 0, z: fwd.z * a + side.z * b, depth };
    } else w.wall = null;
    const rows = [0, 0, 0], shifts = [0, 0, 0];
    for (let j = 0; j < 3; j++) {
      const o = (j - 1) * width * 0.47;
      const hs = [], ss = [];
      let top = -Infinity;
      for (let i = 0; i < SAMPLES; i++) {
        const s = (i / (SAMPLES - 1) - 0.5) * 1.9 * r;
        const h = this.ground.heightAt(x + fwd.x * s + side.x * o, z + fwd.z * s + side.z * o);
        if (h > hubY && (walled || Math.abs(s) > r * 0.3)) continue;
        const c = h + Math.sqrt(r * r - s * s);
        hs.push(c); ss.push(s);
        if (c > top) top = c;
      }
      let sum = 0, shift = 0;
      hs.forEach((c, i) => { const k = Math.exp((c - top) / 0.004); sum += k; shift += k * ss[i]; });
      rows[j] = hs.length ? top : hubY - r;
      shifts[j] = hs.length ? shift / sum : 0;
      best = Math.max(best, rows[j]);
    }
    let sum = 0, along = 0, height = 0;
    for (let j = 0; j < 3; j++) {
      const k = Math.exp((rows[j] - best) / 0.01);
      sum += k; along += k * shifts[j]; height += k * rows[j];
    }
    along = clamp(along / sum, -0.92 * r, 0.92 * r);
    const slopeFwd = along / Math.sqrt(r * r - along * along);
    const slopeSide = clamp((rows[2] - rows[0]) / (width * 0.94), -0.8, 0.8);
    w.normal = unit(v3(-fwd.x * slopeFwd - side.x * slopeSide, 1, -fwd.z * slopeFwd - side.z * slopeSide));
    return height / sum;
  }

  step(dt = STEP) {
    if (this.parked) { this.time += dt; return; }
    const { body, wheels, geo } = this;
    const p = this.at, q = body.rotation();
    this.ground.follow(p.x, p.z);
    const up = rotate(q, v3(0, 1, 0));
    if (!this.rolled && up.y < TIPPED) { // past the point of no return: tumble as a rigid body
      this.rolled = true;
      this.world.gravity = { x: 0, y: -GRAVITY, z: 0 };
      for (const c of this.wheelColliders) c.setEnabled(true);
      for (const w of wheels) { w.load = 0; w.touching = false; w.omega = 0; }
    }
    this.time += dt;
    if (this.rolled) {
      // Regolith gives way and mast and deck dig in: it stays on its side or its back instead of cartwheeling downhill.
      body.setAngularDamping(up.y < 0.1 ? 14 : 0.4);
      this.world.step();
      this.follow(p, dt);
      const v = body.linvel();
      this.speed = Math.hypot(v.x, v.y, v.z);
      this.slip = 0;
      const relax = Math.exp(-dt * 6); // the linkage falls back to its rest pose, where the wheel colliders are
      this.links = this.links.map((a) => a * relax);
      for (const w of wheels) w.lift *= relax;
      this.swing();
      return;
    }

    const moving = this.steerWheels(dt);
    const forward = rotate(q, v3(0, 0, 1)), left = rotate(q, v3(1, 0, 0));
    const lin = { ...body.linvel() }, ang = { ...body.angvel() };
    const com = addScaled(v3(p.x, p.y, p.z), rotate(q, this.com), 1);

    // 1. How far each wheel is pushed up from its rest position by the ground, along the body's up axis.
    const offsets = wheels.map((w) => {
      const c = Math.cos(w.steer), s = Math.sin(w.steer);
      w.dir = unit(addScaled(addScaled(v3(), forward, c), left, s));
      const hf = Math.hypot(w.dir.x, w.dir.z) || 1;
      const flat = v3(w.dir.x / hf, 0, w.dir.z / hf);
      const rest = addScaled(v3(p.x, p.y, p.z), rotate(q, v3(w.hub.x, w.hub.y, w.hub.z + w.slide)), 1);
      const hubX = rest.x + up.x * w.lift, hubY = rest.y + up.y * w.lift, hubZ = rest.z + up.z * w.lift;
      const support = this.touch(w, hubX, hubY, hubZ, flat, v3(flat.z, 0, -flat.x)) - w.sink;
      w.hubWorld = v3(hubX, hubY, hubZ);
      w.contact = addScaled(v3(hubX, hubY, hubZ), w.normal, -geo.radius);
      const sand = this.field.surface ? this.field.surface.sand.bilinear(hubX, hubZ) : 0;
      soilAt(sand, this.ground.onRock(w.contact.x, w.contact.z), w.soil);
      // How far to slide along the body's up axis to meet the ground, which rises or falls on the way: ignoring its slope
      // made the answer jump back and forth at every step on steep, uneven ground, and the rover bounced instead of climbing.
      return w.lift + ((support - hubY) * w.normal.y) / Math.max(dot(w.normal, up), 0.3);
    });

    // 2. Split the offsets into free linkage motion and what is left to carry load.
    const project = (c) => {
      const b = this.modes.map((m) => m.reduce((s, v, i) => s + v * c[i], 0));
      const g = this.gramInv;
      return [0, 1, 2].map((r) => g[r * 3] * b[0] + g[r * 3 + 1] * b[1] + g[r * 3 + 2] * b[2]);
    };
    const free = (a, i) => a[0] * this.modes[0][i] + a[1] * this.modes[1][i] + a[2] * this.modes[2][i];
    const wanted = project(offsets);
    this.links = wanted.map((a, i) => clamp(a, -LINK_LIMITS[i], LINK_LIMITS[i]));
    const rates = wheels.map((w, i) => (w.gap === null ? 0 : clamp((offsets[i] - w.gap) / dt, -1, 1)));
    const freeRates = project(rates);
    const impulses = wheels.map((w, i) => {
      const lift = free(this.links, i);
      const squeeze = offsets[i] - lift, rate = rates[i] - free(freeRates, i);
      w.gap = offsets[i];
      // Unloaded wheels hang from the linkage; loaded ones ride at most the squeeze above it.
      w.lift = lift + clamp(squeeze, -0.03, 0.03);
      w.load = Math.max(0, this.stiffness * squeeze + this.damping * rate);
      w.load = Math.min(w.load, MASS * GRAVITY * 1.5);
      w.touching = w.load > 1;
      return w.load * dt;
    });

    this.swing();

    // 3. Velocities with gravity and wheel loads, before traction.
    lin.y -= GRAVITY * dt;
    const kick = (impulse, arm) => {
      addScaled(lin, impulse, 1 / MASS);
      const t = unrotate(q, cross(arm, impulse));
      addScaled(ang, rotate(q, v3(t.x / this.inertia.x, t.y / this.inertia.y, t.z / this.inertia.z)), 1);
    };
    const softness = (arm, dir) => {
      const t = unrotate(q, cross(arm, dir));
      return 1 / MASS + (t.x * t.x) / this.inertia.x + (t.y * t.y) / this.inertia.y + (t.z * t.z) / this.inertia.z;
    };
    // The rollover rule, as strong as the weight the wheels carry (none in the air).
    const carried = impulses.reduce((a, b) => a + b, 0);
    addScaled(ang, forward, (carried * this.tipLever * (up.z * forward.x - up.x * forward.z)) / this.inertia.z);
    wheels.forEach((w, i) => {
      w.arm = v3(w.contact.x - com.x, w.contact.y - com.y, w.contact.z - com.z);
      kick(addScaled(v3(), w.normal, impulses[i] / Math.max(dot(w.normal, up), 0.4)), w.arm);
      // Tangent axes on the local ground: along the wheel and across it.
      const n = w.normal;
      w.along = unit(addScaled({ ...w.dir }, n, -dot(w.dir, n)));
      w.across = cross(n, w.along);
      w.soft = (softness(w.arm, w.along) + softness(w.arm, w.across)) / 2;
      w.fAlong = 0; w.fAcross = 0; w.fDrag = 0; w.fWall = 0;
      if (w.wall) w.wallSoft = softness(w.arm, w.wall);
    });

    // 4. Traction: each wheel's force depends on its slip, which depends on every wheel's force. Solved implicitly,
    // wheel by wheel, a few rounds.
    for (let round = 0; round < 6; round++) {
      wheels.forEach((w, i) => {
        if (w.wall) { // rock beside or ahead: the wheel may leave it, not enter it
          const away = dot(addScaled({ ...lin }, cross(ang, w.arm), 1), w.wall), out = Math.min(CLEAR, w.wall.depth * 4);
          const push = Math.max(0, w.fWall + (out - away) / w.wallSoft), more = push - w.fWall;
          w.fWall = push;
          kick(addScaled(v3(), w.wall, more), w.arm);
        }
        if (!w.touching) return;
        const vel = addScaled({ ...lin }, cross(ang, w.arm), 1);
        let va = dot(vel, w.along), vs = dot(vel, w.across);
        // Rolling resistance opposes travel, up to its limit.
        const limit = impulses[i] * (w.soil.drag + (SINK_DRAG * w.sink) / geo.radius);
        const drag = clamp(w.fDrag - va / w.soft, -limit, limit), dDrag = drag - w.fDrag;
        w.fDrag = drag;
        kick(addScaled(v3(), w.along, dDrag), w.arm);
        va += dDrag * w.soft;
        // Slip velocity as it would be without this wheel's own traction.
        const rim = w.omega * geo.radius;
        const sa = rim - va + w.fAlong * w.soft, ss = -vs + w.fAcross * w.soft;
        const free0 = Math.hypot(sa, ss);
        const most = impulses[i] * w.soil.grip;
        const scale = w.soil.slip0 * Math.max(Math.abs(rim), Math.abs(va), 0.004);
        let lo = 0, hi = Math.min(most, free0 / w.soft);
        for (let k = 0; k < 14; k++) {
          const f = (lo + hi) / 2;
          if (most * (1 - Math.exp(-(free0 - f * w.soft) / scale)) > f) lo = f; else hi = f;
        }
        const f = free0 > 1e-12 ? lo / free0 : 0;
        const fa = sa * f, fs = ss * f;
        kick(addScaled(addScaled(v3(), w.along, fa - w.fAlong), w.across, fs - w.fAcross), w.arm);
        w.fAlong = fa; w.fAcross = fs;
      });
    }

    // 5. Digging, wheel rotation, bookkeeping.
    const nominal = (MASS * GRAVITY) / 6;
    let slip = 0, driven = 0;
    for (const w of wheels) {
      const vel = addScaled({ ...lin }, cross(ang, w.arm), 1);
      const va = dot(vel, w.along), vs = dot(vel, w.across), rim = w.omega * geo.radius;
      w.slipSpeed = Math.hypot(rim - va, vs);
      w.slip = Math.abs(rim) > 1e-4 ? clamp(1 - va / rim, -1, 1.5) : 0;
      w.spin += w.omega * dt;
      if (w.touching) w.sink = updateSinkage(w.sink, w.soil, geo.radius, w.slipSpeed, va, w.load / nominal, dt, this.command.turn !== 0);
      if (w.omega) { slip += clamp(w.slip, 0, 1); driven++; }
    }
    this.slip = driven ? slip / driven : 0;
    const travel = Math.hypot(lin.x, lin.z);
    this.speed = travel;
    if (moving) this.odometer += travel * dt;
    this.stuckFor = driven && this.slip > 0.85 ? this.stuckFor + dt : Math.max(0, this.stuckFor - dt * 2);

    body.setLinvel(lin, true);
    body.setAngvel(ang, true);
    this.world.step();
    this.follow(com, dt);

    // Static friction: a rover that has stopped on ground it can hold does not creep.
    if (!moving) {
      const holds = wheels.every((w) => !w.touching || Math.hypot(w.normal.x, w.normal.z) / w.normal.y < w.soil.grip * 0.95);
      const still = travel < 0.004 && Math.abs(lin.y) < 0.004 && Math.hypot(ang.x, ang.y, ang.z) < 0.004;
      this.restFor = holds && still ? (this.restFor ?? 0) + dt : 0;
      if (this.restFor > 0.5) {
        this.parked = true; this.restFor = 0; this.speed = 0; this.slip = 0;
        body.setLinvel(v3(), true); body.setAngvel(v3(), true);
      }
    } else this.restFor = 0;
  }

  /** Everything the interface and the renderer need. Angles in degrees; pitch > 0 nose up, roll > 0 left side up. */
  get state() {
    const p = { ...this.at }, q = this.body.rotation();
    const up = rotate(q, v3(0, 1, 0)), f = rotate(q, v3(0, 0, 1)), l = rotate(q, v3(1, 0, 0));
    const deg = 180 / Math.PI;
    const tilt = Math.acos(clamp(up.y, -1, 1)) * deg;
    const sink = Math.max(...this.wheels.map((w) => w.sink));
    const status = this.rolled ? 'rolled' : this.stuckFor > 15 ? 'stuck' : tilt > 25 ? 'danger'
      : tilt > 18 || (this.slip ?? 0) > 0.5 ? 'warning' : this.parked ? 'parked' : 'ok';
    return {
      position: p, rotation: q, status, tilt, pitch: Math.asin(clamp(f.y, -1, 1)) * deg, roll: Math.atan2(l.y, up.y) * deg,
      heading: Math.atan2(f.x, f.z), speed: this.speed ?? 0, slip: this.slip ?? 0, sink, odometer: this.odometer, time: this.time,
      sand: this.wheels.reduce((s, w) => s + w.soil.sand, 0) / 6,
    };
  }

  dispose() { this.world.free(); }
}
