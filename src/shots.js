// Each shot = sun position + camera + grading. Tuned as "film stills", not debug views.
// sun: [elevation, azimuth] degrees; cam and target in metres relative to the rover; haze: 1 = normal dust.
export const SHOTS = {
  hero: { sun: [6, 18], exposure: 1.0, haze: 1.0, cam: [-6.4, 0.9, 7.6], target: [0.4, 1.5, 0], fov: 32 },
  dusk: { sun: [4.4, 345], exposure: 1.2, haze: 1.2, cam: [5.0, 0.7, 9.0], target: [-0.4, 1.9, -3], fov: 36 },
  day: { sun: [38, 140], exposure: 0.85, haze: 0.9, cam: [-11, 4.2, 12], target: [0, 0.9, 0], fov: 40 },
  orbit: { sun: [12, 200], exposure: 1.0, haze: 1.0, cam: [-30, 14, 34], target: [0, 1, 0], fov: 45 },
};

// Where to put the rover, per terrain. HiRISE crop (ESP_023524_1985, crater area A): south rim of the crater,
// ~13 m above the floor centre. yaw (degrees, clockwise from above) turns every shot as a whole (camera, sun,
// rover heading, hero rocks) around the rover so the compositions look across the crater.
export const HERO_SPOT = {
  hirise: { x: 120, z: 108, radius: 25, yaw: -77 },
  procedural: { x: 0, z: 0, radius: 30, yaw: 0 },
};

// Hand-placed rocks around the rover: x, z (relative to the rover), size, rotation.
export const HERO_ROCKS = [
  [-3.4, 4.4, 0.3, 0.4], [-4.9, 5.4, 0.2, 1.2], [2.6, 3.9, 0.36, 2.2], [-2.6, 5.9, 0.17, 0.7],
  [4.8, -2.2, 0.7, 1.0], [-6.5, -3.5, 0.9, 2.8],
];

/** A crest near the spot: high ground with a gentle slope, so the rover reads against the sky. */
export function findCrest(field, { x: cx, z: cz, radius }, step = 1.5) {
  let best = { x: cx, z: cz, score: -Infinity };
  for (let x = cx - radius; x <= cx + radius; x += step) {
    for (let z = cz - radius; z <= cz + radius; z += step) {
      const h = field.coarseAt(x, z);
      const gx = field.coarseAt(x + 1.5, z) - field.coarseAt(x - 1.5, z);
      const gz = field.coarseAt(x, z + 1.5) - field.coarseAt(x, z - 1.5);
      const score = h - Math.hypot(gx, gz) * 6 - Math.hypot(x - cx, z - cz) * 0.05;
      if (score > best.score) best = { x, z, score };
    }
  }
  return best;
}
