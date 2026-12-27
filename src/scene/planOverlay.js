// What the plan looks like on the ground: forecast path, waypoints, destination and the ghost rover; after the
// downlink, the path really driven. Labels are DOM elements that follow their point.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Fn, cameraPosition, modelWorldMatrix, cameraProjectionMatrix, cameraViewMatrix, positionLocal, normalView, positionView, vec4, mrt, uniform, color, abs } from 'three/tsl';
import { onLanguage, t } from '../i18n/index.js';
import { createGroundRibbon } from './groundRibbon.js';

// More saturated than the interface palette: the film tone mapping washes bright colours out, these land on it.
const ACCENT = '#00dcd0', WARN = '#ff9500', BAD = '#ff2a35', DRIVEN = '#f4efe6';
const GHOST_TRIP = 5; // seconds to preview a whole plan

function overlayMaterial(tone, opacity) {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
  m.colorNode = color(tone);
  m.opacity = opacity;
  m.mrtNode = mrt({ normal: vec4(0) });
  return m;
}

/** The whole rover as a single see-through mesh, in the rover's own frame. */
function ghostOf(rover) {
  rover.updateMatrixWorld(true);
  const inverse = rover.matrixWorld.clone().invert(), parts = [];
  rover.traverse((o) => {
    if (!o.isMesh || (Array.isArray(o.material) ? o.material[0] : o.material).transparent) return;
    const src = o.geometry, g = new THREE.BufferGeometry();
    const p = new Float32Array(src.attributes.position.count * 3), n = new Float32Array(p.length), v = new THREE.Vector3();
    for (let i = 0; i < p.length / 3; i++) {
      v.fromBufferAttribute(src.attributes.position, i).toArray(p, i * 3);
      v.fromBufferAttribute(src.attributes.normal, i).toArray(n, i * 3);
    }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    g.setIndex(src.index ? [...src.index.array] : [...Array(p.length / 3).keys()]);
    parts.push(g.applyMatrix4(inverse.clone().multiply(o.matrixWorld)));
  });
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  const tone = uniform(new THREE.Color(ACCENT));
  const facing = abs(normalView.dot(positionView.negate().normalize()));
  m.colorNode = tone;
  m.opacityNode = facing.oneMinus().pow(2).mul(0.5).add(0.07);
  m.mrtNode = mrt({ normal: vec4(0) });
  const mesh = new THREE.Mesh(mergeGeometries(parts), m);
  mesh.name = 'ghost-rover';
  mesh.renderOrder = 8;
  mesh.visible = false;
  return { mesh, tone };
}

/** Points every half metre, so that the line lies on the ground. */
function alongGround(corners) {
  const out = [];
  for (let i = 1; i < corners.length; i++) {
    const a = corners[i - 1], b = corners[i], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5));
    for (let k = i > 1 ? 1 : 0; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n, known: false });
  }
  return out;
}

const TOP = 88; // pixels: labels stay below the bar at the top of the page

