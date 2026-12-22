// The rover's own cameras. Pictures are second renderings of the scene from where the camera sits, developed like the
// real raw images (docs/GAME-DESIGN.md, "Le foto del rover"): Navcam and Hazcam in black and white, Hazcam with its
// fisheye, Mastcam-Z as a colour mosaic with visible seams. Each tile also gives a depth picture, which feeds the hazard
// map (sim/scan.js).
import * as THREE from 'three/webgpu';
import {
  Fn, uniform, uv, vec2, vec3, vec4, float, texture, renderOutput, perspectiveDepthToViewZ, sin, cos, tan, atan, dot, mix, smoothstep, length, max, min,
  abs, step, mx_noise_float, hash, floor, select,
} from 'three/tsl';
import { Scan } from '../sim/scan.js';
import { PHOTOS } from '../sim/systems.js';
import { clockText } from '../sim/sol.js';

const RAD = Math.PI / 180;
/**
 * columns x rows of tiles, `step` degrees apart; rows: elevation of each row. fov: vertical, of the rendering (wider than
 * the tile kept from it); render: its size; density: pixels per degree of the picture. jitter: degrees each tile
 * of a mosaic points higher or lower than it should; tiles overlap by as much.
 */
const CAMERAS = {
  navcam: { columns: 5, rows: [-18], step: [72, 50], fov: 66, render: [1280, 960], density: 13, mono: true, jitter: 0, label: 'NAVCAM' },
  panorama: { columns: 15, rows: [2, -18], step: [24, 20], fov: 29, render: [1088, 832], density: 20, mono: false, jitter: 0.9, label: 'MASTCAM-Z' },
};
const HAZCAM = { fov: 104, render: [1600, 1120], size: [960, 672], half: [56, 39], reach: 12 };
const FAR = 90000;
const NEAR = 0.45; // metres: leaves the camera head out of its own pictures
const STAMP = 34; // pixels under the picture for camera, sol and time
const BODY_RADIUS = 2.1; // metres around the rover not used as ground

/**
 * hide: what is left out: the plan drawn on the ground, and the dust, whose material draws only in the main pipeline. beforeShot(): hides the hazard map, returns how to put it
 * back. exposure(): tone mapping exposure for the time of day. pose(): brings the model to where the physics has the rover:
 * the cameras sit on the model.
 */
