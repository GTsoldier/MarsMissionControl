// Shadow times of the relief for half a day, off the main thread. See sunPath.js.
import { shadowPass } from './sunShadow.js';
import { sunAt } from '../sim/sol.js';

const STEP = 0.25; // hours between sweeps
const SLOWEST = 0.5; // m/h: shadow tops move at least this fast, for the height correction

/** Per cell: the hour at which the shadow leaves (morning) or reaches (evening) the ground, and its speed in m/h. */
self.onmessage = ({ data: { layers, from, to } }) => {
  const steps = Math.round(Math.abs(to - from) / STEP), dt = (to - from) / steps;
  // Swept from the low sun toward noon: the last crossing found is the one that counts.
  const times = layers.map((l) => new Float32Array(l.n * l.n)), rates = layers.map((l) => new Float32Array(l.n * l.n));
  let before = null;
  for (let s = 0; s <= steps; s++) {
    const hour = from + s * dt, sun = sunAt(hour);
    const over = shadowPass(layers, sun, sun.y / Math.hypot(sun.x, sun.z)).map((r) => r.over);
    over.forEach((now, l) => {
      const time = times[l], rate = rates[l], was = before?.[l];
      for (let k = 0; k < now.length; k++) {
        if (s === 0) { time[k] = hour; rate[k] = SLOWEST; continue; }
        const fall = was[k] - now[k];
        // First interval, already lit: extend backwards, so that times stay continuous between neighbours.
        if (now[k] <= 0 && (was[k] > 0 || s === 1)) {
          const speed = Math.max(fall / Math.abs(dt), SLOWEST);
          rate[k] = speed;
          time[k] = hour - Math.sign(dt) * Math.min(-now[k] / speed, 3);
        } else if (now[k] > 0) time[k] = hour + Math.sign(dt) * 0.5; // still in shadow
      }
    });
    before = over;
  }
  self.postMessage({ times, rates }, [...times, ...rates].map((a) => a.buffer));
};
