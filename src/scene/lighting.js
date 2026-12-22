// Sun, sky fill, haze and environment reflections for one time of day.
import * as THREE from 'three/webgpu';
import { uniform, positionWorld, cameraPosition, normalize, exp, fog, float } from 'three/tsl';
import { computeSunShadows } from './sunShadow.js';
import { shadowTexture } from './groundTextures.js';

const lerp = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp;

/**
 * sunDir: unit vector toward the sun; elevation in degrees; haze: 1 = normal dust load.
 * Call followShadows(focus, radius) before each render to keep the sun shadow map around the action.
 */
export function createLighting(renderer, scene, { sky, field, ground, sunDir, elevation, haze = 1 }) {
  sky.sunDirection.value.copy(sunDir);
  scene.add(sky.mesh);

  // Dust haze: a near term that separates foreground, plain and rim, and a slow one that leaves the crater rim
  // as a pale silhouette tens of km away. Its colour is the sky's own at the horizon in that direction.
  const amount = uniform(haze);
  const ray = positionWorld.sub(cameraPosition);
  const dist = ray.length().mul(amount);
  const clear = exp(dist.div(-1500)).mul(0.42).add(exp(dist.div(-15000)).mul(0.58));
  scene.fogNode = fog(sky.hazeColor(normalize(ray)), float(1).sub(clear));

  const sun = new THREE.DirectionalLight(0xffffff, 1);
  const color = new THREE.Color().lerpColors(new THREE.Color(0xffe4c8), new THREE.Color(0xf4f1ff), clamp(1 - elevation / 25, 0, 1));
  const strength = lerp(2.2, 4.2, clamp(elevation / 40, 0, 1));
  const radiance = uniform(new THREE.Vector3(color.r, color.g, color.b).multiplyScalar(strength));

  // The light itself is dimmed where the relief hides the sun, so ground, rocks and rover all agree.
  const [region, base] = computeSunShadows([field.layers.region, field.layers.base], sunDir);
  const relief = ground.reliefLight(shadowTexture(field.layers.base, base), shadowTexture(field.layers.region, region));
  sun.colorNode = radiance.mul(relief);

  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);

  const hemi = new THREE.HemisphereLight(0xdcb698, 0x5e4030, elevation < 10 ? 0.85 : 1.0);
  scene.add(hemi);

  // Image-based lighting from the sky for believable reflections on metal and paint.
  const skyScene = new THREE.Scene();
  skyScene.add(sky.mesh.clone());
  // Lit regolith below the horizon: without it, metal reflects a near-black lower hemisphere.
  const glow = new THREE.Color(0x9a6748).multiplyScalar(0.12 + 0.55 * Math.max(sunDir.y, 0));
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(8000, 64).rotateX(-Math.PI / 2),
    new THREE.MeshBasicNodeMaterial({ color: glow, fog: false }),
  );
  floor.position.y = -2;
  skyScene.add(floor);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(skyScene, 0, 1, 20000).texture;
  scene.environmentIntensity = 0.35;

  // Light-space axes, to move the shadow map in whole texels (no crawling edges while the camera moves).
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), sunDir).normalize();
  const up = new THREE.Vector3().crossVectors(sunDir, right);
  const centre = new THREE.Vector3();
  let size = 0;

  function followShadows(focus, radius) {
    const r = 40 * 2 ** clamp(Math.ceil(Math.log2(radius / 40)), 0, 3); // 40, 80, 160 or 320 m
    if (r !== size) {
      size = r;
      const c = sun.shadow.camera;
      c.left = -r; c.right = r; c.top = r; c.bottom = -r; c.near = 1; c.far = 400 + r * 4;
      c.updateProjectionMatrix();
      sun.shadow.normalBias = 0.02 * (r / 40);
    }
    const texel = (2 * r) / sun.shadow.mapSize.x;
    const a = Math.round(focus.dot(right) / texel) * texel, b = Math.round(focus.dot(up) / texel) * texel;
    centre.copy(right).multiplyScalar(a).addScaledVector(up, b).addScaledVector(sunDir, focus.dot(sunDir));
    sun.target.position.copy(centre);
    sun.position.copy(centre).addScaledVector(sunDir, 200 + r * 2);
  }

  return { sun, hemi, haze: amount, followShadows };
}
