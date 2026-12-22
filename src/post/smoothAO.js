// GTAO turns its samples by a 5x5 tile of angles: left as it is, the tile shows as a fabric of dots on smooth, pale
// things (the rover). Averaging over exactly one tile removes it. Only points on the same surface are averaged, so
// contact shadows keep their edges.
import { Fn, Loop, abs, dot, float, getViewPosition, int, max, rtt, uniform, uv, vec2, vec4 } from 'three/tsl';

/** aoTexture, depth: texture nodes; normal: view-space normal, with sample(uv). scale: resolution of the result. */
export function smoothAO(aoTexture, depth, normal, camera, scale = 0.5) {
  const unproject = uniform(camera.projectionMatrixInverse);
  const node = Fn(() => {
    const at = uv();
    const texel = vec2(1).div(vec2(aoTexture.size(0))).toConst();
    const here = getViewPosition(at, depth.sample(at).r, unproject).toConst();
    const n = normal.sample(at).toConst();
    // How far from the plane of this point another one may be: a couple of centimetres, more in the distance.
    const reach = max(float(0.015), here.z.abs().mul(0.004)).reciprocal().toConst();
    const sum = float(0).toVar(), weights = float(0).toVar();
    Loop({ start: int(-2), end: int(3), type: 'int', condition: '<', name: 'i' }, ({ i }) => {
      Loop({ start: int(-2), end: int(3), type: 'int', condition: '<', name: 'j' }, ({ j }) => {
        const there = at.add(vec2(float(i), float(j)).mul(texel)).toConst();
        const p = getViewPosition(there, depth.sample(there).r, unproject);
        const w = max(float(1).sub(abs(dot(p.sub(here), n)).mul(reach)), 0.0001).toConst();
        sum.addAssign(aoTexture.sample(there).r.mul(w));
        weights.addAssign(w);
      });
    });
    return vec4(sum.div(weights), 0, 0, 1);
  })();
  return rtt(node, null, null, { depthBuffer: false, resolutionScale: scale });
}
