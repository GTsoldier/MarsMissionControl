// The front of the dust storm (sim/storm.js): a curved wall of billowing dust, real geometry, so that hills stand in front of it
// and it moves against them. Lit by the same sun and sky as everything else. Kept out of the ordinary fog: it has its own.
import * as THREE from 'three/webgpu';
import {
  Fn, uniform, uv, texture, vec2, vec3, vec4, float, sin, cos, abs, smoothstep, mix, min, exp, normalize, varying, varyingProperty, cameraPosition, pow,
} from 'three/tsl';
import { STORM_FROM, STORM_HEIGHT } from '../sim/storm.js';
import { N } from './billows.js';

const ARC = 3.9; // radians of horizon it takes
const TILE = 4600, BULGE = 1500; // metres: size of the pattern, how far the puffs stick out
const DEEP = 500; // metres below the rover: its foot is behind the hills

/** The pattern arrives a moment later: until then the wall is not drawn. */
function billowTexture(ready) {
  const t = new THREE.DataTexture(new Uint8Array(N * N * 4), N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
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
  const v = varying(uv().y), turn = varying(uv().x.sub(0.5).mul(ARC));
  const place = varyingProperty('vec2', 'stormPlace'), top = varyingProperty('float', 'stormTop');
  m.positionNode = Fn(() => {
    const { x, y } = uv(), a = x.sub(0.5).mul(ARC), across = a.mul(distance);
    // Its crest: two waves of the same pattern, very large.
    const crest = texture(map, vec2(across.div(TILE * 3.1).add(0.37), 0.21)).level(3).r.add(texture(map, vec2(across.div(TILE * 1.2), 0.67)).level(3).r.mul(0.5));
    // Far away only its longest waves are left, on a higher bank: ragged tips behind the hills would look like bushes.
    top.assign(mix(crest.mul(0.8).add(0.4), crest.mul(0.28).add(1.75), far).mul(STORM_HEIGHT).mul(smoothstep(ARC / 2, 0.75, abs(a)))); // it sinks below the horizon at both ends
    const h = y.mul(top.add(DEEP)).sub(DEEP);
    place.assign(vec2(across, h.sub(clock.mul(14))).div(far.mul(2.4).add(1).mul(TILE)));
    const puff = texture(map, place).level(1).r.sub(0.45).mul(BULGE);
    const back = y.mul(0.25).add(pow(y, 5).mul(0.9)).mul(STORM_HEIGHT);
    const r = distance.mul(smoothstep(0.5, 1.95, abs(a)).mul(0.55).add(1)).add(back).sub(puff.mul(min(1, distance.div(5000)))).max(80);
    const angle = a.add(bearing);
    return anchor.add(vec3(sin(angle).mul(r), h, cos(angle).mul(r)));
  })();

  const dir = vec3(sin(turn.add(bearing)), 0, cos(turn.add(bearing))), side = vec3(cos(turn.add(bearing)), 0, sin(turn.add(bearing)).negate());
  const surface = Fn(() => {
    const big = texture(map, place).toVar(), mid = texture(map, place.mul(2.7).sub(vec2(0.13, clock.mul(0.004)))).toVar(), small = texture(map, place.mul(9.1).add(vec2(0.4, clock.mul(-0.011)))).toVar();
    const close = smoothstep(30000, 5000, distance);
    const calm = float(1).sub(far.mul(0.72)); // the air in between takes the detail away
    const slope = big.gb.sub(0.5).mul(1.7).add(mid.gb.sub(0.5).mul(0.75)).add(small.gb.sub(0.5).mul(close).mul(0.4)).toVar();
    slope.mulAssign(calm);
    const n = normalize(side.mul(slope.x).add(vec3(0, 1, 0).mul(slope.y.add(v.mul(0.55)))).sub(dir.mul(0.85)));
    const folds = big.a.mul(mid.a.mul(0.45).add(0.6)).mul(mix(1, small.a.mul(0.25).add(0.8), close)).clamp(0, 1).toVar();
    folds.assign(mix(float(0.8), folds, calm));
    const { sunDirection, hazeColor } = sky;

    const facing = n.dot(sunDirection).add(0.55).div(1.55).max(0).pow(1.3);
    // Dust passes light on: the edges glow when the sun is behind.
    const eye = normalize(cameraPosition.sub(anchor.add(dir.mul(distance)).add(vec3(0, v.mul(top), 0)))).negate();
    const through = pow(eye.dot(sunDirection).max(0), 5).mul(smoothstep(0.55, 1, v)).mul(0.5);
    const dust = mix(vec3(0.4, 0.2, 0.1), vec3(0.72, 0.45, 0.26), smoothstep(0.02, 0.75, v).mul(folds.mul(0.6).add(0.4)));
    const sky1 = hazeColor(vec3(dir.x, 0.35, dir.z));
    const lit = dust.mul(radiance.mul(vec3(1, 0.84, 0.68)).mul(facing.mul(folds.mul(0.8).add(0.2)).mul(0.36).add(through))).add(dust.mul(sky1).mul(n.y.mul(0.3).add(0.62)).mul(folds.mul(0.75).add(0.25)));
    // Air in between, and loose dust along the foot.
    const air = float(1).sub(exp(distance.div(-70000)));
    const foot = exp(v.mul(top).div(-300)).mul(0.55);
    const color = mix(lit, sky1, air.mul(0.75)), out = mix(color, lit.mul(0.6).add(dust.mul(sky1).mul(0.35)), foot);
    const rag = float(1).sub(far.mul(0.75));
    const edge = smoothstep(0, mix(0.2, 0.34, far), float(1).sub(v).add(mid.r.sub(0.5).mul(0.2).add(small.r.sub(0.5).mul(0.08)).mul(rag)));
    return vec4(out, edge.mul(fade).mul(smoothstep(ARC / 2, 1.5, abs(turn))));
  })();
  m.colorNode = surface.rgb;
  m.opacityNode = surface.a;

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 560, 110), m);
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
