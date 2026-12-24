// Heights as they travel: 16-bit numbers, losslessly packed to half their size by tools/relief.py.

/** Uint16Array of width x height. */
export async function loadRelief(url, width, height) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const packed = response.body.pipeThrough(new DecompressionStream('deflate'));
  const bytes = new Uint8Array(await new Response(packed).arrayBuffer()), n = width * height;
  if (bytes.length !== n * 2) throw new Error(`${url} does not match its description`);
  const out = new Uint16Array(n);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      // The plane through the neighbours, plus what was left out. Wraps around at 65536, as when it was packed.
      const guess = y && x ? out[i - 1] + out[i - width] - out[i - width - 1] : x ? out[i - 1] : y ? out[i - width] : 0;
      out[i] = guess + bytes[i] + bytes[n + i] * 256;
    }
  }
  return out;
}
