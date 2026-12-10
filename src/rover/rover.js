import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { color, mix, normalWorld, smoothstep, positionWorld, mx_noise_float } from 'three/tsl';

// Procedural rover inspired by Perseverance proportions (about 3 m long, 2.7 m wide, 2.2 m tall,
// 52.6 cm wheels, rocker-bogie suspension, mast cameras, MMRTG at the back, hexagonal high-gain antenna).
// Stand-in until a Blender model exists; forward is +Z, origin on the ground under the body center.

const WHEEL_RADIUS = 0.263;
const WHEEL_WIDTH = 0.25;
const TRACK = 2.5; // wheel center to wheel center, across
const WHEEL_Z = [1.08, -0.02, -1.08];

function dusty(baseHex, { roughness = 0.6, metalness = 0, dust = 0.45 } = {}) {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness, metalness });
  const top = smoothstep(0.25, 0.95, normalWorld.y);
  const speckle = mx_noise_float(positionWorld.mul(18.0)).mul(0.5).add(0.5);
  const amount = top.mul(dust).add(speckle.mul(0.08));
  mat.colorNode = mix(color(baseHex), color(0xb27350), amount);
  return mat;
}

function tubeBetween(a, b, radius, material, radialSegments = 10) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, radialSegments), material);
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

function box(w, h, d, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  return mesh;
}

function wheelGeometry() {
  const parts = [];
  // Rim: slightly curved drum.
  const drum = new THREE.CylinderGeometry(WHEEL_RADIUS * 0.975, WHEEL_RADIUS * 0.975, WHEEL_WIDTH, 64, 1, true);
  parts.push(drum);
  // Grousers: 48 gently curved treads (straight blades here, rotated slightly for the curve).
  for (let i = 0; i < 48; i++) {
    const g = new THREE.BoxGeometry(0.012, WHEEL_WIDTH * 0.96, 0.012);
    g.rotateX(0.18);
    g.translate(0, 0, WHEEL_RADIUS * 0.98);
    g.rotateY((i / 48) * Math.PI * 2);
    parts.push(g);
  }
  // Inner disc and six curved titanium spokes.
  const disc = new THREE.CircleGeometry(WHEEL_RADIUS * 0.95, 40);
  disc.rotateX(-Math.PI / 2);
  disc.translate(0, -WHEEL_WIDTH * 0.25, 0);
  parts.push(disc);
  for (let i = 0; i < 6; i++) {
    const spoke = new THREE.TorusGeometry(WHEEL_RADIUS * 0.45, 0.012, 6, 16, Math.PI * 0.55);
    spoke.rotateX(Math.PI / 2);
    spoke.translate(WHEEL_RADIUS * 0.4, WHEEL_WIDTH * 0.2, 0);
    spoke.rotateY((i / 6) * Math.PI * 2);
    parts.push(spoke);
  }
  const hub = new THREE.CylinderGeometry(0.06, 0.07, WHEEL_WIDTH * 0.7, 20);
  parts.push(hub);
  const nonIndexed = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of nonIndexed) {
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
  }
  const merged = mergeGeometries(nonIndexed);
  merged.rotateZ(Math.PI / 2); // axle along X
  return merged;
}

