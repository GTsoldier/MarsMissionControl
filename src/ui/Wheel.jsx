// At the wheel: the instruments of the drive, the way to the target, and what the rover can do besides driving.
import { useEffect, useRef } from 'react';
import { armStops, reachRock } from '../sim/arm.js';
import { clockText } from '../sim/sol.js';
import { MEMORY, PHOTOS, SAFE_LEVEL, level, nextPass, stored } from '../sim/systems.js';
import { commandName, meters, num } from './format.js';
import { ACTIVITIES, TimeScale } from './Cards.jsx';
import { Rows } from './Planner.jsx';

const toneOf = (v, warn, bad) => (v > bad ? 'bad' : v > warn ? 'warn' : '');

/** What the driver should know now: [text, tone]. */
function advice({ sequencer: q, sim, systems }) {
  const s = sim.state;
  if (q.current) return [ACTIVITIES[q.activity] ?? commandName(q.current), ''];
  if (sim.stuckFor > 8) return ['The wheels are spinning: back out slowly', 'bad'];
  if (Math.abs(s.roll) > 24) return ['About to roll over: turn downhill', 'bad'];
  if (level(systems) < SAFE_LEVEL) return ['Battery low: stop and rest', 'bad'];
  if (q.activity === 'heat') return ['Warming up the motors', ''];
  if (Math.abs(s.roll) > 17) return ['Steep side slope', 'warn'];
  if (q.slip > 0.4) return ['Soft sand: the wheels are slipping', 'warn'];
  if (s.sand > 0.75) return ['Dark sand under the wheels', 'warn'];
  return [q.activity === 'move' ? 'Driving' : 'Ready', ''];
}

export function Wheel({ mission, session }) {
  const { sequencer: q, systems, sim } = mission, s = sim.state, charge = level(systems), [text, tone] = advice(mission), { evening } = q;
  return (
    <section className="run panel">
      <h2 className={tone}>{text}</h2>
      <Rows rows={[
        ['Battery', `${num(charge * 100)}%`, charge < SAFE_LEVEL ? 'bad' : charge < 0.4 ? 'warn' : ''],
        ['At 17:00 if you stop now', `${num(evening * 100)}%`, evening < SAFE_LEVEL ? 'bad' : evening < SAFE_LEVEL + 0.08 ? 'warn' : ''],
        ['Driven today', meters(q.travelled)],
        ['Side slope', `${num(Math.abs(s.roll))}°`, toneOf(Math.abs(s.roll), 17, 24)],
        ['Slip', `${num(q.slip * 100)}%`, toneOf(q.slip, 0.4, 0.8)],
        systems.wear > 0.005 && ['Wheel wear', `${num(systems.wear * 100)}%`, toneOf(systems.wear, 0.1, 0.3)],
      ].filter(Boolean)} />
      <span className="caption">Time <kbd>+</kbd> <kbd>−</kbd></span>
      <TimeScale session={session} />
      <span className="caption">WASD moves <kbd>G</kbd></span>
      <div className="segments">
        <button className={session.free.steering ? 'on' : ''} onClick={() => session.steer(true)}>Rover</button>
        <button className={session.free.steering ? '' : 'on'} onClick={() => session.steer(false)}>Camera</button>
      </div>
      <button className={session.hazardsAhead ? 'on' : ''} onClick={() => session.toggleHazards()}>Hazards from photos <kbd>M</kbd></button>
    </section>
  );
}

/** Points at the target, as seen from the camera. */
function Compass({ mission, session }) {
  const arrow = useRef(null);
  useEffect(() => {
    let id;
    const turn = () => {
      const { goal, sim: { at } } = mission, { yaw } = session.explorer.now, bearing = Math.atan2(goal.x - at.x, goal.z - at.z);
      if (arrow.current) arrow.current.style.transform = `rotate(${Math.PI + yaw - bearing}rad)`;
      id = requestAnimationFrame(turn);
    };
    turn();
    return () => cancelAnimationFrame(id);
  }, [mission, session]);
  return <span className="compass" aria-hidden="true"><svg ref={arrow} viewBox="-12 -12 24 24"><path d="M0-9 6.5 7 0 3.6-6.5 7Z" /></svg></span>;
}

