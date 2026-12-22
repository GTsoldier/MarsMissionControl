// Sun, sky fill, haze and environment reflections, at any time of day.
import * as THREE from 'three/webgpu';
import { uniform, positionWorld, cameraPosition, normalize, exp, fog, float } from 'three/tsl';
import { SKY_AXIS, skyTurn } from '../sim/sol.js';
import { computeSunShadows } from './sunShadow.js';
import { shadowTexture, sunPathTexture } from './groundTextures.js';
import { softShadow } from './softShadow.js';

const lerp = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp;
const HIGH_SUN = new THREE.Color(0xffe4c8), LOW_SUN = new THREE.Color(0xf4f1ff), Y = new THREE.Vector3(0, 1, 0);
const AXIS = new THREE.Vector3(SKY_AXIS.x, SKY_AXIS.y, SKY_AXIS.z), spin = new THREE.Matrix4();

/**
 * sunDir: unit vector toward the sun; elevation in degrees; haze: 1 = normal dust load. sunPath: lit hours of the relief
 * (computeSunPath) for a sun that moves; without it the sun stays where it is.
 * Call followShadows(focus, radius) before each render to keep the sun shadow map around the action, and setSun() to
 * move the sun.
 */
export function createLighting(renderer, scene, { sky, field, ground, sunDir, elevation, haze = 1, sunPath = null }) {
  sunDir = sunDir.clone();
  scene.add(sky.mesh);

  // Dust haze: a near term that separates foreground, plain and rim, and a slow one that leaves the crater rim
  // as a pale silhouette tens of km away. Its colour is the sky's own at the horizon in that direction.
  const amount = uniform(haze);
  const ray = positionWorld.sub(cameraPosition);
  const dist = ray.length().mul(amount);
  const clear = exp(dist.div(-1500)).mul(0.42).add(exp(dist.div(-15000)).mul(0.58));
  scene.fogNode = fog(sky.hazeColor(normalize(ray)), float(1).sub(clear));

  const sun = new THREE.DirectionalLight(0xffffff, 1), warm = new THREE.Color();
  const radiance = uniform(new THREE.Vector3());
  const hour = uniform(12);

  // The light itself is dimmed where the relief hides the sun, so ground, rocks and rover all agree.
  let relief;
  if (sunPath) {
    const [region, base] = sunPath;
    relief = ground.reliefLightAt(sunPathTexture(field.layers.base, base), sunPathTexture(field.layers.region, region), hour);
  } else {
    const [region, base] = computeSunShadows([field.layers.region, field.layers.base], sunDir);
    relief = ground.reliefLight(shadowTexture(field.layers.base, base), shadowTexture(field.layers.region, region));
  }
  sun.colorNode = radiance.mul(relief);

  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.02;
  sun.shadow.filterNode = softShadow;
  sun.shadow.autoUpdate = false; // redrawn by followShadows, only when something has changed
  scene.add(sun, sun.target);

  const hemi = new THREE.HemisphereLight(0xdcb698, 0x5e4030, 1);
  scene.add(hemi);

  // Image-based lighting from the sky for believable reflections on metal and paint.
  const skyScene = new THREE.Scene();
  skyScene.add(sky.mesh.clone());
  // Lit regolith below the horizon: without it, metal reflects a near-black lower hemisphere.
  const glow = uniform(new THREE.Color());
  const floorMaterial = new THREE.MeshBasicNodeMaterial({ fog: false });
  floorMaterial.colorNode = glow;
  const floor = new THREE.Mesh(new THREE.CircleGeometry(8000, 64).rotateX(-Math.PI / 2), floorMaterial);
  floor.position.y = -2;
  skyScene.add(floor);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let reflections = null, reflected = null; // render target, and the sun it was made for

  // Light-space axes, to move the shadow map in whole texels (no crawling edges while the camera moves).
  const right = new THREE.Vector3(), up = new THREE.Vector3();
  const centre = new THREE.Vector3(), next = new THREE.Vector3();
  let size = 0;

  /** fresh: something that casts a shadow has moved. */
  function followShadows(focus, radius, fresh = true) {
    const r = 40 * 2 ** clamp(Math.ceil(Math.log2(radius / 40)), 0, 3); // 40, 80, 160 or 320 m
    if (r !== size) {
      size = r;
      const c = sun.shadow.camera;
      c.left = -r; c.right = r; c.top = r; c.bottom = -r; c.near = 1; c.far = 400 + r * 4;
      c.updateProjectionMatrix();
      sun.shadow.normalBias = ground.shadowOffset.value = 0.02 * (r / 40);
    }
    const texel = (2 * r) / sun.shadow.mapSize.x;
    const a = Math.round(focus.dot(right) / texel) * texel, b = Math.round(focus.dot(up) / texel) * texel;
    next.copy(right).multiplyScalar(a).addScaledVector(up, b).addScaledVector(sunDir, focus.dot(sunDir));
    if (!fresh && next.equals(centre)) return;
    centre.copy(next);
    sun.shadow.needsUpdate = true;
    const { near, far } = sun.shadow.camera;
    ground.shadowPush.value.copy(sunDir).multiplyScalar(sun.shadow.bias * (far - near));
    sun.target.position.copy(centre);
    sun.position.copy(centre).addScaledVector(sunDir, 200 + r * 2);
  }

  /** Moves the sun. Below the horizon everything dims to a dark, readable night. */
  function setSun(direction, elevation, time = 12) {
    const day = THREE.MathUtils.smoothstep(elevation, -16, 1), direct = THREE.MathUtils.smoothstep(elevation, -2, 1), high = clamp(elevation / 40, 0, 1);
    sky.sunDirection.value.copy(direction);
    sky.intensity.value = lerp(0.12, 1, day);
    sky.night.value = 1 - THREE.MathUtils.smoothstep(elevation, -14, -4);
    sky.starFrame.value.setFromMatrix4(spin.makeRotationAxis(AXIS, skyTurn(time)));
    hour.value = time;
    warm.lerpColors(LOW_SUN, HIGH_SUN, clamp(elevation / 25, 0, 1));
    radiance.value.set(warm.r, warm.g, warm.b).multiplyScalar(lerp(2.2, 4.2, high) * direct);
    hemi.intensity = lerp(0.85, 1, clamp((elevation - 8) / 6, 0, 1)) * lerp(0.14, 1, day);
    glow.value.set(0x9a6748).multiplyScalar((0.12 + 0.55 * Math.max(direction.y, 0)) * lerp(0.08, 1, day));
    // Shadows keep a sun just above the horizon: by then it gives no light.
    sunDir.set(direction.x, Math.max(direction.y, 0.03), direction.z).normalize();
    right.crossVectors(Y, sunDir).normalize();
    up.crossVectors(sunDir, right);
    if (!reflected || reflected.angleTo(direction) > 0.03) {
      reflections = pmrem.fromScene(skyScene, 0, 1, 20000, { renderTarget: reflections });
      scene.environment = reflections.texture;
      reflected = direction.clone();
    }
  }
  scene.environmentIntensity = 0.35;
  setSun(sunDir, elevation);

  return { sky: sky.mesh, sun, hemi, haze: amount, followShadows, setSun, direction: sunDir };
}
