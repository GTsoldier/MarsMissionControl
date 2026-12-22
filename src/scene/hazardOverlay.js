// The hazard map painted on the ground while planning: a light hatching, amber where care is needed, denser and red where
// the rover must not go; nothing where the ground is good. A thin dotted edge marks how far the pictures reach.
import * as THREE from 'three/webgpu';
import { Fn, If, output, positionWorld, positionView, texture, uniform, vec3, vec4, mix, smoothstep, fract, abs, max, fwidth } from 'three/tsl';

const AMBER = new THREE.Color('#ffa21f'), RED = new THREE.Color('#ff2a35'), EDGE = new THREE.Color('#7ff5e6');

export function createHazardOverlay(knowledge) {
  const { n, half, cells } = knowledge;
  // r: risk, g: known. Two channels, so that filtering does not mix them.
  const data = new Uint8Array(n * n * 2);
  const map = new THREE.DataTexture(data, n, n, THREE.RGFormat, THREE.UnsignedByteType);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const amount = uniform(0), amber = uniform(AMBER), red = uniform(RED), rim = uniform(EDGE);
  let version = -1;

  const paint = Fn(() => {
    const c = vec4(output).toVar();
    If(amount.greaterThan(0), () => {
      const p = positionWorld.xz, at = texture(map, p.add(half).div(n)).level(0).rg.toVar();
      const risk = smoothstep(0.22, 0.75, at.r).toVar(), known = at.g;
      const near = smoothstep(620, 260, positionView.length()).toVar();
      // Hatching across the slope of the screen: one stripe every 0.8 m, melting into an even tint far away.
      const wave = abs(fract(p.x.add(p.y).div(0.8)).sub(0.5)).mul(2).toVar(), soft = fwidth(p.x.add(p.y)).div(0.4).clamp(0.02, 1).toVar();
      const width = mix(0.3, 0.72, risk);
      const stripe = mix(smoothstep(width.add(soft), width.sub(soft), wave), width, smoothstep(0.35, 0.9, soft));
      const heat = risk.greaterThan(0).select(stripe.mul(mix(0.3, 0.6, risk)), 0).mul(smoothstep(0, 0.12, risk)).mul(smoothstep(0.4, 0.7, known));
      const tone = mix(vec3(amber), vec3(red), smoothstep(0.45, 0.85, risk));
      const edge = smoothstep(0.32, 0.5, known).mul(smoothstep(0.68, 0.5, known)).mul(smoothstep(0.35, 0.5, abs(fract(p.x.sub(p.y).div(1.6)).sub(0.5)).mul(2))).mul(0.55);
      c.rgb.assign(mix(c.rgb, tone.mul(0.95), heat.mul(near).mul(amount)));
      c.rgb.assign(mix(c.rgb, vec3(rim).mul(0.9), max(edge, 0).mul(near).mul(amount)));
    });
    return c;
  })();

  return {
    paint,
    /** Call once per frame. shown: fades in and out. */
    update(dt, shown) {
      const target = shown ? 1 : 0;
      amount.value += Math.min(1, dt * 4) * (target - amount.value);
      if (Math.abs(target - amount.value) < 0.01) amount.value = target;
      if (!shown || version === knowledge.version) return;
      version = knowledge.version;
      for (let k = 0; k < cells.length; k++) {
        const v = cells[k];
        data[k * 2] = v ? v - 1 : 0;
        data[k * 2 + 1] = v ? 255 : 0;
      }
      map.needsUpdate = true;
    },
    /** Off at once, for the rover's own pictures. */
    hide() { const was = amount.value; amount.value = 0; return () => { amount.value = was; }; },
  };
}
