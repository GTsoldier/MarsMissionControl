// Wheel tracks: one ribbon per wheel laid on the ground, shaded with the terrain material itself plus the relief of
// the rut. Tread marks follow the wheel's rotation, not the distance covered: where a wheel slips they bunch up.
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, varying, vec2, vec4, float, abs, sin, cos, exp, clamp, smoothstep, fwidth, max, mix, uniform, texture, positionWorld,
} from 'three/tsl';
import { createTerrainMaterial } from './terrainMaterial.js';

const ROWS = 4096; // per wheel
const SPACING = 0.08; // metres between rows: about 320 m of tracks, then the oldest half is dropped
const COLUMNS = 7;
const HALF = 0.3; // half width of the ribbon, metres
const TREADS = 48; // grousers around the wheel
const GROUP_ROWS = (ROWS - 1) * (COLUMNS - 1) * 6;

export function createTracks({ field, ground, textures, sunDir, wheels, width }) {
  const half = width / 2;
  // across: metres from the centre line; phase: tread angle; depth of the rut in metres; print: 0 = no mark.
  const mark = varying(attribute('mark', 'vec4'));
  const dir = varying(attribute('along', 'vec2'));
  const across = mark.x, phase = mark.y, print = mark.w;
  const sun = uniform(new THREE.Vector2(sunDir.x, sunDir.z).divideScalar(Math.max(sunDir.y, 0.05)));

  const side = vec2(dir.y, dir.x.negate()); // left of the direction of travel
  // Loose soil crumbles: the edge wanders by a couple of centimetres and the rut is not equally deep all along.
  const p = positionWorld.xz;
  const rough = texture(textures.noise, p.div(2.3)).r.toVar(), crumbs = texture(textures.noise, p.div(0.7).add(0.4)).r.toVar();
  const depth = mark.z.mul(clamp(rough.mul(0.9).add(1), 0.45, 1.5)).toVar();
  const u = abs(across).add(rough.mul(0.02)).add(crumbs.mul(0.022)).toVar();
  const wall = depth.mul(0.55).add(0.014).toVar(); // no steeper than sand can stand, about 32 degrees
  // From above the walls and ridges, a few centimetres wide, are thinner than a pixel: lit one by one they turn into
  // hard outlines, like the banks of a river. As the pixels grow the relief gives way to its average, a soft, slightly
  // darker stripe, which then fades too.
  const pixel = fwidth(across); // metres of ground in a pixel
  const fine = smoothstep(0.026, 0.005, pixel);
  const visible = smoothstep(0.26, 0.05, pixel);
  const edge = max(wall, pixel.mul(0.8));
  const inside = smoothstep(float(half).add(edge), float(half).sub(edge), u);
  const offRidge = u.sub(half + 0.035).div(0.028);
  const ridge = exp(offRidge.mul(offRidge).negate());
  const fade = smoothstep(HALF, HALF - 0.06, u).mul(print);

  const extraSlope = Fn(() => {
    // Derivative of the rut's profile: floor, walls and the soil pushed aside.
    const t = clamp(float(half).add(wall).sub(u).div(wall.mul(2)), 0, 1);
    const wallSlope = t.mul(t.oneMinus()).mul(6).div(wall.mul(2)).mul(depth);
    const ridgeSlope = ridge.mul(u.sub(half + 0.035)).mul(-2 / 0.028 ** 2).mul(depth.mul(0.4));
    const profile = clamp(wallSlope.add(ridgeSlope), -0.62, 0.62).mul(across.sign());
    // Slightly curved grousers, as on Perseverance. They fade out before they would shimmer.
    const angle = phase.add(cos(across.mul(9)).mul(1.6));
    const seen = smoothstep(1.6, 0.5, fwidth(angle));
    const tread = sin(angle).mul(0.42).mul(inside).mul(seen);
    return side.mul(profile).add(dir.mul(tread)).mul(fade).mul(fine);
  })();
  const shade = Fn(() => {
    // Turned-over soil is a little darker; the wall toward the sun shades the floor when the sun is low.
    const reach = depth.mul(sun.dot(side));
    const fromWall = mix(float(half).add(across), float(half).sub(across), smoothstep(-0.001, 0.001, reach));
    const shadow = smoothstep(0.02, -0.02, fromWall.sub(abs(reach))).mul(inside).mul(smoothstep(0.008, 0.03, depth));
    const grooves = sin(phase.add(cos(across.mul(9)).mul(1.6))).mul(0.05).mul(smoothstep(1.6, 0.5, fwidth(phase)));
    const near = float(1).sub(inside.mul(0.17)).add(ridge.mul(0.05)).add(grooves.mul(inside)).sub(shadow.mul(0.34));
    const far = float(1).sub(inside.mul(visible).mul(0.19));
    return mix(float(1), max(mix(far, near, fine), 0.3), fade);
  })();

  const material = createTerrainMaterial(field, ground, textures, { extraSlope, shade });
  // Pull the ribbon toward the eye along the line of sight: it stays put on screen but wins over the terrain, whose
  // triangles get coarser with distance. Ribbons do not hide each other: the last one drawn covers the others, or three
  // wheels in the same rut would cut through one another.
  material.depthWrite = false;
  // Only the projected point moves (metres, from high up): the ground's colour is still read where the rut is.
  material.vertexNode = Fn(() => {
    const ray = cameraPosition.sub(positionWorld);
    const d = ray.length();
    const pull = d.mul(0.0025).add(d.mul(d).mul(0.00006));
    return cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(positionWorld.add(ray.div(d).mul(pull)), 1));
  })();

  const index = new Uint32Array(GROUP_ROWS);
  let k = 0;
  for (let r = 0; r < ROWS - 1; r++) {
    for (let c = 0; c < COLUMNS - 1; c++) {
      const a = r * COLUMNS + c, b = a + COLUMNS;
      index[k++] = a; index[k++] = b; index[k++] = a + 1;
      index[k++] = b; index[k++] = b + 1; index[k++] = a + 1;
    }
  }
  const indexAttr = new THREE.BufferAttribute(index, 1);

  const group = new THREE.Group();
  group.name = 'tracks';
  const ribbons = wheels.map((_, i) => {
    const geo = new THREE.BufferGeometry();
    const attrs = [['position', 3], ['mark', 4], ['along', 2]].map(([name, n]) => {
      const a = new THREE.BufferAttribute(new Float32Array(ROWS * COLUMNS * n), n).setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      return a;
    });
    geo.setIndex(indexAttr);
    geo.setDrawRange(0, 0);
    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.visible = false;
    // After the ground; the wheel that passes last lies on top: front, then middle, then rear.
    mesh.renderOrder = 1 + (i % 3);
    group.add(mesh);
    const ribbon = { mesh, geo, attrs, rows: 0, last: null, dirty: [Infinity, 0], pending: [Infinity, 0], drawn: false };
    mesh.onAfterRender = () => { ribbon.drawn = true; };
    return ribbon;
  });

  function write(r, row, p, print) {
    const [pos, mark, along] = r.attrs.map((a) => a.array);
    for (let c = 0; c < COLUMNS; c++) {
      const v = row * COLUMNS + c;
      const o = p.collapsed ? 0 : ((c / (COLUMNS - 1)) * 2 - 1) * HALF;
      const x = p.x + p.dz * o, z = p.z - p.dx * o; // left of the direction of travel is positive
      pos[v * 3] = x; pos[v * 3 + 1] = field.heightAt(x, z) + 0.004; pos[v * 3 + 2] = z;
      mark[v * 4] = o; mark[v * 4 + 1] = p.phase; mark[v * 4 + 2] = p.depth; mark[v * 4 + 3] = print;
      along[v * 2] = p.dx; along[v * 2 + 1] = p.dz;
    }
    r.dirty[0] = Math.min(r.dirty[0], row);
    r.dirty[1] = Math.max(r.dirty[1], row + 1);
  }

  function addRow(r) {
    if (r.rows < ROWS) return r.rows++;
    const keep = ROWS / 2;
    for (const a of r.attrs) a.array.copyWithin(0, (ROWS - keep) * COLUMNS * a.itemSize);
    r.dirty = [0, keep];
    r.rows = keep + 1;
    return keep;
  }

  /** Lay tracks for the wheels as they are now. Call after each physics step. */
  function lay(sim) {
    sim.wheels.forEach((w, i) => {
      const r = ribbons[i];
      if (!w.hubWorld) return;
      if (!w.touching || sim.rolled) { r.last = null; return; }
      const h = Math.hypot(w.dir.x, w.dir.z) || 1;
      const p = {
        x: w.hubWorld.x, z: w.hubWorld.z, dx: w.dir.x / h, dz: w.dir.z / h, phase: w.spin * TREADS,
        depth: 0.006 + w.sink * 0.9,
      };
      // Rock takes no print, firm crust a shallow one.
      const print = w.soil.grip > 0.8 ? 0 : 0.6 + 0.4 * w.soil.sand;
      if (r.last && Math.hypot(p.x - r.last.x, p.z - r.last.z) > 0.5) r.last = null; // moved by hand
      if (!r.last) {
        if (r.rows) write(r, addRow(r), { ...r.tip, collapsed: true }, 0);
        write(r, addRow(r), { ...p, collapsed: true }, 0);
        write(r, addRow(r), p, 0);
        write(r, addRow(r), p, print);
        r.last = p;
      } else if (Math.hypot(p.x - r.last.x, p.z - r.last.z) >= SPACING) {
        write(r, r.rows - 1, p, print);
        write(r, addRow(r), p, print);
        r.last = p;
      } else write(r, r.rows - 1, p, print); // the end stays under the wheel
      r.tip = p;
    });
  }

  /** Upload what changed. Call once per frame. */
  group.userData.update = () => {
    for (const r of ribbons) {
      // Several updates may pass between two draws (hidden tab): keep the range until the ribbon is drawn.
      if (r.drawn) { r.pending = [Infinity, 0]; r.drawn = false; }
      if (r.dirty[1] <= r.dirty[0]) continue;
      const from = Math.min(r.dirty[0], r.pending[0]), to = Math.max(r.dirty[1], r.pending[1]);
      r.pending = [from, to];
      for (const a of r.attrs) {
        a.clearUpdateRanges();
        a.addUpdateRange(from * COLUMNS * a.itemSize, (to - from) * COLUMNS * a.itemSize);
        a.needsUpdate = true;
      }
      r.geo.setDrawRange(0, Math.max(0, r.rows - 1) * (COLUMNS - 1) * 6);
      r.mesh.visible = r.rows > 4;
      r.dirty = [Infinity, 0];
    }
  };
  group.userData.lay = lay;
  group.userData.setSun = (d) => sun.value.set(d.x, d.z).divideScalar(Math.max(d.y, 0.05));
  /** Remember the tracks as they are; rewind() goes back there (free driving leaves no trace), clear() removes all. */
  group.userData.mark = () => {
    // A copy, because a long free drive pushes the older rows out.
    for (const r of ribbons) r.saved = { rows: r.rows, tip: r.tip, data: r.attrs.map((a) => a.array.slice(0, r.rows * COLUMNS * a.itemSize)) };
  };
  const cut = (r, rows, tip) => {
    Object.assign(r, { rows, tip, last: null });
    r.geo.setDrawRange(0, Math.max(0, rows - 1) * (COLUMNS - 1) * 6);
    r.mesh.visible = rows > 4;
  };
  group.userData.rewind = () => {
    for (const r of ribbons) {
      const { rows, tip, data } = r.saved ?? { rows: 0, tip: null, data: [] };
      data.forEach((d, i) => r.attrs[i].array.set(d));
      cut(r, rows, tip);
      r.dirty = rows ? [0, rows] : [Infinity, 0];
      r.saved = null;
    }
  };
  group.userData.clear = () => { for (const r of ribbons) cut(r, 0, null); };
  return group;
}
