// What mission control knows about the ground. Everywhere: the orbital map (1 m relief, rocks wider than a metre).
// Where the rover's cameras have looked, and the pictures have reached Earth: every rock, the softness of the sand and
// how dangerous each square metre is.
import { CELL, encode, hazard } from './scan.js';

export const ORBITAL_ROCK = 0.5; // smallest rock radius visible from orbit, metres

export class Knowledge {
  constructor(field, rocks) {
    this.field = field;
    this.rocks = rocks;
    this.half = Math.floor(field.size / 2);
    this.n = (2 * this.half) / CELL;
    this.cells = new Uint8Array(this.n * this.n); // 0 unknown, otherwise 1 + risk * 254
    this.version = 0;
  }

  clear() { this.cells.fill(0); this.version++; }

  index(x, z) {
    const i = Math.floor((x + this.half) / CELL), j = Math.floor((z + this.half) / CELL);
    return i >= 0 && j >= 0 && i < this.n && j < this.n ? j * this.n + i : -1;
  }

  known(x, z) { const k = this.index(x, z); return k >= 0 && this.cells[k] > 0; }

  /** 0 safe .. 1 no go; null where unknown. */
  risk(x, z) { const k = this.index(x, z), v = k >= 0 ? this.cells[k] : 0; return v ? (v - 1) / 254 : null; }

  /** A picture shows the near side of a rock: the ground right around it is enough to know that it is there. */
  sees({ x, z, size }) {
    if (size >= ORBITAL_ROCK || this.known(x, z)) return true;
    const r = size + 0.3;
    return this.known(x + r, z) || this.known(x - r, z) || this.known(x, z + r) || this.known(x, z - r);
  }

  /** Adds what a picture has seen (Scan.finish()). The latest picture wins. */
  merge({ i0, j0, n, cells }) {
    const shift = this.half / CELL;
    for (let j = 0; j < n; j++) {
      const b = j + j0 + shift;
      if (b < 0 || b >= this.n) continue;
      for (let i = 0; i < n; i++) {
        const a = i + i0 + shift;
        if (cells[j * n + i] && a >= 0 && a < this.n) this.cells[b * this.n + a] = cells[j * n + i];
      }
    }
    this.version++;
  }

  /** Ground known without a picture, because the rover stood on it: measured directly. Keeps what is already known. */
  reveal(x, z, radius) {
    const { field } = this, bumps = new Map();
    for (const r of this.rocks ? this.rocks.userData.near(x, z, radius + 1, 0.15) : []) {
      const reach = r.size + CELL / 2;
      for (let b = Math.ceil((r.z - reach) / CELL - 0.5) + 0.5; b * CELL < r.z + reach; b++) {
        for (let a = Math.ceil((r.x - reach) / CELL - 0.5) + 0.5; a * CELL < r.x + reach; a++) {
          const k = this.index(a * CELL, b * CELL);
          if (Math.hypot(a * CELL - r.x, b * CELL - r.z) < reach) bumps.set(k, Math.max(r.top, bumps.get(k) ?? 0));
        }
      }
    }
    for (let pz = Math.floor((z - radius) / CELL) + 0.5; pz * CELL < z + radius; pz++) {
      for (let px = Math.floor((x - radius) / CELL) + 0.5; px * CELL < x + radius; px++) {
        const wx = px * CELL, wz = pz * CELL, k = this.index(wx, wz);
        if (k < 0 || this.cells[k] || Math.hypot(wx - x, wz - z) > radius) continue;
        const gx = (field.heightAt(wx + 1.2, wz) - field.heightAt(wx - 1.2, wz)) / 2.4;
        const gz = (field.heightAt(wx, wz + 1.2) - field.heightAt(wx, wz - 1.2)) / 2.4;
        this.cells[k] = encode(hazard(Math.hypot(gx, gz), bumps.get(k) ?? 0, field.surface.sand.bilinear(wx, wz)));
      }
    }
    this.version++;
  }
}