export function createRover() {
  const rover = new THREE.Group();
  rover.name = 'rover';

  const white = dusty(0xe8e4dc, { roughness: 0.55, dust: 0.5 });
  const offWhite = dusty(0xd2cdc3, { roughness: 0.6, dust: 0.4 });
  const dark = dusty(0x2b2a29, { roughness: 0.5, dust: 0.25 });
  const metal = dusty(0xa6a39d, { roughness: 0.45, metalness: 0.8, dust: 0.35 });
  const gold = new THREE.MeshStandardNodeMaterial({ color: 0xc8963e, roughness: 0.3, metalness: 1.0 });
  const lens = new THREE.MeshStandardNodeMaterial({ color: 0x050608, roughness: 0.08, metalness: 0.2 });
  const wheelMat = dusty(0x8e8b85, { roughness: 0.55, metalness: 0.7, dust: 0.65 });

  // Warm Electronics Box (body) and top deck.
  const bodyY = 0.98;
  rover.add(box(1.25, 0.5, 1.9, white, 0, bodyY, 0.0));
  rover.add(box(1.38, 0.06, 2.05, offWhite, 0, bodyY + 0.28, -0.02));
  rover.add(box(1.0, 0.18, 0.5, offWhite, -0.1, bodyY + 0.4, -0.45)); // sample handling housing
  rover.add(box(0.35, 0.12, 0.35, dark, 0.38, bodyY + 0.37, 0.15)); // instrument box
  rover.add(box(1.3, 0.06, 0.06, dark, 0, bodyY - 0.25, 0.95)); // front bumper bar

  // Mast with Mastcam-Z and SuperCam head.
  const mastBase = new THREE.Vector3(0.42, bodyY + 0.3, 0.72);
  const mastTop = new THREE.Vector3(0.42, 1.98, 0.72);
  rover.add(tubeBetween(mastBase, mastTop, 0.045, metal, 14));
  const head = new THREE.Group();
  head.position.copy(mastTop).add(new THREE.Vector3(0, 0.1, 0.02));
  head.add(box(0.46, 0.2, 0.26, white));
  head.add(box(0.2, 0.16, 0.14, white, 0, 0.12, -0.02)); // SuperCam
  for (const x of [-0.12, 0.12]) {
    const cam = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.08, 20), dark);
    cam.rotation.x = Math.PI / 2;
    cam.position.set(x, 0, 0.15);
    head.add(cam);
    const glass = new THREE.Mesh(new THREE.CircleGeometry(0.035, 20), lens);
    glass.position.set(x, 0, 0.191);
    head.add(glass);
  }
  const superLens = new THREE.Mesh(new THREE.CircleGeometry(0.05, 24), lens);
  superLens.position.set(0, 0.12, 0.051);
  head.add(superLens);
  head.rotation.y = -0.35;
  rover.add(head);

  // MMRTG at the back, tilted, with radiator fins and gold heat-exchanger panels.
  const rtg = new THREE.Group();
  rtg.position.set(0, bodyY + 0.22, -1.18);
  rtg.rotation.x = -0.55;
  rtg.add(new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.66, 24), dark));
  for (let i = 0; i < 8; i++) {
    const fin = box(0.02, 0.62, 0.17, dark);
    const a = (i / 8) * Math.PI * 2;
    fin.position.set(Math.cos(a) * 0.24, 0, Math.sin(a) * 0.24);
    fin.rotation.y = -a;
    rtg.add(fin);
  }
  rover.add(rtg);
  for (const x of [-0.5, 0.5]) {
    const panel = box(0.04, 0.42, 0.55, gold, x, bodyY + 0.15, -1.0);
    panel.rotation.x = -0.35;
    rover.add(panel);
    for (let k = 0; k < 6; k++) {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.52, 8), gold);
      tube.rotation.x = Math.PI / 2 - 0.35;
      tube.position.set(x + Math.sign(x) * 0.03, bodyY - 0.02 + k * 0.065, -1.0);
      rover.add(tube);
    }
  }

  // High-gain antenna: hexagonal paddle on a gimbal, left rear.
  const hga = new THREE.Group();
  hga.position.set(-0.48, bodyY + 0.62, -0.62);
  hga.add(tubeBetween(new THREE.Vector3(0, -0.34, 0), new THREE.Vector3(0, 0, 0), 0.03, metal));
  const paddle = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.04, 6), offWhite);
  paddle.rotation.set(Math.PI / 2 - 0.5, 0, 0.4);
  paddle.position.y = 0.06;
  hga.add(paddle);
  rover.add(hga);
  rover.add(tubeBetween(new THREE.Vector3(0.5, bodyY + 0.3, -0.75), new THREE.Vector3(0.5, bodyY + 0.62, -0.75), 0.025, offWhite)); // UHF

  // Robotic arm stowed across the front with the turret.
  const shoulder = new THREE.Vector3(-0.55, bodyY + 0.05, 1.0);
  const elbow = new THREE.Vector3(0.55, bodyY + 0.12, 1.12);
  rover.add(tubeBetween(shoulder, elbow, 0.05, white));
  rover.add(tubeBetween(elbow, new THREE.Vector3(-0.15, bodyY + 0.22, 1.2), 0.045, white));
  const turret = box(0.32, 0.36, 0.3, dark, -0.25, bodyY + 0.12, 1.24);
  rover.add(turret);
  rover.add(box(0.1, 0.1, 0.18, metal, -0.18, bodyY - 0.08, 1.3)); // drill

  // Rocker-bogie suspension and wheels.
  const wheelGeo = wheelGeometry();
  const wheels = [];
  for (const side of [-1, 1]) {
    const x = side * (TRACK / 2);
    const armX = side * 0.85;
    const pivot = new THREE.Vector3(armX, bodyY - 0.05, 0.25);
    const bogiePivot = new THREE.Vector3(armX, 0.62, -0.55);
    const front = new THREE.Vector3(armX, 0.66, WHEEL_Z[0]);
    rover.add(tubeBetween(pivot, front, 0.045, white));
    rover.add(tubeBetween(pivot, bogiePivot, 0.045, white));
    const mid = new THREE.Vector3(armX, 0.55, WHEEL_Z[1]);
    const rear = new THREE.Vector3(armX, 0.55, WHEEL_Z[2]);
    rover.add(tubeBetween(bogiePivot, mid, 0.04, white));
    rover.add(tubeBetween(bogiePivot, rear, 0.04, white));
    const joint = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), dark);
    joint.position.copy(pivot);
    rover.add(joint);
    const bj = joint.clone();
    bj.position.copy(bogiePivot);
    rover.add(bj);

    WHEEL_Z.forEach((z, i) => {
      const top = [front, mid, rear][i];
      const hub = new THREE.Vector3(x, WHEEL_RADIUS, z);
      // Strut from the arm down to the wheel, with the steering actuator on the corner wheels.
      rover.add(tubeBetween(top, new THREE.Vector3(x - side * 0.18, WHEEL_RADIUS + 0.12, z), 0.035, white));
      if (i !== 1) rover.add(box(0.14, 0.16, 0.14, dark, x - side * 0.18, WHEEL_RADIUS + 0.2, z));
      const wheel = new THREE.Mesh(wheelGeo, wheelMat);
      wheel.position.copy(hub);
      wheel.rotation.x = Math.random() * Math.PI;
      wheels.push(wheel);
      rover.add(wheel);
    });
  }

  rover.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  rover.userData.wheels = wheels;
  return rover;
}

