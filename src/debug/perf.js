// Frame timing probe for ?perf=1: after a warm-up, samples frame intervals (CPU side, capped by the display
// refresh) and GPU time per frame from WebGPU timestamp queries (renderer created with trackTimestamp).
// Result in window.__perf and the console.
export function createPerfProbe(renderer, { warmup = 60, samples = 180 } = {}) {
  const intervals = [];
  const gpu = [];
  let frame = 0;
  let last = 0;
  let pending = false;

  const stats = (a) => {
    const s = [...a].sort((x, y) => x - y);
    const avg = s.reduce((t, v) => t + v, 0) / Math.max(s.length, 1);
    return { avg: +avg.toFixed(2), p95: +(s[Math.floor(s.length * 0.95)] ?? 0).toFixed(2) };
  };

  return function tick() {
    const now = performance.now();
    frame++;
    if (frame > warmup && intervals.length < samples) {
      intervals.push(now - last);
      if (renderer.backend.trackTimestamp && !pending) {
        pending = true;
        renderer.resolveTimestampsAsync('render').then((ms) => {
          if (typeof ms === 'number' && ms > 0) gpu.push(ms);
          pending = false;
        });
      }
      if (intervals.length === samples) {
        const f = stats(intervals);
        const g = stats(gpu);
        const c = renderer.domElement;
        window.__perf = {
          canvas: `${c.width}x${c.height}`,
          fps: +(1000 / f.avg).toFixed(1),
          frameMs: f,
          gpuMs: gpu.length ? g : 'timestamp queries unavailable',
          gpuSamples: gpu.length,
        };
        console.info('perf', JSON.stringify(window.__perf));
      }
    }
    last = now;
  };
}

/**
 * Back-to-back benchmark that does not depend on requestAnimationFrame (works in a hidden tab):
 * renders n frames, waits for the GPU after each, and reports wall time and GPU time per frame.
 * render: () => void that draws one frame. Exposed as window.__bench when ?perf=1.
 */
export async function benchmark(renderer, render, n = 60) {
  const device = renderer.backend.device;
  for (let i = 0; i < 10; i++) render(); // warm-up: pipelines compiled, caches filled
  if (device) await device.queue.onSubmittedWorkDone();
  const wall = [];
  const gpu = [];
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    render();
    if (device) await device.queue.onSubmittedWorkDone();
    wall.push(performance.now() - t0);
    if (renderer.backend.trackTimestamp) {
      const ms = await renderer.resolveTimestampsAsync('render');
      if (typeof ms === 'number' && ms > 0) gpu.push(ms);
    }
  }
  const avg = (a) => +(a.reduce((t, v) => t + v, 0) / Math.max(a.length, 1)).toFixed(2);
  const p95 = (a) => +([...a].sort((x, y) => x - y)[Math.floor(a.length * 0.95)] ?? 0).toFixed(2);
  const c = renderer.domElement;
  return {
    canvas: `${c.width}x${c.height}`,
    wallMs: { avg: avg(wall), p95: p95(wall) },
    fpsEquivalent: +(1000 / avg(wall)).toFixed(1),
    gpuMs: gpu.length ? { avg: avg(gpu), p95: p95(gpu) } : null,
    // Last frame, all passes (scene, shadow map, post quads).
    triangles: renderer.info.render.triangles,
    drawCalls: renderer.info.render.drawCalls,
  };
}
