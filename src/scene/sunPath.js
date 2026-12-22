// Relief shadows for a whole day at no cost per frame. The sun follows the same path every sol (sim/sol.js), so each
// cell of the map is lit between two fixed hours: these are computed once, at load, by two workers (morning and evening)
// and the shader only compares them with the clock.
import { DAY_START, DAY_END } from '../sim/sol.js';

function half(layers, from, to) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./sunPathWorker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { worker.terminate(); resolve(data); };
    worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message || 'sun path worker failed')); };
    worker.postMessage({ layers, from, to });
  });
}

/** Per layer (coarse to fine): { rise, set, rate } arrays; hours, and m/h at which shadow tops move. */
export async function computeSunPath(layers) {
  const input = layers.map(({ data, n, res, x0 }) => ({ data, n, res, x0 }));
  const [morning, evening] = await Promise.all([half(input, DAY_START - 1, 12), half(input, DAY_END + 0.25, 12)]);
  return layers.map((_, l) => {
    const a = morning.rates[l], b = evening.rates[l], rate = new Float32Array(a.length);
    for (let k = 0; k < rate.length; k++) rate[k] = (a[k] + b[k]) / 2;
    return { rise: morning.times[l], set: evening.times[l], rate };
  });
}