/** Place the rover on the terrain: average wheel heights for Y, fit pitch and roll to the ground. */
export function placeRoverOnTerrain(rover, field, x, z, heading = 0) {
  // Wheel geometry: measured from the loaded model if available, procedural rover's otherwise.
  const { track = TRACK, front = WHEEL_Z[0], rear = WHEEL_Z[2] } = rover.userData.wheelBase ?? {};
  const c = Math.cos(heading), s = Math.sin(heading);
  const sample = (lx, lz) => field.heightAt(x + lx * c + lz * s, z - lx * s + lz * c);
  const hf = (sample(-track / 2, front) + sample(track / 2, front)) / 2;
  const hr = (sample(-track / 2, rear) + sample(track / 2, rear)) / 2;
  const hl = (sample(-track / 2, front) + sample(-track / 2, rear)) / 2;
  const hr2 = (sample(track / 2, front) + sample(track / 2, rear)) / 2;
  const y = (hf + hr) / 2;
  rover.position.set(x, y, z);
  rover.rotation.set(0, 0, 0);
  rover.rotation.order = 'YXZ';
  rover.rotation.y = heading;
  rover.rotation.x = -Math.atan2(hf - hr, front - rear);
  rover.rotation.z = Math.atan2(hr2 - hl, track);
  return rover;
}
