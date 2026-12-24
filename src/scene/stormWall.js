// The front of the dust storm (sim/storm.js): a bank of dust with real depth. A curved sheet, real geometry, stands where the
// front is, so that hills hide its foot and it moves against them; behind each of its points the line of sight goes on through
// the dust, a step at a time, adding up what light comes back. So it has no surface: puffs melt into each other and let light
// through, and a relief drawn on a sheet, which looked like rock, is gone. Kept out of the ordinary fog: it has its own.
import * as THREE from 'three/webgpu';
import {
  Fn, Loop, Break, If, uniform, uv, texture3D, vec3, vec4, float, sin, cos, abs, max, smoothstep, mix, min, exp, normalize, varying, varyingProperty, cameraPosition, pow,
} from 'three/tsl';
import { STORM_FROM, STORM_HEIGHT } from '../sim/storm.js';
import { N } from './billows.js';

const ARC = 3.9; // radians of horizon it takes
const TILE = 5200; // metres: the block of puffs
const DEEP = 500; // metres below the rover: its foot is behind the hills
const ABOVE = 1.35; // height of the sheet over the average height of the dust: room for the tallest puffs
const STEPS = 14, STEP = 120; // metres into the dust

/** The pattern arrives a moment later: until then the wall is not drawn. */
function billowTexture(ready) {
  const t = new THREE.Data3DTexture(new Uint8Array(N ** 3 * 2), N, N, N);
  t.format = THREE.RGFormat;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  const worker = new Worker(new URL('./billowsWorker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => { t.image.data = data; t.needsUpdate = true; ready(); worker.terminate(); };
  worker.onerror = (err) => console.warn('the storm has no wall', err.message);
  return t;
}

export function createStormWall({ sky, radiance }) {
  let drawn = false;
  const map = billowTexture(() => { drawn = true; });
  const anchor = uniform(new THREE.Vector3()), distance = uniform(50000), far = uniform(1), clock = uniform(0), fade = uniform(1);
  const bearing = Math.atan2(STORM_FROM.x, STORM_FROM.z);

  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, fog: false, side: THREE.DoubleSide });
  const turn = varying(uv().x.sub(0.5).mul(ARC));
  const height = varyingProperty('float', 'stormHeight'), top = varyingProperty('float', 'stormTop'), leaning = varyingProperty('float', 'stormLean');
  m.positionNode = Fn(() => {
    const { x, y } = uv(), a = x.sub(0.5).mul(ARC);
    top.assign(float(STORM_HEIGHT).mul(mix(1.12, 1.85, far)).mul(smoothstep(ARC / 2, 0.75, abs(a)))); // it sinks below the horizon at both ends
    const h = y.mul(top.mul(ABOVE).add(DEEP)).sub(DEEP);
    const back = max(h, 0).mul(0.3); // leans away
    const r = distance.mul(smoothstep(0.5, 1.95, abs(a)).mul(0.55).add(1)).add(back).max(80), angle = a.add(bearing);
    height.assign(h);
    leaning.assign(back);
    return anchor.add(vec3(sin(angle).mul(r), h, cos(angle).mul(r)));
  })();

  const angle = turn.add(bearing), dir = vec3(sin(angle), 0, cos(angle)), side = vec3(cos(angle), 0, sin(angle).negate());
  const spread = far.mul(2.2).add(1); // far away only its longest waves are left
  const reach = spread.mul(TILE), pitch = far.mul(1.6).add(1).mul(STEP);
  /** Thickness of the dust, 0..1, at a point of the bank: metres across, up and inwards. */
  const thickness = (p, fine) => {
    const flow = p.sub(vec3(0, clock.mul(15), clock.mul(-11))); // it boils upwards and rolls over
    const q = flow.div(reach), large = texture3D(map, q, 0).r;
    const small = fine ? texture3D(map, flow.div(reach.mul(0.27)).add(vec3(0.3, clock.mul(0.006), 0.1)), 0).g : float(0.3);
    const wisps = fine ? texture3D(map, flow.div(reach.mul(0.083)).add(vec3(0.7, clock.mul(-0.012), 0.4)), 0).g : float(0.3);
    const up = p.y.div(top);
    // Thin at the front and toward the crest, solid inside and near the ground.
    const body = large.mul(1.3).add(0.05).add(small.sub(0.3).mul(mix(0.5, 0.3, far))).add(wisps.sub(0.3).mul(mix(0.2, 0.07, far))).add(p.z.div(pitch.mul(STEPS)).mul(0.62)).add(smoothstep(0.35, 0, up).mul(0.18)).sub(smoothstep(0.4, 1.15, up).mul(1.45));
    return smoothstep(0.38, 0.84, body);
  };

  const surface = Fn(() => {
    const { sunDirection, hazeColor } = sky;
    const eye = normalize(anchor.add(dir.mul(distance.add(leaning))).add(vec3(0, height, 0)).sub(cameraPosition));
    const way = vec3(eye.dot(side), eye.y, eye.dot(dir).max(0.3)), sun = vec3(sunDirection.dot(side), sunDirection.y.max(0.12), sunDirection.dot(dir));
    const p = vec3(turn.mul(distance), height, 0).toVar(), thin = float(1).toVar(), light = vec3(0).toVar();
    const sky1 = hazeColor(vec3(dir.x, 0.35, dir.z)).toVar();
    // Dust sends light on mostly forwards: with the sun behind it, the thin edges glow.
    const ahead = pow(eye.dot(sunDirection).max(0), 6).mul(1.1).add(0.3), warm = radiance.mul(vec3(1, 0.84, 0.68)).toVar();
    Loop(STEPS, () => {
      const dense = thickness(p, true).toVar();
      If(dense.greaterThan(0.004), () => {
        const shade = exp(thickness(p.add(sun.mul(pitch.mul(1.7))), true).add(thickness(p.add(sun.mul(pitch.mul(4.5))), false)).mul(-1.25)).toVar(), up = p.y.div(top).clamp(0, 1);
        const dust = mix(vec3(0.3, 0.135, 0.062), vec3(0.6, 0.35, 0.19), up.mul(0.6).add(shade.mul(0.4)));
        const lit = dust.mul(warm.mul(shade).mul(ahead).add(sky1.mul(shade.mul(0.62).add(up.mul(0.16)).add(0.17))));
        const kept = exp(dense.mul(-0.85));
        light.addAssign(lit.mul(thin).mul(kept.oneMinus()));
        thin.mulAssign(kept);
      });
      If(thin.lessThan(0.02), () => { Break(); });
      p.addAssign(way.mul(pitch));
    });
    const solid = thin.oneMinus(), color = light.div(max(solid, 0.001)).toVar();
    // Air in between, and loose dust running ahead along the ground.
    const air = float(1).sub(exp(distance.div(-52000))), foot = exp(max(height, 0).div(-260)).mul(0.6);
    const low = sky1.mul(vec3(0.66, 0.5, 0.38)).toVar();
    color.assign(mix(low, color, smoothstep(0, 0.14, solid))); // its colour comes in with it: else a step in the sky, where the first wisp begins
    color.assign(mix(color, low, foot));
    color.assign(mix(color, sky1, air.mul(0.8)));
    const alpha = smoothstep(0, 0.94, max(solid, foot.mul(1.4))).mul(smoothstep(ABOVE, ABOVE * 0.86, height.div(top)));
    return vec4(color, min(1, alpha).mul(fade).mul(smoothstep(ARC / 2, 1.5, abs(turn))));
  })();
  m.colorNode = surface.rgb;
  m.opacityNode = surface.a;

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 160, 24), m);
  mesh.name = 'storm-wall';
  mesh.frustumCulled = false;
  mesh.visible = false;
  /** storm: from stormAt(), or null; at: where the rover is. */
  mesh.userData.update = (storm, at, seconds) => {
    mesh.visible = drawn && !!storm && storm.inside < 0.97;
    if (!mesh.visible) return;
    anchor.value.copy(at);
    distance.value = storm.distance;
    far.value = THREE.MathUtils.smoothstep(storm.distance, 8000, 50000);
    clock.value = seconds;
    fade.value = 1 - storm.inside ** 2;
  };
  return mesh;
}
