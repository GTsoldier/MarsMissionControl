// What the rover is made of, on the shape and the textures of the NASA model: grain of the paint, scoured metal, dust.
// The dust is matte and warm. It lies on what faces up, thinly and unevenly, gathers in the hollows, and the wheels throw some
// at the lower parts; the sides stay nearly clean. Metal gets the reflections it would have, but only of what it can see.
import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraViewMatrix, clamp, color, float, materialMetalness, materialRoughness, max, mix, normalGeometry, normalMap, normalView, normalWorld,
  normalize, pmremTexture, positionGeometry, positionViewDirection, positionWorld, cameraWorldMatrix, pow, dot, faceDirection, smoothstep, texture, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { createGrain } from './grain.js';
import { shelterAt } from './shelter.js';

// World -> rover, so the pattern stays on the rover while it drives. Refreshed by updateRover().
export const toRover = uniform(new THREE.Matrix4());
const fromRover = uniform(new THREE.Matrix4());
export function placeSurface(matrix) { fromRover.value.copy(matrix); toRover.value.copy(matrix).invert(); }

const TILE = 0.42, BROAD = 1.7; // metres covered by the tile of grain, at its two sizes
const REFLECT = 2.6; // the scene lights everything with a part of the sky's reflections: metal gets them whole
const DUST = 0xb27350, DUST_DARK = 0x8a5436;

/**
 * The normal, in view space. The model's sheets have two sides, so at the rim of a rounded part a last sliver of the back is seen,
 * with its normal turned over: a row of black dots along the outline. There the normal is left as it was, only bent into view.
 */
function outlineNormal() {
  const seen = normalView.dot(positionViewDirection), sliver = faceDirection.lessThan(0).and(seen.lessThan(0.35));
  const n = sliver.select(normalView.negate(), normalView);
  return normalize(n.add(positionViewDirection.mul(max(float(0.04).sub(dot(n, positionViewDirection)), 0)))).toVar();
}