/** The objective, one step after the other. */
function stepsOf({ def, objective: p }) {
  const steps = [[def.sample ? 'Park next to the boulder' : def.photo ? 'Reach the boulder' : def.endless ? 'Reach the boulder' : 'Reach the top of the ridge', p.there]];
  if (def.photo) steps.push(['Take a panorama', p.have], ['Send it to Earth', p.sent]);
  if (def.sample) steps.push(['Take the sample', p.have], ['Send the data', p.sent]);
  return steps;
}

const REASONS = { reach: 'Park with the rock in front, less than 2 m away', slope: 'Too steep here for the arm', memory: 'Memory full: send data first', again: 'Already collected' };

export function Dashboard({ mission, session }) {
  const { sequencer: q, systems, sim, target, storm } = mission, busy = !!q.current, pass = nextPass(systems), aboard = stored(systems), steps = stepsOf(mission);
  const at = steps.findIndex(([, done]) => !done), finished = at < 0, { position: p, heading, tilt } = sim.state;
  const room = (kind) => aboard + PHOTOS[kind].size <= MEMORY;
  const arm = target && !busy ? armStops(reachRock(mission.rocks, target, p.x, p.z, heading), tilt, systems) : null;
  const idle = busy || sim.rolled;
  return (
    <section className="dash panel">
      <Compass mission={mission} session={session} />
      <div className="aim"><b>{meters(mission.goalDistance)}</b><span>to the target</span></div>
      <ol className="steps">{steps.map(([text, done], i) => <li key={text} className={done ? 'done' : i === at ? 'on' : ''}>{text}</li>)}</ol>
      <span className="gap" />
      <div className="actions">
        <button disabled={idle || !room('navcam')} title={`${PHOTOS.navcam.size} Mbit, ${PHOTOS.navcam.minutes} minutes`} onClick={() => mission.order({ type: 'photo', kind: 'navcam' })}>Navcam</button>
        <button className={steps[at]?.[0] === 'Take a panorama' ? 'primary' : ''} disabled={idle || !room('panorama')} title={`${PHOTOS.panorama.size} Mbit, ${PHOTOS.panorama.minutes} minutes`} onClick={() => mission.order({ type: 'photo', kind: 'panorama' })}>Panorama</button>
        {target && <button className={!arm && !systems.sampled ? 'primary' : ''} disabled={idle || !!arm} title={arm ? REASONS[arm] : 'Drill the rock: 90 minutes'} onClick={() => mission.order({ type: 'sample' })}>Sample</button>}
        <button className={aboard > 0 && ['Send it to Earth', 'Send the data'].includes(steps[at]?.[0]) ? 'primary' : ''} disabled={idle || !pass || !aboard} title={pass ? 'Sleeps until the orbiter passes, then sends everything' : 'No more orbiters today'} onClick={() => mission.order({ type: 'relay' })}>
          Send data{pass ? <i> {pass.name} {clockText(pass.start)}</i> : ''}
        </button>
        <button disabled={idle} title="The rover sleeps and the battery recharges" onClick={() => mission.order({ type: 'wait', minutes: 60 })}>Rest 1 h</button>
        <button className={finished ? 'primary' : ''} disabled={busy} onClick={() => mission.endSol()}>End the sol</button>
      </div>
      {storm && <span className="hint storm">Storm <b className={mission.sol >= mission.def.sols ? 'bad' : mission.sol > 1 ? 'warn' : ''}>{num(storm.distance / 1000, storm.distance < 10000 ? 1 : 0)} km</b></span>}
    </section>
  );
}
