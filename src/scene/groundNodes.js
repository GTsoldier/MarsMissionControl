// TSL side of the field: the same height function as heightfield.js, plus slopes and relief shadows.
import {
  Fn, If, uniform, float, int, ivec2, vec4, texture, textureLoad, textureLevel, smoothstep, mix, floor, max, abs, positionWorld,
} from 'three/tsl';
import { Vector3 } from 'three/webgpu';
import { DETAIL_TILE } from './detail.js';
import { BASE_BLEND, REGION_BLEND } from './heightfield.js';

export function createGroundNodes(field, tex) {
  const { base, region, far } = field.layers;

  const fetch = (t, layer, i, j) => textureLoad(t, ivec2(
    i.clamp(int(0), int(layer.n - 1)), j.clamp(int(0), int(layer.n - 1)),
  )).r;

  const bilinear = (t, layer) => (p) => {
    const f = p.sub(layer.x0).div(layer.res).toVar();
    const c = floor(f).toVar(), w = f.sub(c).toVar();
    const i = int(c.x).toVar(), j = int(c.y).toVar();
    const top = mix(fetch(t, layer, i, j), fetch(t, layer, i.add(1), j), w.x);
    const bottom = mix(fetch(t, layer, i, j.add(1)), fetch(t, layer, i.add(1), j.add(1)), w.x);
    return mix(top, bottom, w.y);
  };
  const baseLinear = bilinear(tex.height.base, base);
  const regionLinear = bilinear(tex.height.region, region);
  const farLinear = bilinear(tex.height.far, far);

  const weights = (t) => {
    const t2 = t.mul(t).toVar(), t3 = t2.mul(t).toVar();
    return vec4(
      t.mul(-0.5).add(t2).sub(t3.mul(0.5)),
      float(1).sub(t2.mul(2.5)).add(t3.mul(1.5)),
      t.mul(0.5).add(t2.mul(2)).sub(t3.mul(1.5)),
      t3.sub(t2).mul(0.5),
    ).toVar();
  };
  const baseCubic = (p) => {
    const f = p.sub(base.x0).div(base.res).toVar();
    const c = floor(f).toVar(), w = f.sub(c).toVar();
    const i = int(c.x).toVar(), j = int(c.y).toVar();
    const wx = weights(w.x), wz = weights(w.y);
    const row = (dj) => vec4(
      fetch(tex.height.base, base, i.sub(1), j.add(dj)), fetch(tex.height.base, base, i, j.add(dj)),
      fetch(tex.height.base, base, i.add(1), j.add(dj)), fetch(tex.height.base, base, i.add(2), j.add(dj)),
    ).dot(wx);
    return vec4(row(-1), row(0), row(1), row(2)).dot(wz);
  };

  const uvOf = (layer) => (p) => p.sub(layer.x0).div(layer.res).add(0.5).div(layer.n);
  const baseUV = uvOf(base), regionUV = uvOf(region), farUV = uvOf(far);
  const edgeOf = (half, p) => float(half).sub(max(abs(p.x), abs(p.y)));

  /** 1 inside the play area, 0 outside, with the blend band. */
  const baseWeight = (p) => smoothstep(0, BASE_BLEND, edgeOf(base.half, p));
  const regionWeight = (p) => smoothstep(0, REGION_BLEND, edgeOf(region.half, p));

  /**
   * Ground height at p (vec2 x, z). cubic: smooth interpolation of the 1 m data (needed only by sub-metre meshes);
   * detail: 0..1 amount of sub-metre displacement.
   */
  const height = Fn(([p, cubic, detail]) => {
    const edge = edgeOf(base.half, p).toVar();
    const h = float(0).toVar();
    If(edge.lessThan(BASE_BLEND), () => {
      const rEdge = edgeOf(region.half, p).toVar();
      If(rEdge.lessThan(REGION_BLEND), () => { h.assign(farLinear(p)); });
      If(rEdge.greaterThan(0), () => { h.assign(mix(h, regionLinear(p), smoothstep(0, REGION_BLEND, rEdge))); });
    });
    If(edge.greaterThan(0), () => {
      const b = float(0).toVar();
      If(cubic.greaterThan(0.5), () => { b.assign(baseCubic(p)); }).Else(() => { b.assign(baseLinear(p)); });
      If(detail.greaterThan(0), () => {
        const sand = textureLevel(tex.surface, baseUV(p), 0).r;
        const d = textureLevel(tex.detailHeight, p.div(DETAIL_TILE), 0);
        b.addAssign(d.r.mul(sand.mul(-0.6).add(1)).add(d.g.mul(sand)).mul(detail));
      });
      h.assign(mix(h, b, smoothstep(0, BASE_BLEND, edge)));
    });
    return h;
  });

  /** Large-scale slope (dh/dx, dh/dz), filtered per pixel. */
  const slope = (p) => {
    const outer = mix(texture(tex.slope.far, farUV(p)).rg, texture(tex.slope.region, regionUV(p)).rg, regionWeight(p));
    return mix(outer, texture(tex.slope.base, baseUV(p)).rg, baseWeight(p));
  };

  /** Fraction of direct sun not blocked by the relief (1 = lit) at the current fragment. */
  const reliefLight = (shadowBase, shadowRegion) => Fn(() => {
    const p = positionWorld.xz.toVar();
    const w = baseWeight(p).toVar();
    const rw = regionWeight(p);
    const s = mix(texture(shadowRegion, regionUV(p)).level(0), texture(shadowBase, baseUV(p)).level(0), w).toVar();
    // Height above ground matters for rover and rocks; the ground itself (with its small detail) counts as 0.
    const above = max(positionWorld.y.sub(s.b).sub(0.25), 0).mul(w);
    const lit = smoothstep(s.r, max(s.g, s.r.add(0.05)), above);
    return mix(float(1), lit, rw);
  })();

  /** The same for a moving sun: textures from sunPathTexture, hour as a uniform. */
  const reliefLightAt = (pathBase, pathRegion, hour) => Fn(() => {
    const p = positionWorld.xz.toVar();
    const w = baseWeight(p).toVar();
    const s = mix(texture(pathRegion, regionUV(p)).level(0), texture(pathBase, baseUV(p)).level(0), w).toVar();
    const above = max(positionWorld.y.sub(s.a).sub(0.25), 0).mul(w);
    const early = above.div(max(s.b, 0.5)).toVar(); // what stands higher is lit earlier and longer
    const lit = smoothstep(-0.03, 0.03, hour.sub(s.r).add(early)).mul(smoothstep(-0.03, 0.03, s.g.sub(hour).add(early)));
    return mix(float(1), lit, regionWeight(p));
  })();

  /** Normal offset of the sun's shadow map in use (lighting.js). */
  const shadowOffset = uniform(0.02);
  /** What undoes the depth bias of the shadow map, in metres away from the sun. */
  const shadowPush = uniform(new Vector3());

  return { shadowOffset, shadowPush, height, slope, reliefLight, reliefLightAt, baseUV, regionUV, farUV, baseWeight, regionWeight };
}
