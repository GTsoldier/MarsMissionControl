// Soft edge for the sun's shadow map without noise. The filter that comes with three.js turns five samples by a random
// angle in every pixel: on the smooth, pale parts of the rover it reads as a pattern of dots. This is the 5x5 tent of
// Ignacio Castaño (The Witness, 2013): nine hardware comparisons, always in the same place on the map.
import { Fn, float, floor, texture, vec2 } from 'three/tsl';

export const softShadow = Fn(({ depthTexture, shadowCoord, shadow }) => {
  const size = float(shadow.mapSize.x); // the map is square and never resized
  const at = shadowCoord.xy.mul(size).toConst();
  const cell = floor(at.add(0.5)).toConst();
  const s = at.add(0.5).sub(cell).toConst();
  const from = cell.sub(0.5).toConst();
  // Weight and position of the three samples along each axis.
  const w = [s.mul(-3).add(4), vec2(7), s.mul(3).add(1)].map((n) => n.toConst());
  const d = [s.mul(-2).add(3).div(w[0]).sub(2), s.add(3).div(w[1]), s.div(w[2]).add(2)].map((n) => n.toConst());
  let sum = float(0);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const lit = texture(depthTexture, from.add(vec2(d[i].x, d[j].y)).div(size)).compare(shadowCoord.z);
      sum = sum.add(lit.mul(w[i].x).mul(w[j].y));
    }
  }
  return sum.div(144);
});