/** shelter: block of loadShelter(), or null. reflections: texture of the sky. shadow: receivedShadowNode, or null. */
export function createSurfaces({ shelter, reflections, shadow }) {
  const grain = createGrain();

  /** Reads the tile on the three planes of the model's axes. */
  function sample(p, w, size) {
    const read = (q) => texture(grain, q.div(size));
    return [read(p.zy), read(p.xz), read(p.xy)].reduce((sum, t, i) => { const v = t.mul([w.x, w.y, w.z][i]); return sum ? sum.add(v) : v; }, null).toVar();
  }

  /**
   * src: a material of the model. wheel: turns, so its dust is pressed into the tread and turns with it (attribute 'worn': 1 on the
   * ribs, polished by the ground). baked: colour, roughness and metalness come from the vertices (mergeParts.js).
   */
  return function surface(src, { wheel = false, tint = null, baked = false } = {}) {
    const mat = new THREE.MeshStandardNodeMaterial({
      roughness: src.roughness ?? 0.6, metalness: src.metalness ?? 0, map: src.map ?? null, normalMap: src.normalMap ?? null, roughnessMap: src.roughnessMap ?? null,
      metalnessMap: src.metalnessMap ?? null, transparent: src.transparent, opacity: src.opacity, side: src.side,
    });
    for (const m of [mat.map, mat.normalMap, mat.roughnessMap]) if (m) m.anisotropy = 8;
    if (src.normalScale) mat.normalScale.copy(src.normalScale);
    if (src.color) mat.color.copy(src.color);
    if (tint) mat.color.set(tint);
    mat.name = src.name;
    const outline = outlineNormal(), outward = cameraWorldMatrix.mul(vec4(outline, 0)).xyz;
    if (shadow) mat.receivedShadowNode = () => shadow(outward);

    const own = toRover.mul(vec4(positionWorld, 1)).xyz.toVar(), face = normalize(toRover.mul(vec4(normalWorld, 0)).xyz).toVar();
    const p = wheel ? positionGeometry : own, n = wheel ? normalGeometry : face;
    const w3 = pow(abs(n), vec3(4)), w = w3.div(w3.x.add(w3.y).add(w3.z)).toVar();
    const fine = sample(p, w, TILE), broad = sample(p.add(3.7), w, BROAD);
    const { facing, toward } = shelterAt(shelter, own, face);

    // ---- dust: how much of the surface it covers
    const clumps = fine.b.mul(0.55).add(broad.b.mul(0.45)); // around 0.5
    const hollow = smoothstep(0.55, 0.1, facing);
    const bare = baked ? attribute('tint', 'vec3') : src.map ? texture(src.map, uv()).rgb.mul(mat.color) : color(mat.color);
    const metal = (baked ? attribute('finish', 'vec2').y : materialMetalness).toVar();
    const worn = wheel ? attribute('worn', 'float') : float(0);
    let cover;
    if (wheel) cover = mix(clumps.sub(0.5).mul(0.55).add(0.36), clumps.mul(0.12), worn);
    else {
      const up = smoothstep(0.3, 0.97, normalWorld.y);
      // On paint: a thin coat with bare patches, and single grains. On dark metal the same patches would look like rust: an even veil.
      const coat = smoothstep(0.02, 0.74, clumps.add(hollow.mul(0.25))).mul(0.52).add(smoothstep(0.6, 0.82, fine.b).mul(0.16));
      const lying = up.mul(mix(coat, clumps.sub(0.5).mul(0.35).add(0.34), metal));
      const caught = hollow.mul(smoothstep(0.1, 0.9, clumps)).mul(0.24);
      const thrown = smoothstep(1.05, 0.35, own.y).mul(smoothstep(0.3, 0.9, clumps)).mul(0.3);
      cover = lying.add(caught.add(thrown).mul(metal.mul(-0.6).add(1))).add(clumps.mul(0.07));
    }
    const dust = clamp(cover, 0, 0.85).toVar();

    // ---- colour. Paint is never one flat tone, and scoured metal is lighter along the scratches.
    const scratch = fine.a.mul(metal).mul(float(1).sub(dust)).toVar();
    const tone = broad.b.sub(0.5).mul(0.14).add(fine.b.sub(0.5).mul(0.08)).add(1);
    const surfaceColour = bare.mul(tone).mul(worn.mul(0.35).add(1)).add(scratch.mul(0.1));
    mat.colorNode = mix(surfaceColour, mix(color(DUST_DARK), color(DUST), smoothstep(0.2, 0.8, fine.b)), dust);
    if (src.transparent) return mat;

    // ---- finish. Bead-blasted, scoured metal is never a mirror.
    const rough = baked ? attribute('finish', 'vec2').x : materialRoughness;
    mat.metalnessNode = metal.mul(float(1).sub(dust.mul(1.05))).clamp(0, 1);
    mat.roughnessNode = mix(max(rough, metal.mul(0.38)).add(broad.b.sub(0.5).mul(0.3)).add(fine.b.sub(0.5).mul(0.16)).sub(scratch.mul(0.12)).sub(worn.mul(0.08)).clamp(0.16, 1), float(0.96), dust);

    // ---- relief: grain of paint and dust, and the slight unevenness of any thin sheet, which breaks up its reflections
    if (!wheel) {
      const slope = (t) => { const s = t.rg.sub(0.5); return vec3(0, s.y, s.x).mul(w.x).add(vec3(s.x, 0, s.y).mul(w.y)).add(vec3(s.x, s.y, 0).mul(w.z)); };
      const bend = slope(fine).mul(dust.mul(0.3).add(0.13)).add(slope(broad).mul(0.1));
      const flat = src.normalMap ? normalMap(texture(src.normalMap, uv()), vec2(mat.normalScale.x, mat.normalScale.y)) : outline;
      mat.normalNode = normalize(flat.sub(cameraViewMatrix.mul(vec4(fromRover.mul(vec4(bend, 0)).xyz, 0)).xyz));
    } else mat.normalNode = outline;

    // ---- light that is not the sun's
    if (shelter) {
      mat.aoNode = mix(0.2, 1, facing);
      const away = positionViewDirection.negate().reflect(normalView), look = toRover.mul(vec4(cameraWorldMatrix.mul(vec4(away, 0)).xyz, 0)).xyz;
      if (reflections) mat.envNode = pmremTexture(reflections).mul(mix(1, REFLECT, metal)).mul(mix(0.2, 1, toward(normalize(look))));
    }
    return mat;
  };
}
