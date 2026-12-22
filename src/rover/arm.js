// The robotic arm of the NASA model, moved for real: shoulder azimuth, shoulder, elbow, wrist, turret. In the file it is folded
// across the nose, along -X; its joints are found by name, and each piece keeps its own meshes (mergeParts.js).
import * as THREE from 'three/webgpu';

const NAMES = ['arm003', 'arm002', 'arm', 'arm004', 'turret_obj']; // each inside the one before
const TIP = new THREE.Vector3(-0.034, 0.176, 0.37); // end of the drill from the turret joint, folded, in model metres
const AIM = -14 * (Math.PI / 180); // the drill points a little downwards
const HOVER = 0.28, DEPTH = 0.035; // metres: where it stops before touching, how far it goes in
// The work, as parts of the whole: unfold, approach, drill, retreat, fold.
const OPEN = 0.16, TOUCH = 0.24, DONE = 0.8, CLEAR = 0.86;
const ease = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Call once the model is in its final pose, before mergeParts. Null if the model has no such arm. */
export function createArm(model) {
  const nodes = NAMES.map((name) => model.getObjectByName(name));
  if (nodes.some((n) => !n)) return null;
  model.updateMatrixWorld(true);
  const pivots = nodes.map((n) => model.worldToLocal(n.getWorldPosition(new THREE.Vector3())));
  const joints = pivots.map((p, i) => {
    const g = new THREE.Group();
    g.name = `joint-${NAMES[i]}`;
    g.position.copy(p).sub(pivots[i - 1] ?? new THREE.Vector3());
    return g;
  });
  joints.forEach((g, i) => (joints[i - 1] ?? model).add(g));

  // In the plane of the arm: u forward (folded: -X), v up.
  const [azimuth, shoulder, elbow, wrist, turret] = pivots, flat = (a, b) => [a.x - b.x, b.y - a.y];
  const [u1, v1] = flat(shoulder, elbow), [u2, v2] = flat(elbow, wrist), [u3, v3] = flat(wrist, turret);
  const upper = Math.hypot(u1, v1), fore = Math.hypot(u2, v2), upperRest = Math.atan2(v1, u1), foreRest = Math.atan2(v2, u2);
  const toolU = TIP.z - u3, toolV = -v3 - TIP.y; // the turret hangs from the wrist, turned so that the drill points forward
  const aside = turret.z - TIP.x - azimuth.z;

  /** Angles that bring the drill to a point (model axes), `short` metres before it. */
  function solve(point, short) {
    const x = point.x - azimuth.x, z = point.z - azimuth.z, r = Math.sqrt(Math.max(0.01, x * x + z * z - aside * aside));
    const yaw = Math.atan2(aside, -r) - Math.atan2(z, x);
    const c = Math.cos(AIM), s = Math.sin(AIM), u = r - short * c, v = point.y - azimuth.y - short * s;
    let du = u - (toolU * c - toolV * s) - (azimuth.x - shoulder.x), dv = v - (toolU * s + toolV * c) - (shoulder.y - azimuth.y);
    const d = Math.hypot(du, dv), most = (upper + fore) * 0.998;
    if (d > most) { du *= most / d; dv *= most / d; }
    const span = Math.min(d, most), a = Math.atan2(dv, du) + Math.acos(Math.min(1, Math.max(-1, (upper ** 2 + span ** 2 - fore ** 2) / (2 * upper * span))));
    const b = Math.atan2(dv - upper * Math.sin(a), du - upper * Math.cos(a));
    let forearm = b - foreRest; // it opens over the top
    while (forearm > 0) forearm -= 2 * Math.PI;
    const lift = a - upperRest;
    return [Math.atan2(Math.sin(yaw), Math.cos(yaw)), -lift, -(forearm - lift), -(AIM - Math.PI - forearm), Math.PI / 2];
  }

  const point = new THREE.Vector3();
  let folded = true;
  /** work: { at (world), done: 0..1 }, or null to keep the arm folded. The matrices of the rover must be up to date. */
  function pose(work) {
    if (!work) {
      if (!folded) for (const g of joints) g.rotation.set(0, 0, 0);
      folded = true;
      return;
    }
    folded = false;
    const { done } = work, scale = model.scale.x;
    model.worldToLocal(point.copy(work.at));
    const near = Math.min(ease(OPEN, TOUCH, done), 1 - ease(DONE, CLEAR, done)), deep = ease(TOUCH, DONE, done) * near;
    const angles = solve(point, (HOVER * (1 - near) - DEPTH * deep) / scale);
    // First it swings out in front, then it opens; folding is the same backwards.
    const open = Math.min(done / OPEN, (1 - done) / (1 - CLEAR)), swing = ease(0, 0.6, open), reach = ease(0.25, 1, open);
    angles.forEach((a, i) => { joints[i].rotation[i === 0 || i === 4 ? 'y' : 'z'] = a * (i === 0 ? swing : i === 4 ? ease(0.4, 1, open) : reach); });
    joints[4].rotation.y += deep > 0 && deep < 1 ? Math.sin(done * 9000) * 0.0012 : 0; // it shakes while it drills
  }

  /** The joint that carries a mesh of the model, or null. */
  function carrier(o) {
    for (let p = o; p; p = p.parent) { const i = nodes.indexOf(p); if (i >= 0) return joints[i]; }
    return null;
  }
  return { joints, pivots, pose, carrier, isDrilling: (done) => done > TOUCH && done < DONE };
}
