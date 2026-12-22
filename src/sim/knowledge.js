// What mission control knows about the ground. Everywhere: the orbital map (1 m relief, rocks wider than a metre).
// Around the places the rover has been: every rock and the softness of the sand. In tappa 5 photographs will extend it.
const CELL = 2; // metres
export const ORBITAL_ROCK = 0.5; // smallest rock radius visible from orbit, metres

export class Knowledge {
  constructor(size) {
    this.n = Math.ceil(size / CELL);
    this.half = size / 2;
    this.cells = new Uint8Array(this.n * this.n);
  }

  reveal(x, z, radius) {
    const c = (v) => Math.floor((v + this.half) / CELL);
    for (let j = c(z - radius); j <= c(z + radius); j++) {
      for (let i = c(x - radius); i <= c(x + radius); i++) {
        if (i < 0 || j < 0 || i >= this.n || j >= this.n) continue;
        const px = (i + 0.5) * CELL - this.half, pz = (j + 0.5) * CELL - this.half;
        if (Math.hypot(px - x, pz - z) <= radius) this.cells[j * this.n + i] = 1;
      }
    }
  }

  known(x, z) {
    const i = Math.floor((x + this.half) / CELL), j = Math.floor((z + this.half) / CELL);
    return i >= 0 && j >= 0 && i < this.n && j < this.n && this.cells[j * this.n + i] === 1;
  }

  sees(rock) { return rock.size >= ORBITAL_ROCK || this.known(rock.x, rock.z); }
}
