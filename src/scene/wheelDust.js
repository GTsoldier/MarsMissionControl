// Dust and sand thrown up by the wheels. At 4 cm/s a rolling wheel raises almost nothing: puffs come from slipping,
// and grow with the time scale because they are shown in real time.
import * as THREE from 'three/webgpu';
import { Fn, instancedBufferAttribute, uv, vec3, vec4, smoothstep, color, cameraViewMatrix, positionGeometry, mrt } from 'three/tsl';

const COUNT = 192;

export function createWheelDust(field) {
  const place = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 4), 4).setUsage(THREE.DynamicDrawUsage); // xyz, size
  const look = new THREE.InstancedBufferAttribute(new Float32Array(COUNT), 1).setUsage(THREE.DynamicDrawUsage); // opacity

  // Lit like a patch of ground, so it follows sun, relief shadows and haze.
  const material = new THREE.MeshLambertNodeMaterial({ transparent: true, depthWrite: false });
  const at = instancedBufferAttribute(place), opacity = instancedBufferAttribute(look);
  material.positionNode = Fn(() => {
    const right = vec3(cameraViewMatrix.element(0).x, cameraViewMatrix.element(1).x, cameraViewMatrix.element(2).x);
    const up = vec3(cameraViewMatrix.element(0).y, cameraViewMatrix.element(1).y, cameraViewMatrix.element(2).y);
    return at.xyz.add(right.mul(positionGeometry.x).add(up.mul(positionGeometry.y)).mul(at.w));
  })();
  material.normalNode = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz;
  material.colorNode = color(0xc99c72);
  const r = uv().sub(0.5).length().mul(2);
  material.opacityNode = smoothstep(1, 0, r).pow(1.6).mul(opacity);
  material.mrtNode = mrt({ normal: vec4(0) }); // zero alpha: leaves the normals used by ambient occlusion alone

  const geo = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
  geo.instanceCount = COUNT;
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'wheel-dust';
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 5;

  const puffs = Array.from({ length: COUNT }, () => ({ age: 1, life: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0, dense: 0 }));
  let next = 0;
  const owed = new Float32Array(6);

  /** One puff of rock powder from the drill. */
  mesh.userData.powder = ({ x, y, z }, normal) => {
    const p = puffs[next], jitter = () => Math.random() - 0.5;
    next = (next + 1) % COUNT;
    Object.assign(p, {
      x: x + normal.x * 0.05, y, z: z + normal.z * 0.05, vx: normal.x * 0.12 + jitter() * 0.16 + 0.05, vy: 0.02 + Math.random() * 0.08, vz: normal.z * 0.12 + jitter() * 0.16,
      size: 0.03 + Math.random() * 0.04, age: 0, life: 0.7 + Math.random() * 0.7, dense: 0.13,
    });
  };

  mesh.userData.update = (sim, dt, timeScale) => {
    sim.wheels.forEach((w, i) => {
      if (!w.touching || !w.hubWorld || w.soil.grip > 0.8 || sim.parked) return;
      const speed = (w.slipSpeed + Math.abs(w.omega) * 0.02) * timeScale;
      owed[i] = Math.min(owed[i] + speed * (0.3 + w.soil.sand) * 22 * dt, 4);
      while (owed[i] >= 1) {
        owed[i]--;
        const p = puffs[next], back = -Math.sign(w.omega || 1), kick = Math.min(speed, 1.2);
        next = (next + 1) % COUNT;
        const jitter = () => Math.random() - 0.5;
        p.x = w.contact.x + jitter() * 0.25 + w.dir.x * back * 0.14;
        p.z = w.contact.z + jitter() * 0.25 + w.dir.z * back * 0.14;
        p.y = field.heightAt(p.x, p.z) + 0.03;
        p.vx = w.dir.x * back * kick * 0.4 + jitter() * 0.12 + 0.05; // light breeze
        p.vz = w.dir.z * back * kick * 0.4 + jitter() * 0.12;
        p.vy = 0.05 + kick * 0.22 * Math.random();
        p.size = 0.12 + Math.random() * 0.12;
        p.age = 0; p.life = 1.2 + Math.random() * 1.4;
        p.dense = Math.min(0.14 + kick * 0.42, 0.42);
      }
    });
    let alive = false;
    puffs.forEach((p, i) => {
      p.age += dt;
      const t = p.age / p.life;
      if (t < 1) {
        alive = true;
        const drag = Math.exp(-dt * 1.4);
        p.vx *= drag; p.vz *= drag; p.vy = p.vy * drag - 0.04 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        place.array.set([p.x, p.y, p.z, p.size * (1 + t * 3.2)], i * 4);
        look.array[i] = p.dense * Math.min(1, t * 8) * (1 - t) ** 1.5;
      } else { look.array[i] = 0; place.array[i * 4 + 3] = 0; }
    });
    mesh.visible = alive;
    if (alive) { place.needsUpdate = true; look.needsUpdate = true; }
  };
  return mesh;
}