export function createPlanOverlay({ field, rover, mission, camera, dom }) {
  const group = new THREE.Group();
  group.name = 'plan-overlay';
  const planned = createGroundRibbon({ colors: [ACCENT, WARN, BAD], flow: 0.9 });
  const driven = createGroundRibbon({ colors: [DRIVEN, WARN, BAD], width: 0.07, opacity: 0.9 });
  const suggested = createGroundRibbon({ colors: ['#b8fff4', WARN, BAD], width: 0.05, opacity: 0.8 }); // dashed: only a proposal
  group.add(planned, driven, suggested);

  const ghost = ghostOf(rover);
  group.add(ghost.mesh);

  // Markers: a ring on the ground and a thin mast that can be seen from afar.
  const ring = new THREE.RingGeometry(0.42, 0.55, 40).rotateX(-Math.PI / 2);
  const mast = new THREE.CylinderGeometry(0.018, 0.018, 1, 6).translate(0, 0.5, 0);
  const markers = [];
  const labels = document.createElement('div');
  labels.id = 'labels';
  document.body.append(labels);
  function marker(i, material, height) {
    while (markers.length <= i) {
      const m = { root: new THREE.Group(), ring: new THREE.Mesh(ring), mast: new THREE.Mesh(mast), label: document.createElement('div') };
      for (const o of [m.ring, m.mast]) { o.renderOrder = 7; m.root.add(o); }
      group.add(m.root);
      labels.append(m.label);
      markers.push(m);
    }
    const m = markers[i];
    m.ring.material = material.flat;
    m.mast.material = material;
    m.height = height;
    return m;
  }
  const look = (tone, opacity) => {
    const m = overlayMaterial(tone, opacity);
    m.flat = overlayMaterial(tone, opacity);
    // Drawn a little closer to the eye than it is: whole on uneven ground, yet hidden by the rover in front of it.
    m.flat.vertexNode = Fn(() => {
      const p = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz, ray = cameraPosition.sub(p);
      return cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(p.add(ray.mul(0.035)), 1));
    })();
    return m;
  };
  const soft = look(ACCENT, 0.9), strong = look('#eafffb', 1), goalLook = look(WARN, 0.9), badLook = look(BAD, 0.95);

  function place(m, x, z, text, className) {
    m.root.position.set(x, field.heightAt(x, z) + 0.05, z);
    m.root.visible = true;
    m.label.textContent = text;
    m.label.className = className;
    m.label.hidden = false;
  }

  /** Where the plan expects the rover to be at this hour. */
  function expected({ forecast: { path, results }, systems: { hour } }) {
    let i = results.findIndex((r) => !r.skipped && hour < r.to);
    if (i < 0) return path[path.length - 1];
    const from = i ? results[i - 1].end : 0, { end } = results[i], t0 = path[from].time;
    const time = t0 + (path[end].time - t0) * Math.min(1, Math.max(0, (hour - results[i].from) / (results[i].to - results[i].from)));
    for (i = from; i < end && path[i].time < time;) i++;
    return path[i];
  }

  let version = -1, phase = null, trip = 0, clock = 0;
  onLanguage(() => { version = -1; }); // the labels are written again
  const up = new THREE.Vector3(), forward = new THREE.Vector3(), left = new THREE.Vector3(), basis = new THREE.Matrix4();
  function poseGhost(p) {
    // Axes from the slopes ahead and to the left.
    const s = Math.sin(p.heading), c = Math.cos(p.heading);
    forward.set(s, p.along, c).normalize();
    left.set(c, p.across, -s).normalize();
    up.crossVectors(forward, left).normalize();
    left.crossVectors(up, forward);
    ghost.mesh.position.set(p.x, p.y, p.z);
    ghost.mesh.quaternion.setFromRotationMatrix(basis.makeBasis(left, up, forward));
    ghost.tone.value.set([ACCENT, WARN, BAD][p.risk]);
  }

  function rebuild(away) {
    const { commands, forecast, goal, selected } = mission, planning = mission.phase === 'plan' || mission.phase === 'uplink' || away;
    const reporting = mission.phase === 'report' && !mission.report.missed;
    if (planning || (reporting || mission.phase === 'run' || mission.phase === 'downlink') && !mission.manual) planned.userData.set(forecast.path, (x, z) => field.heightAt(x, z)); else planned.visible = false;
    if (reporting) driven.userData.set(mission.report.path, (x, z) => field.heightAt(x, z)); else driven.visible = false;
    const way = mission.phase === 'plan' && mission.suggestion;
    if (way) suggested.userData.set(alongGround([way.from, ...way.points]), (x, z) => field.heightAt(x, z)); else suggested.visible = false;
    for (const m of markers) { m.root.visible = false; m.label.hidden = true; }
    place(marker(0, goalLook, 3.4), goal.x, goal.z, t('Target'), 'goal');
    // Where the forecast sees trouble.
    const spot = planning && (forecast.problem ?? forecast.rock);
    if (spot) place(marker(1, forecast.problem ? badLook : goalLook, 2.6), spot.x, spot.z, '!', forecast.problem ? 'bad' : 'goal');
    if (planning || reporting) {
      commands.forEach((c, i) => {
        if (c.type === 'drive') place(marker(i + 2, c.id === selected ? strong : soft, 1.7), c.x, c.z, String(i + 1), c.id === selected ? 'waypoint on' : 'waypoint');
      });
    }
  }

  const point = new THREE.Vector3();
  /** Call once per frame, after the camera. away: the rover is out of sight, the ghost stands where it should be by now. */
  function update(dt, shown, away = false) {
    group.visible = shown;
    labels.hidden = !shown;
    if (!shown) { version = -1; return; }
    if (version !== mission.planVersion + mission.selected * 1e6 || phase !== mission.phase) {
      if (version % 1e6 !== mission.planVersion % 1e6 || phase !== mission.phase) trip = 0;
      version = mission.planVersion + mission.selected * 1e6; phase = mission.phase;
      rebuild(away);
    }
    clock += dt;
    planned.userData.tick(clock);

    // The ghost runs through the plan once, then waits at the end, or at the end of the selected command.
    const { path, results } = mission.forecast;
    ghost.mesh.visible = (phase === 'plan' || away) && path.length > (away ? 0 : 1);
    if (ghost.mesh.visible && away) {
      const p = expected(mission);
      poseGhost(p);
      place(marker(mission.commands.length + 2, strong, 2.4), p.x, p.z, t('Expected here'), 'waypoint on');
    } else if (ghost.mesh.visible) {
      trip = Math.min(1, trip + dt / GHOST_TRIP);
      const i = mission.commands.findIndex((c) => c.id === mission.selected);
      const last = i >= 0 && results[i] ? results[i].end : path.length - 1;
      poseGhost(path[Math.min(last, Math.round(trip * (path.length - 1)))]);
    }

    if (mission.manual && phase === 'run') markers[0].label.textContent = `${t('Target')} · ${Math.round(mission.goalDistance)} m`;

    const w = dom.clientWidth, h = dom.clientHeight;
    for (const m of markers) {
      if (!m.root.visible) continue;
      const d = camera.position.distanceTo(m.root.position), k = Math.max(1, d / 38);
      m.ring.scale.setScalar(k);
      m.mast.scale.set(k, m.height * Math.max(1, d / 60), k);
      point.copy(m.root.position);
      point.y += m.mast.scale.y;
      point.project(camera);
      const visible = point.z < 1 && Math.abs(point.x) < 1.05 && Math.abs(point.y) < 1.05;
      m.label.style.display = visible ? '' : 'none';
      if (visible) m.label.style.transform = `translate(${((point.x + 1) / 2) * w}px, ${Math.max(TOP, ((1 - point.y) / 2) * h)}px) translate(-50%, -100%)`;
    }
  }
  return { group, update };
}
