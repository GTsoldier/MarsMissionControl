import * as THREE from 'three/webgpu';

/**
 * Loads a picture made of columns x rows square maps as the layers of an array texture (left to right, top to bottom).
 * repeat: the maps tile.
 */
export async function loadAtlas(url, columns, rows, { colorSpace = THREE.NoColorSpace, repeat = false, anisotropy = 4 } = {}) {
  const response = await fetch(url);
  if (!response.ok || !response.headers.get('content-type')?.startsWith('image')) throw new Error(`${url} not found`);
  const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const n = image.width / columns, count = columns * rows, data = new Uint8Array(n * n * 4 * count);
  const context = new OffscreenCanvas(n, n).getContext('2d', { willReadFrequently: true });
  for (let i = 0; i < count; i++) {
    context.drawImage(image, -(i % columns) * n, -Math.floor(i / columns) * n);
    data.set(context.getImageData(0, 0, n, n).data, i * n * n * 4);
  }
  image.close();
  const t = new THREE.DataArrayTexture(data, n, n, count);
  t.colorSpace = colorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}
