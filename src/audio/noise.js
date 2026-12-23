// Raw material of every sound: noises and short recordings made up at the start, no files to download.
const RATE = 44100;

/** A loop without a seam: the tail is melted into the head. draw(i) gives the next sample. */
function loop(ctx, seconds, draw, peak = 0.9) {
  const n = Math.round(seconds * RATE), melt = Math.round(Math.min(0.25, seconds / 4) * RATE), raw = new Float32Array(n + melt);
  for (let i = 0; i < raw.length; i++) raw[i] = draw(i);
  const buffer = ctx.createBuffer(1, n, RATE), out = buffer.getChannelData(0);
  let top = 0;
  for (let i = 0; i < n; i++) {
    const k = i < melt ? i / melt : 1;
    out[i] = raw[i] * Math.sqrt(k) + (i < melt ? raw[n + i] * Math.sqrt(1 - k) : 0);
    top = Math.max(top, Math.abs(out[i]));
  }
  for (let i = 0; i < n; i++) out[i] *= peak / top;
  return buffer;
}

const white = () => Math.random() * 2 - 1;

export function pink(ctx, seconds) {
  let a = 0, b = 0, c = 0;
  return loop(ctx, seconds, () => {
    const w = white();
    a = 0.99765 * a + w * 0.099; b = 0.963 * b + w * 0.2965; c = 0.57 * c + w * 1.0527;
    return a + b + c + w * 0.1848;
  });
}

export function brown(ctx, seconds) {
  let y = 0;
  return loop(ctx, seconds, () => (y = y * 0.998 + white() * 0.02));
}

export const hiss = (ctx, seconds) => loop(ctx, seconds, white);

/** Grit under a wheel, or dust on the hull: single grains, rate per second, each ringing for a moment. */
export function grains(ctx, seconds, rate, decay) {
  let level = 0, k = Math.exp(-1 / (decay * RATE));
  return loop(ctx, seconds, () => {
    if (Math.random() < rate / RATE) level = Math.max(level, Math.random() ** 3);
    level *= k;
    return white() * level;
  });
}

/** The percussive drill: blows on rock, never quite equal, over the crumbling between them. */
export function hammer(ctx, seconds, blows) {
  const period = RATE / blows;
  let next = 0, since = 1e9, force = 0, low = 0;
  return loop(ctx, seconds, (i) => {
    if (i >= next) { next += period * (0.97 + Math.random() * 0.06); since = 0; force = 0.7 + Math.random() * 0.3; }
    const t = since++ / RATE, w = white();
    low += (w - low) * 0.12;
    const thump = Math.sin(2 * Math.PI * 92 * t) * Math.exp(-t * 60), ring = Math.sin(2 * Math.PI * 1130 * t) * Math.exp(-t * 170) * 0.22;
    return force * (thump + ring + w * Math.exp(-t * 230) * 0.6) + low * 0.12;
  });
}
