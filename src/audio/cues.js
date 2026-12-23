// Short sounds: the desk of mission control (dry clicks, few notes) and things that happen to the rover.
import { hiss } from './noise.js';

export function createCues(ctx, out) {
  const noise = hiss(ctx, 1);
  /** One note: from f to `to` Hz, dying in `dur` seconds. */
  function note(t, f, { to = f, dur = 0.12, level = 0.1, type = 'sine', into = out, attack = 0.004 } = {}) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (to !== f) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + attack);
    g.gain.exponentialRampToValueAtTime(level * 0.001, t + attack + dur);
    o.connect(g).connect(into);
    o.start(t);
    o.stop(t + attack + dur + 0.02);
  }
  /** A burst of noise around f. */
  function tick(t, f, { dur = 0.018, level = 0.2, Q = 1.2, type = 'bandpass' } = {}) {
    const s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise;
    b.type = type; b.frequency.value = f; b.Q.value = Q;
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(level * 0.001, t + dur);
    s.connect(b).connect(g).connect(out);
    s.start(t, Math.random() * 0.8, dur + 0.05);
  }
  const notes = (t, list, gap, options) => list.forEach((f, i) => note(t + i * gap, f, options));

  return {
    click(t) { tick(t, 2400, { level: 0.32 }); note(t, 1250, { dur: 0.02, level: 0.03 }); },
    mark(t) { tick(t, 1900, { level: 0.3 }); note(t + 0.01, 660, { dur: 0.09, level: 0.07 }); note(t + 0.05, 990, { dur: 0.12, level: 0.05 }); },
    unmark(t) { tick(t, 1500, { level: 0.3 }); note(t + 0.01, 620, { to: 440, dur: 0.1, level: 0.06 }); },
    second(t) { note(t, 880, { dur: 0.05, level: 0.06 }); },
    hurry(t) { notes(t, [740, 740], 0.16, { dur: 0.1, level: 0.09 }); },
    /** The plan leaves: one packet of tones per command. */
    send(t, commands = 3) {
      note(t, 330, { to: 660, dur: 0.35, level: 0.09 });
      for (let i = 0; i < commands; i++) for (let k = 0; k < 5; k++) note(t + 0.55 + i * 0.42 + k * 0.055, (i * 7 + k * 3) % 4 > 1 ? 1700 : 1300, { dur: 0.045, level: 0.035, type: 'triangle' });
    },
    /** Data on their way, as they come in. */
    packet(t) { for (let k = 0; k < 6; k++) note(t + k * 0.05, Math.random() > 0.5 ? 1700 : 1300, { dur: 0.04, level: 0.022, type: 'triangle' }); },
    arrived(t) { notes(t, [523, 784], 0.12, { dur: 0.35, level: 0.07 }); },
    shutter(t, near = 1) { tick(t, 3200, { dur: 0.012, level: 0.4 * near }); tick(t + 0.07, 1700, { dur: 0.03, level: 0.35 * near }); },
    /** Metal settling, heard now and then while the wheels turn. */
    clank(t, near = 1) { const f = 420 + Math.random() * 700; note(t, f, { dur: 0.16, level: 0.05 * near, attack: 0.001 }); note(t, f * 2.76, { dur: 0.07, level: 0.03 * near, attack: 0.001 }); tick(t, f * 2, { level: 0.12 * near }); },
    crash(t, near = 1) { note(t, 95, { to: 38, dur: 0.7, level: 0.6 * near }); tick(t, 500, { dur: 0.5, level: 0.8 * near, Q: 0.4 }); for (let i = 1; i < 5; i++) this.clank(t + i * 0.13, near * 2); },
    warn(t) { notes(t, [587, 440], 0.2, { dur: 0.22, level: 0.09, type: 'triangle' }); },
    good(t) { notes(t, [392, 523, 659], 0.13, { dur: 0.6, level: 0.07 }); },
    lost(t) { notes(t, [392, 330, 262], 0.32, { dur: 0.9, level: 0.08 }); },
    star(t, i) { note(t, [523, 659, 988][i] ?? 988, { dur: 1.1, level: 0.09 }); note(t, ([523, 659, 988][i] ?? 988) * 2, { dur: 0.7, level: 0.03 }); },
  };
}
