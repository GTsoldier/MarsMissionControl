// Dev only: a silent H.264 film, picture by picture. new Film(width, height, fps); await film.add(canvas) right after drawing; await film.blob().
const text = (s) => [...s].map((c) => c.charCodeAt(0));
const u16 = (...v) => v.flatMap((n) => [(n >> 8) & 255, n & 255]);
const u32 = (...v) => v.flatMap((n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const box = (name, ...parts) => { const body = parts.flat(); return [...u32(body.length + 8), ...text(name), ...body]; };
const zeros = (n) => new Array(n).fill(0);
const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);

export class Film {
  constructor(width, height, fps, bitrate = 45e6) {
    Object.assign(this, { width, height, fps, chunks: [], sizes: [], keys: [], count: 0, failed: null });
    this.encoder = new VideoEncoder({
      output: (chunk, meta) => {
        if (meta?.decoderConfig?.description) this.avcC = [...new Uint8Array(meta.decoderConfig.description.slice?.(0) ?? meta.decoderConfig.description)];
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        this.chunks.push(data);
        this.sizes.push(data.length);
        if (chunk.type === 'key') this.keys.push(this.sizes.length);
      },
      error: (e) => { this.failed = e; },
    });
    this.encoder.configure({ codec: 'avc1.64002a', width, height, bitrate, framerate: fps, avc: { format: 'avc' }, latencyMode: 'quality' });
  }

  async add(canvas) {
    const frame = new VideoFrame(canvas, { timestamp: Math.round((this.count * 1e6) / this.fps), duration: Math.round(1e6 / this.fps), alpha: 'discard' });
    this.encoder.encode(frame, { keyFrame: this.count++ % this.fps === 0 });
    frame.close();
    while (this.encoder.encodeQueueSize > 4 && !this.failed) await new Promise((r) => { this.encoder.addEventListener('dequeue', r, { once: true }); });
    if (this.failed) throw this.failed;
  }

  async blob() {
    await this.encoder.flush();
    this.encoder.close();
    const { width, height, fps, sizes, keys, avcC } = this, n = sizes.length, scale = fps * 1000, length = n * 1000;
    const head = box('ftyp', text('isom'), u32(512), text('isomiso2avc1mp41'));
    const avc1 = box('avc1', zeros(6), u16(1), zeros(16), u16(width, height), u32(0x480000, 0x480000, 0), u16(1), zeros(32), u16(24, 0xffff),
      box('avcC', avcC), box('colr', text('nclx'), u16(1, 1, 1), [0]));
    const table = box('stbl', box('stsd', u32(0, 1), avc1), box('stts', u32(0, 1, n, 1000)), box('stss', u32(0, keys.length, ...keys)),
      box('stsc', u32(0, 1, 1, n, 1)), box('stsz', u32(0, 0, n, ...sizes)), box('stco', u32(0, 1, head.length + 8)));
    const media = box('mdia', box('mdhd', u32(0, 0, 0, scale, length), u16(0x55c4, 0)), box('hdlr', u32(0, 0), text('vide'), zeros(12), text('video'), [0]),
      box('minf', box('vmhd', u32(1), zeros(8)), box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))), table));
    const moov = box('moov', box('mvhd', u32(0, 0, 0, scale, length, 0x10000), u16(0x100, 0), zeros(8), MATRIX, zeros(24), u32(2)),
      box('trak', box('tkhd', u32(3, 0, 0, 1, 0, length), zeros(8), u16(0, 0, 0, 0), MATRIX, u32(width * 65536, height * 65536)), media));
    const total = sizes.reduce((a, b) => a + b, 0);
    return new Blob([new Uint8Array(head), new Uint8Array([...u32(total + 8), ...text('mdat')]), ...this.chunks, new Uint8Array(moov)], { type: 'video/mp4' });
  }
}
