// Keeps the frame rate on weaker GPUs by lowering the internal resolution, never the scene content.
// Reacts to frame intervals averaged over 60 frames; steps down quickly, steps up slowly and only a few times,
// so it cannot oscillate.
export function createAdaptiveResolution(renderer, { min = 0.55, maxPixelRatio = 2 } = {}) {
  const full = Math.min(window.devicePixelRatio, maxPixelRatio);
  let scale = 1, sum = 0, n = 0, calm = 0, raises = 0, last = 0;

  const apply = (s) => {
    scale = s;
    renderer.setPixelRatio(full * scale);
    sum = 0; n = -10; calm = 0; // skip the frames that pay for the new buffers
  };

  return {
    get scale() { return scale; },
    /** target: pictures per second expected now; 0 = this one says nothing (paused or slowed down on purpose). */
    tick(now, target = 60) {
      const dt = now - last;
      last = now;
      if (!target || dt <= 0 || dt > 250) { n = Math.min(n, 0); sum = 0; return; } // hidden tab or first frame
      if (++n <= 0) return;
      sum += dt;
      if (n < 60) return;
      const fps = (1000 * n) / sum;
      sum = 0; n = 0;
      if (fps < target * 0.9 && scale > min) {
        apply(Math.max(min, scale * Math.min(0.92, Math.sqrt(fps / target))));
      } else if (fps > target * 0.97 && scale < 1 && raises < 3) {
        if (++calm >= 8) { raises++; apply(Math.min(1, scale * 1.1)); }
      } else calm = 0;
    },
  };
}
