import * as THREE from 'three/webgpu';
import {
  Fn, If, uniform, vec3, float, mix, smoothstep, pow, max, exp, clamp, positionLocal, normalize, floor, hash, dot, mx_noise_float,
} from 'three/tsl';

/**
 * Martian sky dome.
 * Daytime: butterscotch sky, brighter dusty horizon, darker zenith (iron-oxide dust absorbs blue).
 * Near sunset: the sky dims to salmon-brown while a blue-white aureole forms around the sun,
 * because the fine dust forward-scatters blue light (as imaged by Pathfinder, Spirit, Curiosity).
 */
export function createMarsSky() {
  const sunDirection = uniform(new THREE.Vector3(0, 1, 0));
  const intensity = uniform(1.0);
  const night = uniform(0); // 0 day, 1 full night: stars
  const starFrame = uniform(new THREE.Matrix3()); // turns with the sky

  // The dust storm: how near, 0..1, and how deep in it, 0..1; where it comes from.
  const storm = { near: uniform(0), inside: uniform(0), wind: uniform(0), from: uniform(new THREE.Vector3(0, 0, -1)), dust: uniform(new THREE.Color(0x9a5a30)) };

  const zenithDay = uniform(new THREE.Color(0x8e5f42));
  const horizonDay = uniform(new THREE.Color(0xd9a77c));
  const zenithDusk = uniform(new THREE.Color(0x2a1a17));
  const horizonDusk = uniform(new THREE.Color(0x86563c));
  const aureoleColor = uniform(new THREE.Color(0x3a78d4));

  /** Sky radiance along dir (vec3). disc: 1 with the sun disc, 0 without. */
  const radiance = Fn(([dir, disc01]) => {
    const up = clamp(dir.y, -0.2, 1.0);
    const sunElev = sunDirection.y;

    // 0 at noon-ish, 1 at sunset.
    const dusk = smoothstep(0.45, 0.02, sunElev);

    const zenith = mix(zenithDay, zenithDusk, dusk);
    const horizon = mix(horizonDay, horizonDusk, dusk);
    const gradient = pow(max(up, 0.0), 0.45);
    const base = mix(horizon, zenith, gradient);

    const cosTheta = dir.dot(sunDirection);
    const near = max(cosTheta, 0.0);

    // Wide warm forward-scatter glow (day) and blue aureole (dusk).
    const glow = pow(near, 6.0).mul(0.9);
    // Concentrated, saturated blue: about 15-20 degrees across, not spread over the whole sky (which turns it grey
    // once mixed with the brown dusk sky). Kept below the tone mapper's shoulder so AgX does not bleach it to white.
    const aureole = pow(near, 18.0).mul(0.75).add(pow(near, 120.0).mul(1.1)).add(pow(near, 6.0).mul(0.08)).mul(dusk);
    const warmGlow = horizonDay.mul(glow).mul(float(1).sub(dusk.mul(0.92)));
    const blueGlow = aureoleColor.mul(aureole);

    // Horizon band brighter on the sun side.
    const band = exp(up.abs().mul(-12.0)).mul(near.mul(0.5).add(0.2)).mul(0.3);
    const horizonGlow = mix(horizonDay, aureoleColor, dusk.mul(pow(near, 6.0))).mul(band);

    // Sun disc: smaller and paler than from Earth (Mars is 1.52 AU away): 0.35 degrees across. Measured on the chord, because the
    // cosine of so small an angle has no digits left in single precision.
    const disc = smoothstep(0.0036, 0.0025, dir.sub(sunDirection).length()).mul(30.0).mul(disc01).mul(float(1).sub(storm.near.mul(0.8))).mul(float(1).sub(storm.inside));

    const below = smoothstep(0.0, -0.15, dir.y);
    const color = base.add(warmGlow).add(blueGlow).add(horizonGlow).add(vec3(1.0, 0.98, 0.95).mul(disc));
    const clearSky = mix(color, horizonDusk.mul(0.5), below).toVar();
    // Ahead of the storm the sky turns brown and dark, most on its side; inside there is only dust, lighter toward the sun.
    const toward = smoothstep(-0.5, 0.9, dir.dot(storm.from)), veil = storm.near.mul(toward.mul(0.45).add(0.4));
    const brown = clearSky.mul(vec3(0.72, 0.5, 0.34)).mul(float(1).sub(toward.mul(0.35)));
    const thick = storm.dust.mul(max(up, 0).mul(0.35).add(0.3).add(pow(near, 3.0).mul(0.25))).toVar();
    If(storm.inside.greaterThan(0), () => { // gusts
      const p = dir.mul(vec3(2.2, 5, 2.2)).add(vec3(storm.wind.mul(0.45), storm.wind.mul(0.1), storm.wind.mul(0.2)));
      thick.mulAssign(mx_noise_float(p).mul(0.3).add(mx_noise_float(p.mul(2.7)).mul(0.16)).add(1));
    });
    return mix(mix(clearSky, brown, veil), thick, storm.inside).mul(intensity);
  });

  /** Stars: at most one per cell of a grid on the unit sphere. The dust hides them near the horizon. */
  const stars = Fn(([dir]) => {
    const out = float(0).toVar();
    If(night.greaterThan(0), () => {
      const p = starFrame.mul(dir).mul(70).toVar(), cell = floor(p).toVar();
      const seed = dot(cell.add(100), vec3(1, 211, 44521)).toVar();
      const at = vec3(hash(seed), hash(seed.add(0.33e6)), hash(seed.add(0.71e6))).mul(0.6).add(0.2);
      const bright = pow(hash(seed.add(1.3e6)), 9);
      const d = p.sub(cell).sub(at).length();
      out.assign(smoothstep(float(0.05).add(bright.mul(0.05)), 0, d).mul(bright.mul(1.4).add(0.05)));
      out.mulAssign(smoothstep(0.03, 0.4, dir.y).mul(night));
    });
    return out;
  });

  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  mat.colorNode = radiance(normalize(positionLocal), float(1)).add(vec3(1, 0.95, 0.88).mul(stars(normalize(positionLocal))));
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), mat);
  mesh.scale.setScalar(9000);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  mesh.name = 'sky';

  /** Colour of the dusty air just above the horizon in the direction dir: what distant ground fades into. */
  const hazeColor = (dir) => radiance(normalize(vec3(dir.x, max(dir.y, 0.015), dir.z)), float(0));

  return {
    mesh,
    hazeColor,
    sunDirection,
    intensity,
    night,
    starFrame,
    storm,
    colors: { zenithDay, horizonDay, zenithDusk, horizonDusk, aureoleColor },
  };
}

/** Sun direction from elevation and azimuth in degrees (azimuth 0 = -Z, clockwise toward +X). */
export function sunVector(elevationDeg, azimuthDeg) {
  const e = THREE.MathUtils.degToRad(elevationDeg);
  const a = THREE.MathUtils.degToRad(azimuthDeg);
  return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).normalize();
}
