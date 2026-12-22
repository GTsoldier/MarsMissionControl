// A line painted on the ground (planned and driven paths): constant width near the camera, never thinner than a few
// pixels far away. Colour by risk, dashes where the ground is not known.
import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraPosition, positionLocal, varying, vec3, vec4, uniform, mix, smoothstep, fract, max, abs, mrt } from 'three/tsl';

const MAX = 4096;

export function createGroundRibbon({ colors, width = 0.09, opacity = 0.95, flow = 0 }) {
  const geo = new THREE.BufferGeometry();
  const attrs = [['position', 3], ['info', 4], ['side', 2]].map(([name, n]) => {
    const a = new THREE.BufferAttribute(new Float32Array(MAX * 2 * n), n).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute(name, a);
    return a;
  });
  const index = new Uint32Array((MAX - 1) * 6);
  for (let i = 0; i < MAX - 1; i++) index.set([i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3], i * 6);
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.setDrawRange(0, 0);

  // info: distance along the line, risk 0..2, known 0/1, which edge (-1/1).
  const info = varying(attribute('info', 'vec4')), time = uniform(0), strength = uniform(opacity);
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
  const tones = colors.map((c) => uniform(new THREE.Color(c)));
  material.positionNode = Fn(() => {
    const d = cameraPosition.sub(positionLocal).length();
    const wide = max(d.mul(0.0022), width);
    const p = positionLocal.add(vec3(attribute('side', 'vec2').x, 0, attribute('side', 'vec2').y).mul(wide).mul(attribute('info', 'vec4').w));
    const ray = cameraPosition.sub(p);
    return p.add(ray.div(d).mul(d.mul(0.004).add(d.mul(d).mul(0.0001)).add(0.05).min(d.mul(0.3))));
  })();
  material.colorNode = mix(mix(tones[0], tones[1], smoothstep(0.4, 0.6, info.y)), tones[2], smoothstep(1.4, 1.6, info.y));
  const edge = smoothstep(1, 0.7, abs(info.w));
  const dash = smoothstep(0.4, 0.46, abs(fract(info.x.div(1.6)).sub(0.5)).mul(2)).oneMinus();
  const pulse = smoothstep(0.75, 1, fract(info.x.div(7).sub(time.mul(flow)))).mul(flow > 0 ? 0.35 : 0);
  material.opacityNode = edge.mul(mix(dash, 1, smoothstep(0.4, 0.6, info.z))).mul(pulse.add(0.65)).mul(strength);
  material.mrtNode = mrt({ normal: vec4(0) });

  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 6;

  /** points: { x, z, risk = 0, known = true }. */
  mesh.userData.set = (points, heightAt) => {
    // Drop repeated points: they have no direction.
    const list = [];
    for (const p of points) {
      const q = list[list.length - 1];
      if (!q || Math.hypot(p.x - q.x, p.z - q.z) > 0.05) list.push(p);
    }
    const stride = Math.max(1, Math.ceil(list.length / MAX));
    const kept = list.filter((_, i) => i % stride === 0 || i === list.length - 1).slice(0, MAX);
    const [pos, inf, side] = attrs.map((a) => a.array);
    let along = 0;
    kept.forEach((p, i) => {
      const a = kept[Math.max(0, i - 1)], b = kept[Math.min(kept.length - 1, i + 1)];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1, sx = (b.z - a.z) / l, sz = -(b.x - a.x) / l;
      if (i) along += Math.hypot(p.x - kept[i - 1].x, p.z - kept[i - 1].z);
      const y = heightAt(p.x, p.z) + 0.03;
      for (let e = 0; e < 2; e++) {
        const v = i * 2 + e;
        pos.set([p.x, y, p.z], v * 3);
        inf.set([along, p.risk ?? 0, p.known === false ? 0 : 1, e * 2 - 1], v * 4);
        side.set([sx, sz], v * 2);
      }
    });
    for (const a of attrs) a.needsUpdate = true;
    geo.setDrawRange(0, Math.max(0, kept.length - 1) * 6);
    mesh.visible = kept.length > 1;
  };
  mesh.userData.tick = (seconds) => { time.value = seconds; };
  return mesh;
}
