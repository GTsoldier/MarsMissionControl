// Regolith material: colour from the HiRISE orthoimage and the ground classes, all relief normals from slope textures.
import * as THREE from 'three/webgpu';
import {
  Fn, vec2, vec3, float, color, mix, smoothstep, positionWorld, positionView, texture, transformNormalToView, normalize, mat2, length, max,
} from 'three/tsl';
import { DETAIL_TILE, MICRO_TILE } from './detail.js';

/**
 * extraSlope (vec2 dh/dx, dh/dz) and shade (albedo factor): relief laid over the ground, used by the wheel tracks.
 * paint: final colour, to draw over the lit ground (hazardOverlay.js).
 */
export function createTerrainMaterial(field, ground, tex, { extraSlope = null, shade = null, paint = null } = {}) {
  // Physical material only to turn specular down: regolith is almost purely diffuse.
  const mat = new THREE.MeshPhysicalNodeMaterial({ roughness: 1, metalness: 0, specularIntensity: 0.18 });

  // Palette from rover imagery: bright oxidised dust, darker basaltic sand, grey-brown bedrock.
  const dustLight = color(0xb98d6a);
  const dust = color(0x9a6748);
  const sandDark = color(0x5c4234);
  const bedrock = color(0x6d5d52);

  const p = positionWorld.xz;
  const dist = positionView.length();
  const w = ground.baseWeight(p).toVar();

  const cls = texture(tex.surface, ground.baseUV(p));
  const sand = cls.r.mul(w).toVar();
  const rocky = cls.g.mul(w).toVar();
  const relief = cls.b.mul(2).sub(1).mul(w).toVar(); // > 0 on rims and knobs, < 0 in hollows

  const slope = ground.slope(p).toVar();
  const detailUV = p.div(DETAIL_TILE);
  const detailSlope = texture(tex.detailSlope, detailUV).toVar();
  const near = smoothstep(260.0, 60.0, dist).toVar();

  // Micro tile sampled twice, turned and shifted, and mixed by a slow noise so the repeat does not show.
  const turn = mat2(0.8, 0.6, -0.6, 0.8);
  const microA = texture(tex.micro, p.div(MICRO_TILE)).toVar();
  const microB = texture(tex.micro, turn.mul(p).div(MICRO_TILE * 1.37).add(vec2(0.37, 0.71))).toVar();
  const pick = smoothstep(-0.12, 0.12, texture(tex.micro, p.div(61)).a).toVar();
  const microSlope = mix(microA.rg, microB.rg.mul(turn), pick).mul(smoothstep(45.0, 6.0, dist)).toVar();
  const pebble = mix(microA.b, microB.b, pick).toVar();
  const grain = mix(microA.a, microB.a, pick).toVar();
  const pebbly = mix(float(1), float(0.25), sand).toVar();

  mat.normalNode = Fn(() => {
    let g = slope
      .add(detailSlope.rg.mul(sand.mul(-0.6).add(1)).add(detailSlope.ba.mul(sand)).mul(near).mul(w))
      .add(microSlope.mul(pebbly));
    if (extraSlope) g = g.add(extraSlope);
    return transformNormalToView(normalize(vec3(g.x.negate(), 1, g.y.negate())));
  })();

  mat.colorNode = Fn(() => {
    // Real albedo from HiRISE: dark = basaltic sand, bright = light-toned bedrock and dust. It also carries the
    // orbital sun's shading, so its contrast is softened to avoid double shading.
    // The lookup is jittered by a noise so that its 1 m texels break into ragged edges instead of blurring up close.
    const ragA = texture(tex.micro, p.div(29)).a, ragB = texture(tex.micro, turn.mul(p).div(11)).a;
    const rag = vec2(ragA, ragB).mul(2.6).add(vec2(ragB, ragA).mul(1.2)).mul(smoothstep(1500.0, 500.0, dist)).toVar();
    const q = p.add(rag);
    let tone = float(0.5);
    if (tex.regionOrtho) tone = texture(tex.regionOrtho, ground.regionUV(q)).r;
    if (tex.ortho) tone = mix(tone, texture(tex.ortho, q.div(field.size).add(0.5)).r, w);
    const o = mix(float(0.45), smoothstep(0.05, 0.95, tone).mul(0.9).add(0.05), ground.regionWeight(p)).toVar();
    // Metre-scale variety where the orthoimage runs out of detail.
    const patchy = ragA.mul(0.6).add(ragB.mul(0.8)).add(texture(tex.micro, p.div(83)).a.mul(0.6)).toVar();
    o.addAssign(patchy.mul(0.16).mul(smoothstep(2500.0, 700.0, dist)));

    const c = mix(sandDark, dust, smoothstep(0.08, 0.5, o)).toVar();
    c.assign(mix(c, dustLight, smoothstep(0.45, 0.95, o)));
    // Dust is thin on slopes and rims: bedrock shows through.
    const steep = length(slope);
    c.assign(mix(c, bedrock, smoothstep(0.16, 0.5, steep.add(patchy.mul(0.08))).mul(0.65).max(rocky.mul(0.35))));
    // Sand: dark basaltic grains, dust caught between the ripples.
    c.assign(mix(c, sandDark.mul(1.05), sand.mul(0.5)));
    c.mulAssign(relief.mul(0.14).add(1)); // hollows keep dark sand, rims are swept clean

    c.mulAssign(patchy.mul(0.16).add(1)); // uneven dust cover, keeps bedrock and sand from looking airbrushed

    // Close range: pebbles (grey basalt, some dusted) and grain.
    const close = smoothstep(60.0, 10.0, dist);
    const stone = mix(color(0x5b4a40), color(0x927c6a), smoothstep(0.3, 1.0, pebble));
    c.assign(mix(c, stone, smoothstep(0.05, 0.2, pebble).mul(close).mul(pebbly).mul(0.3)));
    c.mulAssign(grain.mul(0.16).mul(close).add(1));
    if (shade) c.mulAssign(shade);
    return max(c, vec3(0.01));
  })();
  if (paint) mat.outputNode = paint;
  return mat;
}