export function createRoverCameras({ renderer, scene, rover, sim, field, rocks, terrain, lighting, hide, exposure, beforeShot, pose }) {
  const flip = !renderer.backend.isWebGPUBackend; // WebGL reads pictures bottom row first
  const head = new THREE.Vector3(0.42, 2.1, 0.75); // in the rover's frame; measured on the model below
  const top = rover.getObjectByName('top');
  if (top) {
    rover.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(top);
    rover.worldToLocal(box.getCenter(head));
  }

  const camera = new THREE.PerspectiveCamera(60, 4 / 3, NEAR, FAR);
  const targets = new Map(); // by size
  function targetOf([w, h]) {
    const key = `${w}x${h}`;
    if (!targets.has(key)) {
      const rt = new THREE.RenderTarget(w, h, { type: THREE.HalfFloatType });
      rt.depthTexture = new THREE.DepthTexture(w, h);
      rt.depthTexture.type = THREE.FloatType;
      const depth = new THREE.RenderTarget(w / 2, h / 2, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      targets.set(key, { rt, depth, develop: developer(rt.texture), measure: depthReader(rt.depthTexture) });
    }
    return targets.get(key);
  }
  const outputs = new Map();
  function outputOf(w, h) {
    const key = `${w}x${h}`;
    if (!outputs.has(key)) outputs.set(key, new THREE.RenderTarget(w, h, { type: THREE.UnsignedByteType, depthBuffer: false }));
    return outputs.get(key);
  }

  function depthReader(depthTexture) {
    const m = new THREE.NodeMaterial(), near = uniform(NEAR);
    const d = texture(depthTexture, uv()).r;
    m.fragmentNode = vec4(select(d.greaterThanEqual(1), float(0), perspectiveDepthToViewZ(d, near, float(FAR))), 0, 0, 1);
    return { quad: new THREE.QuadMesh(m), near };
  }

  /** Picture out of a rendering: projection, tone, and the marks of the camera. */
  function developer(source) {
    const u = {
      span: uniform(new THREE.Vector2()), pitch: uniform(0), half: uniform(new THREE.Vector2()), size: uniform(new THREE.Vector2()),
      fisheye: uniform(0), mono: uniform(0), gain: uniform(1), tint: uniform(new THREE.Vector3(1, 1, 1)), seed: uniform(0),
    };
    const m = new THREE.NodeMaterial();
    m.fragmentNode = Fn(() => {
      const q = uv().toVar(), c = vec2(q.x.sub(0.5), float(0.5).sub(q.y)).toVar(); // c: right and up, -0.5..0.5
      // Even degrees across the picture (tiles then join), seen from a camera pitched by `pitch`.
      const az = c.x.mul(u.span.x), el = c.y.mul(u.span.y).add(u.pitch);
      const depth = cos(az).mul(cos(el)).mul(cos(u.pitch)).add(sin(el).mul(sin(u.pitch)));
      const flat = vec2(sin(az).mul(cos(el)), sin(el).mul(cos(u.pitch)).sub(cos(az).mul(cos(el)).mul(sin(u.pitch)))).div(depth);
      // Fisheye: the distance from the middle is the angle.
      const angle = c.mul(u.span), theta = max(length(angle), 1e-4);
      const bent = angle.div(theta).mul(tan(min(theta, 1.5)));
      const at = mix(flat, bent, u.fisheye).div(u.half).toVar();
      const from = vec2(at.x.mul(0.5).add(0.5), float(0.5).sub(at.y.mul(0.5)));
      // Four samples: the rendering is larger than the picture.
      const px = vec2(0.25).div(u.size);
      const light = texture(source, from.add(px)).rgb.add(texture(source, from.sub(px)).rgb)
        .add(texture(source, from.add(px.mul(vec2(1, -1)))).rgb).add(texture(source, from.add(px.mul(vec2(-1, 1)))).rgb).mul(0.25);
      const display = renderOutput(vec4(light.mul(u.gain).mul(u.tint), 1), THREE.AgXToneMapping, THREE.SRGBColorSpace).rgb.toVar();
      const luma = dot(display, vec3(0.35, 0.5, 0.15));
      const grey = vec3(luma.sub(0.5).mul(1.35).add(0.53));
      const colour = mix(vec3(luma), display, 1.12).sub(0.5).mul(1.14).add(0.51);
      const out = mix(colour, grey, u.mono).toVar();
      const speck = hash(floor(q.mul(u.size)).dot(vec2(1, 1871)).add(u.seed)).sub(0.5);
      out.addAssign(speck.mul(mix(0.018, 0.06, u.mono)));
      out.mulAssign(mix(1, smoothstep(0.95, 0.3, length(c)), mix(0.12, 0.45, u.mono)));
      // Outside the rendering a fisheye lens is black.
      const inside = smoothstep(1, 0.985, max(abs(at.x), abs(at.y)));
      return vec4(out.clamp(0, 1).mul(mix(float(1), inside, u.fisheye)), 1);
    })();
    return { quad: new THREE.QuadMesh(m), u };
  }

  const right = new THREE.Vector3(), up = new THREE.Vector3(), forward = new THREE.Vector3(), look = new THREE.Vector3();
  const focus = new THREE.Vector3(), eye = new THREE.Vector3();

  /** Renders one tile now. Returns promises of its pixels and of its depth. */
  function expose(tile) {
    const { render, fov, size, span, pitch, fisheye, mono, gain, tint, seed } = tile;
    const { rt, depth, develop, measure } = targetOf(render), out = outputOf(...size);
    camera.fov = fov; camera.aspect = render[0] / render[1];
    camera.near = tile.near;
    camera.position.copy(tile.eye);
    camera.up.copy(tile.up ?? THREE.Object3D.DEFAULT_UP);
    camera.lookAt(look.copy(tile.eye).add(tile.direction));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);

    const hidden = hide.filter((o) => o.visible);
    for (const o of hidden) o.visible = false;
    const restore = beforeShot?.();
    const { position: p } = sim.state;
    lighting.sky.position.copy(camera.position);
    lighting.followShadows(focus.set(p.x, p.y, p.z), 80);
    terrain.userData.update(camera);
    rocks.userData.update(camera, render[1]);

    const before = renderer.getRenderTarget(), exposure = renderer.toneMappingExposure, mrt = renderer.getMRT();
    renderer.setMRT(null);
    renderer.toneMappingExposure = tile.exposure;
    renderer._nodes.nodeFrame.update(); // several tiles may be taken within one frame of the page
    renderer.setRenderTarget(rt);
    renderer.render(scene, camera);
    const { u, quad } = develop, tanY = Math.tan((fov * RAD) / 2), tanX = tanY * camera.aspect;
    u.half.value.set(tanX, tanY); u.span.value.set(span[0] * RAD, span[1] * RAD); u.pitch.value = pitch * RAD;
    u.size.value.set(...size); u.fisheye.value = fisheye ? 1 : 0; u.mono.value = mono ? 1 : 0;
    u.gain.value = gain; u.tint.value.set(...tint); u.seed.value = seed;
    renderer.setRenderTarget(out);
    quad.render(renderer);
    renderer.setRenderTarget(depth);
    measure.near.value = tile.near;
    measure.quad.render(renderer);
    renderer.setRenderTarget(before);
    renderer.toneMappingExposure = exposure;
    renderer.setMRT(mrt);
    for (const o of hidden) o.visible = true;
    restore?.();

    camera.matrixWorld.extractBasis(right, up, forward);
    const view = { eye: camera.position.clone(), right: right.clone(), up: up.clone(), forward: forward.clone().negate(), tanX, tanY };
    return {
      pixels: renderer.readRenderTargetPixelsAsync(out, 0, 0, ...size),
      depth: renderer.readRenderTargetPixelsAsync(depth, 0, 0, render[0] / 2, render[1] / 2), view,
    };
  }

  const upright = (data, width, height, n) => {
    if (!flip) return data;
    const rows = new data.constructor(data.length), w = width * n;
    for (let j = 0; j < height; j++) rows.set(data.subarray(j * w, (j + 1) * w), (height - 1 - j) * w);
    return rows;
  };

  const queue = [];
  const random = (n) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };
  let serial = 0;

  /** Starts a picture made of tiles; they are taken a few per frame by tick(). */
  function begin(kind, width, height, tiles, reach, info) {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height + STAMP;
    const context = canvas.getContext('2d');
    context.fillStyle = '#000';
    context.fillRect(0, 0, width, height + STAMP);
    context.font = "400 17px 'IBM Plex Mono', monospace";
    context.fillStyle = '#d8d2c8';
    context.textAlign = 'center';
    context.fillText(`SOL ${String(info.sol).padStart(4, '0')}   ${clockText(info.hour)} LMST   ${info.label}   ·   Mars Mission Control, simulazione`, width / 2, height + 23);
    const { position: p } = sim.state, scan = new Scan(p.x, p.z, reach), here = { x: p.x, z: p.z, radius: BODY_RADIUS };
    const shot = { id: ++serial, kind, width, height: height + STAMP, ...info, pending: tiles.length, url: null, scan: null };
    const work = [];
    shot.ready = new Promise((resolve, reject) => {
      shot.take = () => {
        const tile = tiles[tiles.length - shot.pending];
        const { pixels, depth, view } = expose(tile), [w, h] = tile.size, [dw, dh] = tile.render.map((v) => v / 2);
        work.push(pixels.then((data) => {
          context.putImageData(new ImageData(new Uint8ClampedArray(upright(data, w, h, 4)), w, h), Math.round(tile.x), Math.round(tile.y));
        }), depth.then((data) => scan.add(upright(data, dw, dh, 4), dw, dh, view, here)));
        if (--shot.pending === 0) {
          Promise.all(work).then(async () => {
            shot.scan = scan.finish((x, z) => field.surface.sand.bilinear(x, z));
            const blob = await new Promise((done) => { canvas.toBlob(done, 'image/jpeg', 0.92); });
            shot.url = URL.createObjectURL(blob);
            canvas.width = canvas.height = 0;
            resolve(shot);
          }).catch(reject);
        }
      };
    });
    shot.ready.catch((err) => console.warn('picture lost', err));
    queue.push(shot);
    return shot;
  }

  /** kind: 'navcam' or 'panorama'. info: { sol, hour } for the stamp. */
  function shoot(kind, info) {
    const c = CAMERAS[kind], [stepX, stepY] = c.step, w = Math.round(stepX * c.density), h = Math.round(stepY * c.density);
    const tall = stepY + 2 * c.jitter;
    pose();
    rover.updateMatrixWorld(true);
    eye.copy(head).applyMatrix4(rover.matrixWorld);
    const { heading } = sim.state, tiles = [], margin = Math.ceil(c.jitter * c.density);
    c.rows.forEach((row, r) => {
      for (let i = 0; i < c.columns; i++) {
        const turn = heading - (i - (c.columns - 1) / 2) * stepX * RAD, seed = i * 7 + r * 31 + serial; // left to right
        const off = (random(seed + 9) * 2 - 1) * c.jitter, elevation = row + off;
        tiles.push({
          eye: eye.clone(), direction: new THREE.Vector3(Math.sin(turn) * Math.cos(elevation * RAD), Math.sin(elevation * RAD), Math.cos(turn) * Math.cos(elevation * RAD)),
          render: c.render, fov: c.fov, size: [w, Math.round(tall * c.density)], span: [stepX, tall], pitch: elevation, fisheye: false, mono: c.mono, exposure: exposure(), near: NEAR,
          gain: (c.mono ? 1.3 : 1.05) * (1 + (random(seed) - 0.5) * (c.mono ? 0.05 : 0.09)), tint: c.mono ? [1, 1, 1] : [1 + (random(seed + 3) - 0.5) * 0.03, 1, 1 + (random(seed + 5) - 0.5) * 0.03],
          seed, x: i * w, y: margin + r * h - off * c.density,
        });
      }
    });
    return begin(kind, c.columns * w, c.rows.length * h + 4 * margin, tiles, PHOTOS[kind].reach, { ...info, label: c.label, span: c.columns * stepX });
  }

  /** Front and rear hazard cameras: taken at the end of every plan. Returns the two pictures. */
  function hazcams(info) {
    pose();
    rover.updateMatrixWorld(true);
    return [['front', 1.18, 0.62, 0], ['rear', -1.3, 0.72, Math.PI]].map(([side, z, y, turn]) => {
      const at = new THREE.Vector3(0, y, z).applyMatrix4(rover.matrixWorld), pitch = -24 * RAD;
      const direction = new THREE.Vector3(Math.sin(turn) * Math.cos(pitch), Math.sin(pitch), Math.cos(turn) * Math.cos(pitch)).transformDirection(rover.matrixWorld);
      const tile = {
        eye: at, direction, up: new THREE.Vector3(0, 1, 0).transformDirection(rover.matrixWorld), render: HAZCAM.render, fov: HAZCAM.fov, size: HAZCAM.size,
        span: [HAZCAM.half[0] * 2, HAZCAM.half[1] * 2], pitch: 0, fisheye: true, mono: true, gain: 1.05, tint: [1, 1, 1], exposure: exposure(), near: 0.08, seed: turn, x: 0, y: 0,
      };
      return begin('hazcam', ...HAZCAM.size, [tile], HAZCAM.reach, { ...info, side, label: side === 'front' ? 'FRONT HAZCAM' : 'REAR HAZCAM', span: HAZCAM.half[0] * 2 });
    });
  }

  return {
    shoot,
    hazcams,
    /** Takes up to `most` tiles. Call once per frame, before the frame is drawn. */
    tick(most = 1) {
      for (let i = 0; i < most && queue.length; i++) {
        queue[0].take();
        if (!queue[0].pending) queue.shift();
      }
    },
    get busy() { return queue.length > 0; },
  };
}
