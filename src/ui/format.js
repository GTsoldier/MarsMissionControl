// Numbers, names of the commands, and the wording of what can go wrong. The texts here are in American English, and are
// translated where they are shown (src/i18n/).
import { decimal, percentSign, t } from '../i18n/index.js';

export const num = (v, digits = 0) => {
  const s = decimal(Math.abs(v).toFixed(digits));
  return v < 0 && /[1-9]/.test(s) ? `−${s}` : s;
};
/** From a fraction: 0.25 is 25%. */
export const percent = (v) => `${num(v * 100)}${percentSign()}`;
export const capital = (s) => s[0].toUpperCase() + s.slice(1);
export const meters = (v) => `${num(v, v < 10 ? 1 : 0)}\u00a0m`;
export const degrees = (rad) => `${num((Math.abs(rad) * 180) / Math.PI)}°`;
/** Rover time: "1 h 05 min", "12 min". */
export const hours = (seconds) => {
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
};
export const countdown = (seconds) => {
  const s = Math.ceil(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const MODES = {
  blind: { name: 'Blind', drive: 'Blind drive', hint: 'Fast. It does not look where it is going: it hits rocks, wears down the wheels, and falls short on sand.' },
  visual: { name: 'Visual', drive: 'Visual drive', hint: 'Half the speed. It corrects for slip and stops before tall rocks and slopes that are too steep.' },
  auto: { name: 'Autonomous', drive: 'Autonomous drive', hint: 'The slowest. It follows the hazard map and steers around what it meets, but it may stop.' },
};

export const PHOTO_NAMES = { navcam: 'Navcam photo', panorama: 'Panorama', hazcam: 'Hazcam', sample: 'Sample data' };
/** Why a command did nothing. */
export const NOTES = { memory: 'memory full, photo lost', nopass: 'no passes left', partial: 'partly sent',
  reach: 'rock out of reach', slope: 'ground too steep', again: 'already collected' };

/** What stopped the rover, and what to do about it. */
export const FAILURES = {
  rock: { title: 'Stopped before a tall rock', advice: 'The cameras saw it in time and the rover is fine. Take a photo and follow the safe route.' },
  tilt: { title: 'Safety stop: slope too steep', advice: 'The rover is fine. Go around the slope with a waypoint to one side.' },
  slip: { title: 'Safety stop: the wheels are slipping', advice: 'Dark sand is soft. Go back and cross on lighter ground.' },
  stuck: { title: 'Stuck in the sand', advice: 'The wheels are spinning. Put a waypoint a few meters behind the rover: it can usually back out.' },
  blocked: { title: 'Blocked by an obstacle', advice: 'Back up a few meters and choose another route, or use autonomous driving.' },
  astray: { title: 'Arrived in the wrong place', advice: 'Blind driving counts wheel turns: where the wheels slip, the rover thinks it has gone farther than it has. On sand, use visual driving.' },
  time: { title: 'The sol ended before the commands did', advice: 'At 17:00 the rover shuts down for the night. Pick up from where it stopped.' },
  power: { title: 'Battery low: commands interrupted', advice: 'Driving and photos use more power than comes in. Shorten the plan, or add a wait to recharge.' },
  rolled: { title: 'Rover rolled over', advice: 'It cannot be set upright from Earth. It tips over on side slopes steeper than 30°.' },
};
export const BRIEFINGS = {
  first: ['The rover has just landed on Mars, and you cannot steer it live: a command takes more than ten minutes to get there. Prepare a plan, send it, and read how it went.', 'The route to the boulder was photographed during the descent. You are allowed to make mistakes here: this is a practice run.'],
  crest: ['From orbit, the straight route looks good. But soft sand and small rocks cannot be seen from up there.', 'You lose if the rover gets stuck, rolls over or enters safe mode.'],
  storm: ['A dust storm is coming from the north. The last orbiter passes at 14:20 on sol 3: after that, no one can receive the data.', 'The arm only works right next to the rock. A long drive and a sample in the same sol drain the battery.', 'You lose if the data does not reach Earth in time, or if the rover gets stuck or rolls over.'],
  explore: ['One boulder after another, farther and farther away, on ground no one has ever seen up close. It ends only if the rover rolls over.'],
};
/** The same missions, for who drives them. */
export const AT_THE_WHEEL = {
  first: ['The rover has just landed on Mars. Drive it to the boulder, take a panorama and send it to Earth.', 'Go around the rocks: sharp ones wear down the wheels. You are allowed to make mistakes here: this is a practice run.'],
  crest: ['The straight way crosses dark, soft sand. Look at the ground ahead and pick your line up to the ridge.', 'You lose if the rover gets stuck, rolls over or enters safe mode: keep an eye on the battery.'],
  storm: ['A dust storm is coming from the north. The last orbiter passes at 14:20 on sol 3: after that, no one can receive the data.', 'Park with the boulder right in front of the rover. A long drive and a sample in the same sol drain the battery.', 'You lose if the data does not reach Earth in time, or if the rover gets stuck or rolls over.'],
  explore: ['One boulder after another, farther and farther away. Pick your own way there. It ends only if the rover rolls over.'],
};
/** Failures that read differently at the wheel. */
export const WHEEL_FAILURES = {
  power: { title: 'Battery empty: the rover stopped', advice: 'Driving uses more power than comes in. Stop earlier, or rest to recharge.' },
  time: { title: 'The sol is over', advice: 'At 17:00 the rover shuts down for the night. Pick up from where it stopped.' },
  stuck: { title: 'Stuck in the sand', advice: 'The wheels dug themselves in. On dark sand, back out as soon as they start to slip.' },
};
/** Why a mission is lost. */
export const LOSSES = {
  rolled: { title: 'Rover rolled over: mission lost', advice: 'It tips over on side slopes steeper than 30°, and it cannot be set upright from Earth.' },
  stuck: { title: 'Rover stuck in the sand: mission lost', advice: 'Dark sand is a trap: photograph it first, then go around it.' },
  safe: { title: 'Safe mode: mission lost', advice: 'The battery ran too low. Split the drive into shorter legs and let the rover rest.' },
  storm: { title: 'The storm got here before the data did', advice: 'The sample only counts once its data is on Earth. Reach the boulder on the first sol, collect the sample on the second morning, and keep the memory free.' },
  late: { title: 'Out of sols', advice: 'The rover did not arrive in time. It takes about 80 m per sol: use every window.' },
};
export const FORECAST_PROBLEMS = {
  rock: 'Tall rock in the way: it will stop there',
  tilt: 'Slope too steep: it will stop for safety', slip: 'Soft sand: it will stop for safety', stuck: 'It may get stuck in the sand',
  time: 'It will not finish by 17:00', power: 'Battery empty before the end', blocked: 'No way through found', rolled: 'It may roll over',
};
export const commandName = (c) => {
  if (c.type === 'drive') return t(MODES[c.mode].drive);
  if (c.type === 'turn') return t(c.angle > 0 ? 'Turn {angle} left' : 'Turn {angle} right', { angle: degrees(c.angle) });
  if (c.type === 'photo') return t(PHOTO_NAMES[c.kind]);
  if (c.type === 'relay') return t('Send data');
  if (c.type === 'sample') return t('Sample');
  return t('Wait {time}', { time: hours(c.minutes * 60) });
};
/** The commands as they are read out before they leave: distances, and bearings clockwise from north. */
export const orders = ({ commands, forecast: { path } }) => commands.map((c, i) => {
  if (c.type === 'relay') return t('Send data on the next orbiter pass');
  if (c.type === 'sample') return t('Drill the rock and collect a sample');
  if (c.type !== 'drive') return commandName(c);
  const before = commands.findLast((k, j) => j < i && k.type === 'drive') ?? path[0], dx = c.x - before.x, dz = c.z - before.z; // north is -z
  const bearing = Math.round((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
  return `${commandName(c)}, ${meters(Math.hypot(dx, dz))}, ${t('bearing {angle}', { angle: `${String(bearing).padStart(3, '0')}°` })}`;
});
