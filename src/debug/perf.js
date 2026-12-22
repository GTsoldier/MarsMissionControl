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
  const loop = renderer.getAnimationLoop();
  await renderer.setAnimationLoop(null); // the page's own frames would mix into the counters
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
  // Cross-check that does not rely on timestamp queries: many frames queued back to back, one wait at the end.
  let cpu = 0;
  const t1 = performance.now();
  for (let i = 0; i < n * 2; i++) { const c0 = performance.now(); render(); cpu += performance.now() - c0; }
  if (device) await device.queue.onSubmittedWorkDone();
  const throughputMs = +((performance.now() - t1) / (n * 2)).toFixed(2);
  renderer.info.reset();
  render();
  const { triangles, drawCalls } = renderer.info.render;
  renderer.setAnimationLoop(loop);
  const avg = (a) => +(a.reduce((t, v) => t + v, 0) / Math.max(a.length, 1)).toFixed(2);
  const p95 = (a) => +([...a].sort((x, y) => x - y)[Math.floor(a.length * 0.95)] ?? 0).toFixed(2);
  const c = renderer.domElement;
  return {
    canvas: `${c.width}x${c.height}`,
    wallMs: { avg: avg(wall), p95: p95(wall) },
    fpsEquivalent: +(1000 / avg(wall)).toFixed(1),
    gpuMs: gpu.length ? { avg: avg(gpu), p95: p95(gpu) } : null,
    throughputMs,
    cpuMs: +(cpu / (n * 2)).toFixed(2),
    // One frame, all passes (scene, shadow map, post quads).
    triangles, drawCalls,
  };
}

/**
 * Map benchmark for closing a terrain stage: spots x altitudes, n frames each, GPU time and scene size.
 * spots: { name: [x, z] }; altitudes in metres above ground. Exposed as window.__benchMap when ?perf=1.
 */
export async function benchmarkMap(renderer, render, explorer, spots, altitudes = [2, 50, 300], n = 20) {
  const rows = [];
  for (const [name, [x, z]] of Object.entries(spots)) {
    for (const altitude of altitudes) {
      const pitch = altitude < 10 ? 0.12 : altitude < 100 ? 0.4 : 0.75;
      explorer.set({ x, z, lift: 0, yaw: 0.8, pitch, dist: altitude / Math.sin(pitch) });
      const r = await benchmark(renderer, render, n);
      rows.push({
        name, altitude, camera: Math.round(explorer.altitude), gpu: r.gpuMs?.avg, p95: r.gpuMs?.p95, throughput: r.throughputMs, cpu: r.cpuMs,
        Mtri: +(r.triangles / 1e6).toFixed(2), calls: r.drawCalls,
      });
    }
  }
  return rows;
}
