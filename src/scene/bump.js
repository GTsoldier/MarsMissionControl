import { Fn, vec2, positionView, normalView, faceDirection } from 'three/tsl';

// Procedural bump for heights that are not textures (Mikkelsen surface-gradient bump, unnormalised sigma
// so the height keeps world units at every distance).
export const proceduralBump = Fn(([h]) => {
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
