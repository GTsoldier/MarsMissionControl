// Point of the terrain under a screen position, or null (sky, or outside the play area).
import * as THREE from 'three/webgpu';

const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), p = new THREE.Vector3();

export function pickGround(camera, dom, field, clientX, clientY, reach = 1500) {
  const box = dom.getBoundingClientRect();
  ndc.set(((clientX - box.left) / box.width) * 2 - 1, 1 - ((clientY - box.top) / box.height) * 2);
  ray.setFromCamera(ndc, camera);
  const { origin, direction } = ray.ray, limit = field.size / 2 - 40;
  const above = (t) => { p.copy(origin).addScaledVector(direction, t); return p.y - field.heightAt(p.x, p.z); };
  let from = 0;
  for (let t = 0; t < reach;) {
    const gap = above(t);
    if (gap < 0) {
      let a = from, b = t;
      for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (above(m) < 0) b = m; else a = m; }
      above(b);
      return Math.abs(p.x) < limit && Math.abs(p.z) < limit ? { x: p.x, z: p.z } : null;
    }
    from = t;
    t += Math.max(0.15, gap * 0.5);
  }
  return null;
}
