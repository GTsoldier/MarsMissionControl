// Sounds that last: wind, storm, wheels and motors, arm, radio. set(levels, t) moves them all to what scene.js heard.
// The thin air of Mars takes the high tones away within a few metres: far things are not only softer, they are duller.
import { brown, grains, hammer, hiss, pink } from './noise.js';

export function createVoices(ctx, out) {
  const start = [];
  const gain = (to, value = 0) => { const g = ctx.createGain(); g.gain.value = value; g.connect(to); return g; };
  const filter = (to, type, frequency, Q = 0.7) => { const f = ctx.createBiquadFilter(); Object.assign(f, { type }); f.frequency.value = frequency; f.Q.value = Q; f.connect(to); return f; };
  const play = (to, buffer, rate = 1) => { const s = ctx.createBufferSource(); s.buffer = buffer; s.loop = true; s.playbackRate.value = rate; s.connect(to); start.push([s, Math.random() * buffer.duration]); return s; };
  const tone = (to, type, frequency, detune = 0) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = frequency; o.detune.value = detune; o.connect(to); start.push([o]); return o; };
  const side = (to, pan) => { const p = ctx.createStereoPanner(); p.pan.value = pan; p.connect(to); return p; };

  // Wind: two different ears, so that it surrounds.
  const air = pink(ctx, 11), rumble = brown(ctx, 9);
  const wind = [-0.8, 0.8].map((pan, i) => { const g = gain(side(out, pan)), f = filter(g, 'bandpass', 230, 0.8); play(f, air, i ? 0.83 : 1); return { g, f }; });
  const whistle = gain(out), whistleTone = filter(whistle, 'bandpass', 620, 14);
  play(whistleTone, air, 0.91);
  // The storm: a deep roar before it comes, then dust drumming on the hull.
  const roar = [-0.7, 0.7].map((pan, i) => { const g = gain(side(out, pan)), f = filter(g, 'lowpass', 140, 0.5); play(f, rumble, i ? 1.13 : 0.9); return { g, f }; });
  const dust = gain(out);
  play(filter(dust, 'bandpass', 2600, 0.5), grains(ctx, 5, 900, 0.0012));

  // The rover: everything passes through the distance.
  const place = side(out, 0), dull = filter(place, 'lowpass', 5000, 0.5), rover = gain(gain(dull, 1.7));
  const motors = gain(rover), box = filter(motors, 'lowpass', 520, 1.2);
  const gears = [-11, -4, 5, 13].map((detune, i) => ({ o: tone(gain(box, 0.22), i % 2 ? 'sawtooth' : 'triangle', 80, detune), k: [1, 1.5, 2, 3.02][i] }));
  const whine = gain(rover), whineTone = tone(whine, 'sine', 700);
  const crunch = gain(rover), crunchTone = filter(filter(crunch, 'lowpass', 2300, 0.5), 'bandpass', 1300, 0.6);
  play(crunchTone, grains(ctx, 7, 260, 0.009));
  const drag = gain(rover), dragTone = filter(drag, 'bandpass', 500, 0.7);
  play(dragTone, air, 1.4);
  const servo = gain(rover);
  const servoTones = [1, 2.01, 3.99].map((k, i) => ({ o: tone(gain(servo, [0.5, 0.22, 0.09][i]), 'triangle', 240 * k), k }));
  const drill = gain(rover);
  play(drill, hammer(ctx, 3, 27));
  tone(filter(gain(drill, 0.16), 'lowpass', 700), 'sawtooth', 118);

  // The radio is in the headphones of mission control: no distance, a narrow band.
  const radio = gain(out), band = filter(radio, 'bandpass', 1500, 0.9);
  play(gain(band, 0.35), hiss(ctx, 4));

  let gust = 0;
  return {
    start(t = 0) { for (const [s, offset] of start) { if (offset === undefined) s.start(t); else s.start(t, offset); } },
    set(l, t, tau = 0.18) {
      const to = (param, value, slow = 1) => param.setTargetAtTime(value, t, tau * slow);
      const calm = Math.sin(t * 0.31) + Math.sin(t * 0.127 + 2) * 0.8 + Math.sin(t * 0.73 + 1) * 0.35; // gusts, never the same twice
      gust = 0.5 + 0.23 * calm;
      const blow = (0.09 + 0.09 * gust) * (1 + 0.8 * l.height - 0.35 * l.night) + l.storm * (0.1 + 0.12 * gust) + l.inside * 0.16;
      wind.forEach(({ g, f }, i) => {
        const swing = Math.sin(t * 0.21 + i * 2.4) * 0.25;
        to(g.gain, blow * (1 + swing), 4);
        to(f.frequency, 190 + 110 * gust + 60 * swing + 180 * l.storm + 160 * l.inside, 4);
      });
      to(whistle.gain, (0.05 + 0.25 * l.storm + 0.3 * l.inside) * gust ** 3, 4);
      to(whistleTone.frequency, 480 + 260 * gust + 120 * l.storm, 6);
      roar.forEach(({ g, f }, i) => { to(g.gain, l.storm ** 1.5 * (0.34 + 0.14 * Math.sin(t * 0.17 + i)) + l.inside * 0.3, 5); to(f.frequency, 110 + 90 * l.storm + 160 * l.inside, 5); });
      to(dust.gain, l.inside ** 2 * (0.1 + 0.12 * gust), 3);

      const { drive } = l, on = Math.min(1, drive * 5), pitch = (52 + 62 * drive) * (1 + 0.35 * l.pace) * (1 - 0.12 * l.load)
        * (1 + 0.018 * Math.sin(t * 2.3) + 0.012 * Math.sin(t * 5.9 + 1)); // the ground is never even
      to(place.pan, l.pan);
      to(rover.gain, l.near);
      to(dull.frequency, 700 + 7500 * Math.exp(-l.distance / 14));
      to(motors.gain, on * (0.15 + 0.1 * l.load + 0.05 * l.slip));
      to(box.frequency, 380 + 260 * drive + 420 * l.load);
      for (const { o, k } of gears) to(o.frequency, pitch * k);
      to(whine.gain, on * 0.011);
      to(whineTone.frequency, pitch * 9.1);
      const rough = drive * (0.45 + 0.75 * l.pace);
      to(crunch.gain, rough * (1 - 0.65 * l.sand) * 0.85);
      to(crunchTone.frequency, 1500 - 700 * l.sand);
      to(drag.gain, rough * (0.05 + 0.16 * l.sand + 0.4 * l.slip));
      to(dragTone.frequency, 620 - 250 * l.sand);
      to(servo.gain, l.servo * 0.13);
      for (const { o, k } of servoTones) to(o.frequency, (228 + 26 * Math.sin(t * 1.9) + 14 * Math.sin(t * 5.3)) * k);
      to(drill.gain, l.drill * 0.5);
      to(radio.gain, l.radio * 0.05, 1.5);
    },
  };
}
