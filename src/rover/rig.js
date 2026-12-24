// Moving parts of the NASA model. In the file all six wheels are one object and the whole suspension another; here
// each connected piece of their geometry is assigned to a bone (rocker, bogie, steering fork, wheel), so they move
// with the physics without adding draw calls.
import * as THREE from 'three/webgpu';

// Pivot heights and positions measured on the model, in its own metres (y up, z forward, both sides alike).
const ROCKER_PIVOT = { y: 0.89, z: 0.22 };
const BOGIE_PIVOT = { y: 0.66, z: -0.535 };
const SIDES = ['L', 'R']; // left is +X

/** Connected pieces of an indexed geometry: piece number per vertex and centre and top of each piece. */
function pieces(geometry) {
  const p = geometry.attributes.position, index = geometry.index;
  const byPlace = new Map(), parent = new Int32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const key = `${Math.round(p.getX(i) * 2000)},${Math.round(p.getY(i) * 2000)},${Math.round(p.getZ(i) * 2000)}`;
    if (!byPlace.has(key)) byPlace.set(key, i);
    parent[i] = byPlace.get(key);
  }
  const root = (a) => {
    while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; }
    return a;
  };
  for (let t = 0; t < index.count; t += 3) {
    const a = root(index.getX(t));
    parent[root(index.getX(t + 1))] = a;
    parent[root(index.getX(t + 2))] = a;
  }
  const boxes = new Map(), of = new Int32Array(p.count);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    of[i] = root(i);
    if (!boxes.has(of[i])) boxes.set(of[i], new THREE.Box3());
    boxes.get(of[i]).expandByPoint(v.fromBufferAttribute(p, i));
  }
  return { of, boxes };
}

/**
 * model: the loaded scene, already scaled and placed (roverRot = 0). Returns { geometry, pose(sim) }, or null if the
 * expected objects are missing. geometry describes the wheels for RoverSim.
 */
