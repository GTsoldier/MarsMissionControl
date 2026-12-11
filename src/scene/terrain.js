import * as THREE from 'three/webgpu';
import {
  Fn, vec2, vec3, float, color, mix, smoothstep, clamp,
  positionWorld, normalWorld, positionView, normalView, faceDirection, texture,
  mx_fractal_noise_float, mx_noise_float,
} from 'three/tsl';

// Procedural bump for heights that are not textures (Mikkelsen surface-gradient bump, unnormalised sigma
// so the height keeps world units at every distance).
const proceduralBump = Fn(([h]) => {
  const dHdxy = vec2(h.dFdx(), h.dFdy());
  const sigmaX = positionView.dFdx();
  const sigmaY = positionView.dFdy();
  const n = normalView;
  const r1 = sigmaY.cross(n);
  const r2 = n.cross(sigmaX);
  const det = sigmaX.dot(r1).mul(faceDirection);
  const grad = det.sign().mul(dHdxy.x.mul(r1).add(dHdxy.y.mul(r2)));
  return det.abs().mul(n).sub(grad).normalize();
});

/**
 * Terrain mesh with a radially compressed grid: vertex density is highest under the rover (center)
 * and falls off toward the tile edges, so close-ups stay smooth without a huge vertex count.
 * ortho: optional HiRISE orthoimage (grayscale, row 0 = -Z) covering the whole tile; it drives brightness.
 */
export function createTerrain(field, { segments = 768, falloff = 2.4, center = [0, 0], ortho = null } = {}) {
  const half = field.size / 2;
  const [cx, cz] = center;
  const geo = new THREE.PlaneGeometry(2, 2, segments, segments);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  // Each side of the center stretches to its own tile edge, so the grid still covers the whole tile.
  const stretch = (t, c) => c + Math.sign(t) * Math.pow(Math.abs(t), falloff) * (t >= 0 ? half - c : half + c);
  for (let i = 0; i < pos.count; i++) {
    const x = stretch(pos.getX(i), cx);
    const z = stretch(pos.getZ(i), cz);
    pos.setXYZ(i, x, field.heightAt(x, z), z);
  }
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  // Physical material only to turn specular down: regolith is almost purely diffuse.
  const mat = new THREE.MeshPhysicalNodeMaterial({ roughness: 1, metalness: 0, specularIntensity: 0.18 });
  const p = positionWorld;

  // Palette from rover imagery: bright oxidised dust, darker basaltic sand, grey-brown bedrock.
  const dustLight = color(0xb98d6a);
  const dust = color(0x9a6748);
  const sandDark = color(0x5c4234);
  const bedrock = color(0x6d5d52);

  const broad = mx_fractal_noise_float(p.mul(0.012), 4, 2.0, 0.5).mul(0.5).add(0.5);
  const mid = mx_fractal_noise_float(p.mul(0.09), 3, 2.0, 0.55).mul(0.5).add(0.5);
  const fine = mx_noise_float(p.mul(2.7)).mul(0.5).add(0.5);
  const slope = float(1).sub(normalWorld.y);

  let col = mix(dust, dustLight, smoothstep(0.35, 0.75, broad));
  col = mix(col, sandDark, smoothstep(0.55, 0.85, mid).mul(0.55));
  col = mix(col, bedrock, smoothstep(0.08, 0.32, slope.add(mid.sub(0.5).mul(0.12))));
  if (ortho) {
    // Real albedo from HiRISE: dark = basaltic sand and ripple troughs, bright = light-toned bedrock and dust.
    // The ortho also carries the orbital sun's shading, so contrast is softened to avoid double shading.
    const o = texture(ortho, p.xz.div(field.size).add(0.5)).r;
    const ol = smoothstep(0.08, 0.92, o).mul(0.8).add(0.1);
    let real = mix(sandDark, dust, smoothstep(0.1, 0.55, ol));
    real = mix(real, dustLight, smoothstep(0.5, 0.95, ol));
    real = mix(real, bedrock, smoothstep(0.12, 0.35, slope).mul(0.5));
    // Keep a little procedural variation for close range, where the ortho (1 m/texel) is soft.
    col = mix(real, col, 0.2);
  }
  col = col.mul(fine.mul(0.16).add(0.92));
  mat.colorNode = col;

  // Micro relief: pebbles, crust and wind texture that the mesh cannot carry.
  const h = mx_fractal_noise_float(p.mul(0.7), 4, 2.1, 0.5).mul(0.05)
    .add(mx_noise_float(p.mul(vec3(5.0, 0, 1.8))).mul(0.006))
    .add(mx_fractal_noise_float(p.mul(7.0), 2, 2.0, 0.5).mul(0.003));
  // Fade micro relief with distance: beyond ~60 m it only aliases into sparkle.
  const fade = smoothstep(70.0, 8.0, positionView.z.negate());
  mat.normalNode = proceduralBump(h.mul(fade));

  

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.name = 'terrain';
  return mesh;
}

/**
 * Far ring of low hills standing in for the Jezero crater rim, so the horizon has layered depth.
 */
export function createHorizonRim({ inner = 1600, outer = 5200, segments = 256 } = {}) {
  const geo = new THREE.RingGeometry(inner, outer, segments, 12);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const a = Math.atan2(z, x);
    const t = (r - inner) / (outer - inner);
    const profile = Math.sin(Math.min(1, t * 1.4) * Math.PI) * (1 - t * 0.3);
    const n = 0.55 + 0.45 * Math.sin(a * 7.0 + Math.sin(a * 3.1) * 2.0) * Math.sin(a * 13.0 + 1.7);
    const jag = Math.abs(Math.sin(a * 41.0 + t * 9.0)) * 0.12 + Math.abs(Math.sin(a * 97.0 - t * 17.0)) * 0.06;
    pos.setY(i, profile * (80 + 150 * n) * (1 + jag) - 30);
  }
  geo.computeVertexNormals();
  const mat = new THREE.MeshPhysicalNodeMaterial({ color: 0x7d5440, roughness: 1, metalness: 0, specularIntensity: 0.1 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'horizon-rim';
  return mesh;
}
