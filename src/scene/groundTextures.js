// GPU copies of the field: heights, slopes, surface classes, detail tiles and relief shadows.
import * as THREE from 'three/webgpu';
import { createMicroTile } from './detail.js';

const nativeHalf = typeof Float16Array !== 'undefined';

/** Half floats, as the Uint16Array three.js expects. */
export function toHalf(src) {
  if (nativeHalf) return new Uint16Array(new Float16Array(src).buffer);
  const out = new Uint16Array(src.length);
  for (let i = 0; i < src.length; i++) out[i] = THREE.DataUtils.toHalfFloat(src[i]);
  return out;
}

function dataTexture(data, n, format, type, { mips = false, repeat = false, linear = true } = {}) {
  const t = new THREE.DataTexture(data, n, n, format, type);
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.magFilter = linear ? THREE.LinearFilter : THREE.NearestFilter;
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : t.magFilter;
  t.generateMipmaps = mips;
  if (mips) t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Slopes (dh/dx, dh/dz) instead of normals: they average correctly in mipmaps and simply add up across scales. */
function slopeTexture({ data, n, res }) {
  const g = new Float32Array(n * n * 2);
  for (let j = 0; j < n; j++) {
    const j0 = Math.max(j - 1, 0), j1 = Math.min(j + 1, n - 1);
    for (let i = 0; i < n; i++) {
      const i0 = Math.max(i - 1, 0), i1 = Math.min(i + 1, n - 1);
      const k = (j * n + i) * 2;
      g[k] = (data[j * n + i1] - data[j * n + i0]) / ((i1 - i0) * res);
      g[k + 1] = (data[j1 * n + i] - data[j0 * n + i]) / ((j1 - j0) * res);
    }
  }
  return dataTexture(toHalf(g), n, THREE.RGFormat, THREE.HalfFloatType, { mips: true });
}

export function createGroundTextures(field) {
  const { base, region, far } = field.layers;
  const height = (l) => dataTexture(l.data, l.n, THREE.RedFormat, THREE.FloatType, { linear: false });

  const { sand, rocky, cavity } = field.surface;
  const cls = new Uint8Array(base.n * base.n * 4);
  for (let i = 0; i < sand.data.length; i++) {
    cls[i * 4] = sand.data[i] * 255;
    cls[i * 4 + 1] = rocky.data[i] * 255;
    cls[i * 4 + 2] = cavity.data[i] * 127 + 128;
    cls[i * 4 + 3] = 255;
  }

  const { detail } = field;
  const disp = new Float32Array(detail.n * detail.n * 2);
  for (let i = 0; i < detail.undulation.length; i++) {
    disp[i * 2] = detail.undulation[i];
    disp[i * 2 + 1] = detail.ripples[i];
  }
  const micro = createMicroTile();
  const tile = { mips: true, repeat: true };
  return {
    height: { base: height(base), region: height(region), far: height(far) },
    slope: { base: slopeTexture(base), region: slopeTexture(region), far: slopeTexture(far) },
    surface: dataTexture(cls, base.n, THREE.RGBAFormat, THREE.UnsignedByteType, { mips: true }),
    detailHeight: dataTexture(toHalf(disp), detail.n, THREE.RGFormat, THREE.HalfFloatType, { repeat: true }),
    detailSlope: dataTexture(toHalf(detail.slopes), detail.n, THREE.RGBAFormat, THREE.HalfFloatType, tile),
    micro: dataTexture(toHalf(micro.data), micro.n, THREE.RGBAFormat, THREE.HalfFloatType, tile),
  };
}

/** Lit hours of one layer (sunPath.js): RGBA half = hour lit, hour in shadow, speed of the shadow top, ground height. */
export function sunPathTexture(layer, { rise, set, rate }) {
  const a = new Float32Array(rise.length * 4);
  for (let i = 0; i < rise.length; i++) {
    a[i * 4] = rise[i];
    a[i * 4 + 1] = set[i];
    a[i * 4 + 2] = Math.min(rate[i], 2000);
    a[i * 4 + 3] = layer.data[i];
  }
  return dataTexture(toHalf(a), layer.n, THREE.RGBAFormat, THREE.HalfFloatType);
}

/** Relief shadow of one layer: RGBA half = umbra height, penumbra height, ground height, 1. */
export function shadowTexture(layer, { umbra, penumbra }) {
  const a = new Float32Array(umbra.length * 4);
  for (let i = 0; i < umbra.length; i++) {
    a[i * 4] = umbra[i];
    a[i * 4 + 1] = penumbra[i];
    a[i * 4 + 2] = layer.data[i];
    a[i * 4 + 3] = 1;
  }
  return dataTexture(toHalf(a), layer.n, THREE.RGBAFormat, THREE.HalfFloatType);
}
