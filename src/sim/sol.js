// The Martian day: where the sun is, how cold it gets, when the orbiters pass. Hours are local solar time, 24 to a sol
// (a "Mars hour" is 2.7% longer than ours: ignored). No rendering code: the shadow worker runs this too.
export const DAY_START = 8; // the rover wakes up and reads the commands
export const DAY_END = 17; // it goes to sleep; the light is that of the opening shot
const RAD = Math.PI / 180;

// Licence (docs/GAME-DESIGN.md: low sun in normal play). At Jezero in northern summer the sun rises NE, sets NW and
// climbs almost overhead; this path keeps those directions but culminates at 48 degrees.
const LAT = -15 * RAD, DECLINATION = 27 * RAD;

/** Unit vector toward the sun (x east, y up, z south) and its elevation in degrees. */
export function sunAt(hour) {
  const h = ((hour - 12) * 15) * RAD; // positive in the afternoon
  const y = Math.sin(LAT) * Math.sin(DECLINATION) + Math.cos(LAT) * Math.cos(DECLINATION) * Math.cos(h);
  const north = Math.cos(LAT) * Math.sin(DECLINATION) - Math.sin(LAT) * Math.cos(DECLINATION) * Math.cos(h);
  const east = -Math.cos(DECLINATION) * Math.sin(h);
  return { x: east, y, z: -north, elevation: Math.asin(y) / RAD };
}

/** Rotation (radians, about SKY_AXIS) that carries the sky of this hour back to the sky of noon. */
export const skyTurn = (hour) => (hour - 12) * 15 * RAD;
export const SKY_AXIS = { x: 0, y: Math.sin(LAT), z: -Math.cos(LAT) };

/** Air temperature in Celsius: coldest at 6, warmest at 14. */
export function airTemperature(hour) {
  const h = (((hour - 6) % 24) + 24) % 24;
  const t = h < 8 ? (1 - Math.cos((h / 8) * Math.PI)) / 2 : (1 + Math.cos(((h - 8) / 16) * Math.PI)) / 2;
  return -82 + 58 * t;
}

const noise = (n) => { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); };

/** The two relay passes of a sol. capacity in Mbit. Times shift from sol to sol. */
export function passesOf(sol) {
  const at = (from, spread, minutes, capacity, name, salt) => {
    const start = Math.round((from + spread * noise(sol + salt)) * 12) / 12; // on the 5 minutes
    return { name, start, end: start + minutes / 60, capacity };
  };
  return [at(10.25, 1.75, 20, 160, 'TGO', 3.1), at(14.25, 1.5, 25, 320, 'MRO', 7.7)];
}

export const clockText = (hour) => {
  const m = Math.floor(((((hour % 24) + 24) % 24) + 1e-6) * 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
