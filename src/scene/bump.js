import { Fn, vec2, positionView, faceDirection } from 'three/tsl';

// Procedural bump for heights that are not textures (Mikkelsen surface-gradient bump, unnormalised sigma
// so the height keeps world units at every distance). n: the normal it starts from, in view space.
export const proceduralBump = Fn(([h, n]) => {
  const dHdxy = vec2(h.dFdx(), h.dFdy());
  const sigmaX = positionView.dFdx();
  const sigmaY = positionView.dFdy();
  const r1 = sigmaY.cross(n);
  const r2 = n.cross(sigmaX);
  const det = sigmaX.dot(r1).mul(faceDirection);
  const grad = det.sign().mul(dHdxy.x.mul(r1).add(dHdxy.y.mul(r2)));
  return det.abs().mul(n).sub(grad).normalize();
});