export function createRig(model) {
  const wheelRoot = model.getObjectByName('Wheels_objs'), linkRoot = model.getObjectByName('suspension');
  if (!wheelRoot || !linkRoot) return null;
  const meshesOf = (root) => { const list = []; root.traverse((o) => { if (o.isMesh) list.push(o); }); return list; };

  // Wheels: tyres are the big pieces of the dark aluminium mesh.
  const tyres = new THREE.Box3().makeEmpty();
  const centres = {};
  for (const mesh of meshesOf(wheelRoot)) {
    for (const box of pieces(mesh.geometry).boxes.values()) {
      const size = box.getSize(new THREE.Vector3());
      if (size.y < 0.5) continue;
      const c = box.getCenter(new THREE.Vector3());
      const id = (c.x > 0 ? 'L' : 'R') + (c.z > 0.5 ? 0 : c.z > -0.5 ? 1 : 2);
      if (centres[id] && centres[id].size.x > size.x) continue;
      centres[id] = { c: c.add(wheelRoot.position), size };
      tyres.union(box);
    }
  }
  if (Object.keys(centres).length !== 6) return null;

  const root = new THREE.Bone();
  root.name = 'rig';
  model.add(root);
  const bones = [root], at = new Map([[root, new THREE.Vector3()]]);
  const bone = (name, parent, x, y, z) => {
    const b = new THREE.Bone(), place = new THREE.Vector3(x, y, z);
    b.name = name;
    b.position.copy(place).sub(at.get(parent));
    parent.add(b);
    at.set(b, place);
    bones.push(b);
    return b;
  };
  const sides = SIDES.map((side) => {
    const x = side === 'L' ? 0.8 : -0.8;
    const rocker = bone(`rocker${side}`, root, x, ROCKER_PIVOT.y, ROCKER_PIVOT.z);
    const bogie = bone(`bogie${side}`, rocker, x, BOGIE_PIVOT.y, BOGIE_PIVOT.z);
    const wheels = [0, 1, 2].map((i) => {
      const { c } = centres[side + i];
      const fork = bone(`fork${side}${i}`, i === 0 ? rocker : bogie, c.x, c.y, c.z);
      return { fork, spin: bone(`wheel${side}${i}`, fork, c.x, c.y, c.z), home: fork.position.clone(), centre: c };
    });
    return { rocker, bogie, wheels };
  });

  // Which bone carries a piece of the suspension; c is its centre and top its highest point, in model metres.
  const linkBone = (c, top) => {
    const s = sides[c.x > 0 ? 0 : 1];
    if (Math.abs(c.x) < 0.68 && top > 1.0) return root; // differential bar on the deck
    if (c.z > 0.93) return top < 0.68 ? s.wheels[0].fork : s.rocker;
    if (c.z < -1.0) return top < 0.68 ? s.wheels[2].fork : s.bogie;
    if (c.z < -0.44) return s.bogie;
    return top < 0.66 ? s.bogie : s.rocker; // middle wheel strut, or the arm above it
  };

  model.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  const skin = (mesh, pick) => {
    const { of, boxes } = pieces(mesh.geometry);
    const owner = new Map();
    for (const [piece, box] of boxes) {
      const c = box.getCenter(new THREE.Vector3());
      owner.set(piece, bones.indexOf(pick(c, box)));
    }
    const joints = new Uint16Array(of.length * 4), weights = new Float32Array(of.length * 4);
    of.forEach((piece, i) => { joints[i * 4] = owner.get(piece); weights[i * 4] = 1; });
    mesh.geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
    mesh.geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
    const skinned = new THREE.SkinnedMesh(mesh.geometry, mesh.material);
    skinned.name = mesh.name;
    skinned.position.copy(mesh.position);
    skinned.quaternion.copy(mesh.quaternion);
    skinned.scale.copy(mesh.scale);
    skinned.frustumCulled = false;
    mesh.parent.add(skinned);
    mesh.removeFromParent();
    skinned.updateMatrixWorld(true);
    skinned.bind(skeleton, skinned.matrixWorld);
  };
  // How far out each point of a wheel is: 1 on the ribs that touch the ground, 0 on the skin between them.
  const outer = (tyres.max.y - tyres.min.y) / 2;
  for (const { geometry: g } of meshesOf(wheelRoot)) {
    const p = g.attributes.position, worn = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), id = (x > 0 ? 'L' : 'R') + (z > 0.5 ? 0 : z > -0.5 ? 1 : 2), { c } = centres[id];
      const r = Math.hypot(p.getY(i) + wheelRoot.position.y - c.y, z + wheelRoot.position.z - c.z) / outer;
      worn[i] = THREE.MathUtils.smoothstep(r, 0.955, 0.985);
    }
    g.setAttribute('worn', new THREE.BufferAttribute(worn, 1));
  }
  for (const mesh of meshesOf(wheelRoot)) {
    skin(mesh, (c) => sides[c.x > 0 ? 0 : 1].wheels[c.z > 0.5 ? 0 : c.z > -0.5 ? 1 : 2].spin);
  }
  for (const mesh of meshesOf(linkRoot)) {
    skin(mesh, (c, box) => linkBone(c.add(linkRoot.position), box.max.y + linkRoot.position.y));
  }

  const s = model.scale.x, toRover = (c) => c.clone().multiplyScalar(s).add(model.position);
  const radius = (tyres.max.y - tyres.min.y) / 2 * s;
  const geometry = {
    radius,
    width: centres.L0.size.x * s,
    hubs: SIDES.flatMap((side) => [0, 1, 2].map((i) => { const h = toRover(centres[side + i].c); return { x: h.x, y: h.y, z: h.z }; })),
    rockerZ: ROCKER_PIVOT.z * s + model.position.z,
    bogieZ: BOGIE_PIVOT.z * s + model.position.z,
    rockerY: ROCKER_PIVOT.y * s + model.position.y,
    bogieY: BOGIE_PIVOT.y * s + model.position.y,
  };

  /** Copy linkage, steering and rolling angles from the simulation. */
  function pose(sim) {
    sides.forEach(({ rocker, bogie, wheels }, k) => {
      const a = k === 0 ? sim.links[2] : -sim.links[2], b = sim.links[k];
      rocker.rotation.x = a;
      bogie.rotation.x = b - a;
      wheels.forEach(({ fork, spin, home, centre }, i) => {
        const w = sim.wheels[k * 3 + i];
        // Hub height given by the linkage; the rest (tyre and soil give) moves the fork a little.
        const angle = i === 0 ? a : b;
        const pivot = i === 0 ? at.get(rocker) : at.get(bogie);
        const swing = (p, q, t) => (p.y - q.y) * Math.cos(t) - (p.z - q.z) * Math.sin(t);
        let y = pivot.y + swing(centre, pivot, angle);
        if (i > 0) y = at.get(rocker).y + swing(pivot, at.get(rocker), a) + swing(centre, pivot, b);
        fork.position.y = home.y + (centre.y + w.lift / s - y) / Math.cos(angle);
        fork.rotation.y = w.steer;
        spin.rotation.x = w.spin;
      });
    });
  }
  return { geometry, pose };
}
