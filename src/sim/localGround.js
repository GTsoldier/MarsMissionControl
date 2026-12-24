// What the wheels stand on: terrain plus rocks, as heights on a fine grid that follows the rover. Nodes are computed
// the first time a wheel comes near them and reused afterwards.
import RAPIER from '@dimforge/rapier3d-compat';

const STEP = 0.04; // metres between nodes
const N = 512; // power of two; the grid wraps around every N * STEP = 20 m
const PATCH_CELL = 0.25, PATCH_CELLS = 56; // collider under the chassis: 14 m square
const ROCK_RADIUS = 9;

export class LocalGround {
  constructor(world, field, rocks, groups) {
    Object.assign(this, { world, field, rocks, groups });
    this.h = new Float32Array(N * N);
    this.rock = new Uint8Array(N * N);
    this.kx = new Int32Array(N * N).fill(1 << 30);
    this.kz = new Int32Array(N * N);
    this.colliders = new Map(); // rock -> { solid: convex, for the chassis; shape: as drawn, for the wheels }
    this.patch = null;
    this.centre = null;
    this.down = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  }

  /** Keep colliders around (x, z). Call every step; works only when the rover has moved a couple of metres. */
  follow(x, z) {
    if (this.centre && Math.hypot(x - this.centre.x, z - this.centre.z) < 2.5) return;
    this.centre = { x, z };
    const near = new Set(this.rocks ? this.rocks.userData.near(x, z, ROCK_RADIUS) : []);
    for (const [rock, c] of this.colliders) {
      if (!near.has(rock)) { this.world.removeCollider(c.solid, false); this.world.removeCollider(c.shape, false); this.colliders.delete(rock); }
    }
    for (const rock of near) {
      if (this.colliders.has(rock)) continue;
      const desc = RAPIER.ColliderDesc.convexHull(this.rocks.userData.hull(rock));
      if (!desc) continue;
      const [qx, qy, qz, qw] = rock.q, { vertices, triangles } = this.rocks.userData.mesh(rock);
      const [solid, shape] = [desc.setFriction(0.7).setCollisionGroups(this.groups), RAPIER.ColliderDesc.trimesh(vertices, triangles).setCollisionGroups(0)]
        .map((d) => this.world.createCollider(d.setTranslation(rock.x, rock.y, rock.z).setRotation({ x: qx, y: qy, z: qz, w: qw })));
      this.colliders.set(rock, { solid, shape });
    }

    // Terrain under the chassis. Rapier stores heights column by column: rows along z, columns along x.
    const n = PATCH_CELLS + 1, size = PATCH_CELL * PATCH_CELLS;
    const cx = Math.round(x / PATCH_CELL) * PATCH_CELL, cz = Math.round(z / PATCH_CELL) * PATCH_CELL;
    const heights = new Float32Array(n * n);
    for (let col = 0; col < n; col++) {
      for (let row = 0; row < n; row++) {
        heights[col * n + row] = this.field.heightAt(cx + col * PATCH_CELL - size / 2, cz + row * PATCH_CELL - size / 2);
      }
    }
    if (this.patch) this.world.removeCollider(this.patch, false);
    this.patch = this.world.createCollider(
      RAPIER.ColliderDesc.heightfield(PATCH_CELLS, PATCH_CELLS, heights, { x: size, y: 1, z: size })
        .setTranslation(cx, 0, cz).setFriction(0.8).setCollisionGroups(this.groups),
    );
  }

  node(ix, iz) {
    const k = (iz & (N - 1)) * N + (ix & (N - 1));
    if (this.kx[k] === ix && this.kz[k] === iz) return k;
    const x = ix * STEP, z = iz * STEP;
    let h = this.field.heightAt(x, z), onRock = 0;
    for (const [rock, { shape }] of this.colliders) {
      const reach = rock.size * 1.7;
      if (Math.abs(rock.x - x) > reach || Math.abs(rock.z - z) > reach) continue;
      const o = this.down.origin;
      o.x = x; o.y = rock.y + reach; o.z = z;
      const t = shape.castRay(this.down, reach * 2, false);
      if (t >= 0 && o.y - t > h) { h = o.y - t; onRock = 1; }
    }
    this.kx[k] = ix; this.kz[k] = iz; this.h[k] = h; this.rock[k] = onRock;
    return k;
  }

  /** Height of ground or rock at (x, z). */
  heightAt(x, z) {
    const fx = x / STEP, fz = z / STEP, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const a = this.h[this.node(i, j)], b = this.h[this.node(i + 1, j)];
    const c = this.h[this.node(i, j + 1)], d = this.h[this.node(i + 1, j + 1)];
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  }

  onRock(x, z) { return this.rock[this.node(Math.round(x / STEP), Math.round(z / STEP))] === 1; }
}
