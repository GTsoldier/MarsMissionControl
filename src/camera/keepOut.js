// Keeps the camera out of the rover: around the body and around the mast there is a rounded box where it cannot go. A
// camera that would end up inside slides along the surface.
import * as THREE from 'three/webgpu';

// In the rover's frame (+Z forward, +X left, origin on the ground), about 0.35 m larger than what they hold.
const HULLS = [
  { x: 0, y: 0.2, z: 0, a: 1.7, up: 1.9, c: 1.9 }, // body, wheels, arm at rest
  { x: -0.43, y: 0.2, z: 1.04, a: 0.68, up: 2.42, c: 0.68 }, // mast and head
];
const P = 6; // 2 would be an ellipsoid, more is closer to a box
const MARGIN = 0.35;

const local = new THREE.Vector3(), start = new THREE.Vector3(), turn = new THREE.Quaternion();

/**
 * Moves `position` out of the rover, by a share 0..1 of the way. Returns the distance left from the rover's surface, roughly
 * and never less than zero: the near plane has to be closer than that.
 */
export function keepOut(position, rover, share = 1) {
  start.copy(position);
  local.copy(position).sub(rover.position).applyQuaternion(turn.copy(rover.quaternion).invert());
  let gap = Infinity;
  for (const h of HULLS) {
    const x = local.x - h.x, z = local.z - h.z, y = Math.max(0, local.y - h.y); // from low down it passes over the top, not through
    const g = Math.max(((Math.abs(x) / h.a) ** P + (y / h.up) ** P + (Math.abs(z) / h.c) ** P) ** (1 / P), 1e-3);
    if (g < 1) {
      local.x = h.x + x / g; local.z = h.z + z / g;
      if (local.y > h.y) local.y = h.y + y / g;
    }
    gap = Math.min(gap, MARGIN + Math.max(0, 1 - 1 / g) * Math.hypot(x, y, z));
  }
  position.copy(local.applyQuaternion(rover.quaternion).add(rover.position)).lerp(start, 1 - share);
  return gap;
}
