// What the arm leaves on the rock: the hole, and around it a patch cleaned by the abrader with pale powder at the edge.
import * as THREE from 'three/webgpu';
import { uv, smoothstep, mix, color, vec4, mrt, mx_noise_float, positionLocal } from 'three/tsl';

export function createDrillMark() {
  const m = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const d = uv().sub(0.5).length().mul(2), r = d.add(mx_noise_float(positionLocal.mul(60)).mul(0.08));
  m.colorNode = mix(color(0x0d0907), mix(color(0x857a72), color(0x86664f), smoothstep(0.45, 0.8, r)), smoothstep(0.2, 0.25, d));
  m.opacityNode = smoothstep(1, 0.6, r).mul(0.85);
  m.mrtNode = mrt({ normal: vec4(0) });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(0.075, 32), m);
  mesh.name = 'drill-mark';
  mesh.visible = false;
  mesh.renderOrder = 4;
  const ahead = new THREE.Vector3();
  mesh.userData.place = ({ at, normal }) => {
    mesh.position.set(at.x + normal.x * 0.012, at.y + normal.y * 0.012, at.z + normal.z * 0.012);
    mesh.lookAt(ahead.copy(mesh.position).add(normal));
    mesh.visible = true;
  };
  return mesh;
}
