// Dev only: records the sounds without speakers and measures them.
//   const s = await import('/src/debug/soundBench.js'); await s.levels(); await s.picture('sound')
import { createMaster, cueLevel } from '../audio/sound.js';
import { createVoices } from '../audio/voices.js';
import { createCues } from '../audio/cues.js';

const quiet = { near: 0.6, distance: 7, pan: 0, drive: 0, pace: 0.86, load: 0, slip: 0, sand: 0.3, servo: 0, drill: 0, radio: 0, storm: 0, inside: 0, away: false, night: 0 };
export const SCENES = {
  plan: {}, orders: { away: true }, menu: { night: 1 }, drive: { drive: 0.5 }, blind: { drive: 1 }, wheel: { drive: 0.5, near: 0.88, distance: 2.6 }, aerial: { drive: 0.5, near: 0.12, distance: 32 },
  sand: { drive: 0.5, sand: 1, slip: 0.6 }, climb: { drive: 0.5, load: 0.7 }, arm: { servo: 1, near: 0.75, distance: 5 }, drill: { drill: 1, near: 0.85, distance: 2.7 },
  radio: { radio: 1 }, stormFar: { storm: 0.4 }, stormNear: { storm: 1 }, inside: { storm: 1, inside: 1 }, all: { drive: 1, load: 1, slip: 1, near: 1, distance: 1, storm: 1 },
};
export const CUES = ['click', 'mark', 'unmark', 'second', 'hurry', 'send', 'packet', 'arrived', 'shutter', 'clank', 'crash', 'warn', 'good', 'lost', 'star'];
const VOLUME = 0.7 ** 2 * 1.6; // as at the first start

/** A scene or a cue as an AudioBuffer. */
export async function record(name, seconds = 6) {
  const ctx = new OfflineAudioContext(2, 44100 * seconds, 44100), master = createMaster(ctx, VOLUME);
  if (SCENES[name]) {
    const voices = createVoices(ctx, master);
    voices.start();
    for (let t = 0; t < seconds; t += 0.1) voices.set({ ...quiet, ...SCENES[name] }, t, t < 1 ? 0.02 : 0.18);
  } else createCues(ctx, cueLevel(ctx, master))[name](0.1, name === 'star' ? 2 : undefined);
  return ctx.startRendering();
}

const db = (v) => +(20 * Math.log10(Math.max(v, 1e-6))).toFixed(1);
/** Loudness and peak in dBFS, average pitch in Hz (zero crossings), biggest jump between two samples. */
export async function levels(names = [...Object.keys(SCENES), ...CUES]) {
  const out = {};
  for (const name of names) {
    const d = (await record(name, SCENES[name] ? 6 : 3)).getChannelData(0), from = SCENES[name] ? 66150 : 0;
    let sum = 0, n = 0, peak = 0, cross = 0, jump = 0;
    for (let i = from + 1; i < d.length; i++) {
      peak = Math.max(peak, Math.abs(d[i])); jump = Math.max(jump, Math.abs(d[i] - d[i - 1]));
      if (Math.abs(d[i]) > 1e-4 || SCENES[name]) { sum += d[i] * d[i]; n++; if (d[i] * d[i - 1] < 0) cross++; }
    }
    out[name] = { rms: db(Math.sqrt(sum / n)), peak: db(peak), hz: Math.round((cross / 2 / n) * 44100), jump: +jump.toFixed(3), crest: +(db(peak) - db(Math.sqrt(sum / n))).toFixed(1) };
  }
  return out;
}

/** Spectrograms, one strip per sound (0-8 kHz upwards, 60 dB), saved in shots/. */
export async function picture(file, names = Object.keys(SCENES)) {
  const W = 700, H = 90, SIZE = 1024, c = document.createElement('canvas');
  c.width = W; c.height = H * names.length;
  const g = c.getContext('2d'), cos = Float32Array.from({ length: SIZE }, (_, i) => Math.cos((2 * Math.PI * i) / SIZE)), sin = cos.map((_, i) => Math.sin((2 * Math.PI * i) / SIZE));
  for (const [row, name] of names.entries()) {
    const d = (await record(name, SCENES[name] ? 6 : 3)).getChannelData(0), image = g.createImageData(W, H);
    for (let x = 0; x < W; x++) {
      const at = Math.floor((x / W) * (d.length - SIZE));
      for (let y = 0; y < H; y++) {
        const k = Math.round(186 * (1 - y / H)) || 1;
        let a = 0, b = 0;
        for (let i = 0; i < SIZE; i += 2) { const v = d[at + i] * (0.5 - 0.5 * cos[i]), p = (i * k) % SIZE; a += v * cos[p]; b += v * sin[p]; }
        const v = Math.max(0, Math.min(1, (20 * Math.log10(Math.hypot(a, b) / SIZE + 1e-7) + 105) / 65)) * 255;
        image.data.set([v, v * 0.7, 80 + v * 0.3, 255], (y * W + x) * 4);
      }
    }
    g.putImageData(image, 0, row * H);
    g.fillStyle = '#fff'; g.font = '14px sans-serif'; g.fillText(name, 6, row * H + 16);
  }
  const body = await new Promise((r) => { c.toBlob(r); });
  await fetch(`/__shot?name=${file}`, { method: 'POST', body });
}
