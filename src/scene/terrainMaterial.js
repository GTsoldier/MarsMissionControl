// Regolith material: colour from the HiRISE orthoimage and the ground classes, all relief normals from slope textures.
import * as THREE from 'three/webgpu';
import {
  Fn, vec2, vec3, float, color, mix, smoothstep, positionWorld, positionView, normalWorld, texture, transformNormalToView, normalize, mat2, length, max,
} from 'three/tsl';
import { DETAIL_TILE, NOISE_TILE } from './detail.js';

const SOIL_SLOPE = 1.2; // as in tools/prepare-soil.py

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

  const turn = mat2(0.8, 0.6, -0.6, 0.8);
  const noise = (at) => texture(tex.noise, at).r;
  const pick = smoothstep(-0.12, 0.12, noise(p.div(61))).toVar();
  const grain = mix(noise(p.div(NOISE_TILE)), noise(turn.mul(p).div(NOISE_TILE * 1.37).add(vec2(0.37, 0.71))), pick).toVar();
  // Scanned ground (tools/prepare-soil.py): 0 fine sand, 1 gravel, 2 stony crust, 3 bedrock. Each kind is sampled twice,
  // turned and at another scale, and mixed by a slow noise; soil is gravel in places and crust in others.
  const scan = (layer, tile, turned = false, shift = 0) => {
    const at = (turned ? turn.mul(p) : p).div(tile).add(shift);
    const s = texture(tex.soil, at).depth(layer).rgb;
    const g = s.rg.sub(0.5).mul(2 * SOIL_SLOPE);
    return vec3(turned ? g.mul(turn) : g, s.b.mul(2)); // slopes, light
  };
  const soilMix = Fn(() => {
    const gravel = scan(1, 2.5).toVar();
    const soil = mix(gravel, scan(2, 3.9, true, 0.37), smoothstep(-0.1, 0.1, noise(p.div(47)).add(rocky.mul(0.12))));
    const fine = mix(scan(0, 2.5), scan(0, 3.3, true, 0.61), pick);
    const rough = scan(3, 2.3).mul(vec3(2.4, 2.4, 1)), broad = scan(3, 8.5, true, 0.2); // bedrock at two scales
    const stone = vec3(rough.xy.add(broad.xy.mul(2.2)).add(gravel.xy.mul(0.7)), rough.z.mul(broad.z).mul(gravel.z.mul(0.7).add(0.3)));
    const bare = smoothstep(0.26, 0.6, length(slope).add(rocky.mul(0.2)).add(grain.mul(0.07)));
    return mix(mix(soil, fine, smoothstep(0.25, 0.75, sand.add(grain.mul(0.1)))), stone, bare);
  });
  const soil = soilMix().toVar();
  const microSlope = soil.xy.mul(smoothstep(160.0, 20.0, dist)).toVar();

  mat.normalNode = Fn(() => {
    let g = slope
      .add(detailSlope.rg.mul(sand.mul(-0.6).add(1)).add(detailSlope.ba.mul(sand)).mul(near).mul(w))
      .add(microSlope);
    if (extraSlope) g = g.add(extraSlope);
    return transformNormalToView(normalize(vec3(g.x.negate(), 1, g.y.negate())));
  })();

  mat.colorNode = Fn(() => {
    // Real albedo from HiRISE: dark = basaltic sand, bright = light-toned bedrock and dust. It also carries the
    // orbital sun's shading, so its contrast is softened to avoid double shading.
    // The lookup is jittered by a noise so that its 1 m texels break into ragged edges instead of blurring up close.
    const ragA = noise(p.div(29)), ragB = noise(turn.mul(p).div(11));
    const rag = vec2(ragA, ragB).mul(2.6).add(vec2(ragB, ragA).mul(1.2)).mul(smoothstep(1500.0, 500.0, dist)).toVar();
    const q = p.add(rag);
    let tone = float(0.5);
    if (tex.regionOrtho) tone = texture(tex.regionOrtho, ground.regionUV(q)).r;
    if (tex.ortho) tone = mix(tone, texture(tex.ortho, q.div(field.size).add(0.5)).r, w);
    const o = mix(float(0.45), smoothstep(0.05, 0.95, tone).mul(0.9).add(0.05), ground.regionWeight(p)).toVar();
    // Metre-scale variety where the orthoimage runs out of detail.
    const patchy = ragA.mul(0.6).add(ragB.mul(0.8)).add(noise(p.div(83)).mul(0.6)).toVar();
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

    // Close range: light and dark of the scanned ground.
    const light = mix(float(1), soil.z, smoothstep(220.0, 30.0, dist)).toVar();
    c.assign(mix(c, color(0x927c6a), smoothstep(1.25, 2.0, light).mul(0.4))); // pale stones stick out of the dust
    c.mulAssign(light.mul(0.8).add(0.2));
    if (shade) c.mulAssign(shade);
    return max(c, vec3(0.01));
  })();
  // The ground casts no shadow map shadows, so it needs no offset against itself: rocks and wheels keep contact with
  // their shadows even when the sun is low.
  mat.receivedShadowPositionNode = positionWorld.sub(normalWorld.mul(ground.shadowOffset)).add(ground.shadowPush);
  if (ground.roverShadow) mat.receivedShadowNode = ground.roverShadow.around();
  if (paint) mat.outputNode = paint;
  return mat;
}
