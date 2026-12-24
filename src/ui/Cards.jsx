// Panels of the other phases: briefing, signal travelling, execution, report, free driving.
import { useState } from 'react';
import { airTemperature, clockText } from '../sim/sol.js';
import { SAFE_LEVEL, level } from '../sim/systems.js';
import { AT_THE_WHEEL, BRIEFINGS, FAILURES, NOTES, WHEEL_FAILURES, commandName, hours, meters, num, orders } from './format.js';
import { HowTo } from './Menu.jsx';
import { FilmRoll } from './Photos.jsx';
import { Rows } from './Planner.jsx';

export function Briefing({ mission, session }) {
  const [help, setHelp] = useState(false), { def } = mission;
  return (
    <>
      <section className="card panel">
        <span className="caption">{def.number ? `Mission ${def.number} · ` : ''}{def.name}</span>
        <h1>{def.endless ? `First target ${meters(mission.goalDistance)} away` : def.goal}</h1>
        {(session.manual ? AT_THE_WHEEL : BRIEFINGS)[mission.id].map((text) => <p key={text}>{text}</p>)}
        {session.remote && <p className="note">Real operations: once your orders leave, you will not see the rover until its data reaches Earth.</p>}
        {def.stars && <ul className="goals">{def.stars.map((s) => <li key={s.text}><b aria-hidden="true">★</b>{s.text}</li>)}</ul>}
        <div className="actions">
          <button className="primary" onClick={() => mission.openPlanning()}>{session.manual ? 'Take the wheel' : 'Prepare the plan'}</button>
          <button onClick={() => setHelp(true)}>How to play</button>
          <button onClick={() => mission.openMenu()}>Menu</button>
        </div>
        {session.canDrive && <div className="actions"><button onClick={() => session.startFree()}>Try driving it first</button></div>}
      </section>
      {help && <HowTo manual={session.manual} onClose={() => setHelp(false)} />}
    </>
  );
}

export function Signal({ mission, session }) {
  const up = mission.phase === 'uplink', p = mission.progress;
  return (
    <section className="signal panel">
      <h2>{up ? 'Commands on their way to Mars' : 'Data coming in from the rover'}</h2>
      <div className={`link ${up ? '' : 'back'}`}>
        <span>Earth</span><div><i style={{ left: `${(up ? p : 1 - p) * 100}%` }} /></div><span>Mars</span>
      </div>
      <p>At the speed of light this takes {Math.floor(mission.delay / 60)} min {mission.delay % 60} s. Here it is over in seconds.</p>
      {up && session.remote && <ol className="orders">{orders(mission).map((text, i) => <li key={mission.commands[i].id}>{text}</li>)}</ol>}
    </section>
  );
}

/** The hours nobody works: the evening after a missed window, and the night. */
export function Resting({ mission }) {
  const { phase, systems, night } = mission, now = level(systems);
  const lost = phase === 'night' && night.sols > 1;
  return (
    <section className="signal panel">
      <span className="caption">{clockText(systems.hour)} · {num(airTemperature(systems.hour))} °C</span>
      <h2>{phase === 'idle' ? 'No commands received: the rover stays put' : lost ? 'Safe mode: a whole sol spent recharging' : 'Night: the rover sleeps and recharges'}</h2>
      <div className="charge"><i style={{ width: `${now * 100}%` }} /></div>
      <p>Battery {num(now * 100)}%{phase === 'night' && <> · it was {num(night.from * 100)}% at sunset</>}</p>
    </section>
  );
}

export const ACTIVITIES = { heat: 'Heating the motors', wait: 'Sleeping and recharging', photo: 'Taking photos', relay: 'Sending data to the orbiter', sample: 'The arm is working on the rock' };

export const TimeScale = ({ session }) => (
  <div className="segments">
    {session.clock.scales.map((s) => <button key={s} className={s === session.clock.scale ? 'on' : ''} onClick={() => session.setTime(s)}>×{s}</button>)}
  </div>
);

/** Real operations: the rover is at work and nobody knows how it is going. Only the clock and the plan are known. */
export function OutOfSight({ mission, session }) {
  const { systems, forecast: f, commands } = mission, { hour } = systems;
  const now = f.results.findIndex((r) => !r.skipped && hour < r.to), next = systems.passes.find((p) => p.end > hour);
  return (
    <section className="run panel">
      <h2>No contact with the rover</h2>
      <p>It is carrying out your orders on its own. You will learn how it went when its data reaches Earth.</p>
      <Rows rows={[
        ['Local time', clockText(hour)],
        ['By the plan', now < 0 ? 'Finished' : commandName(commands[now])],
        ['Plan ends at', clockText(f.finish)],
        ['Next orbiter', next ? `${next.name} ${clockText(next.start)}` : 'None today'],
      ]} />
      <p className="note"><span className="swatch planned" /> The see-through rover stands where the plan expects it to be, not where it is.</p>
      <span className="caption">Speed of time <kbd>+</kbd> <kbd>−</kbd></span>
      <TimeScale session={session} />
    </section>
  );
}

export function Execution({ mission, session }) {
  const q = mission.sequencer, s = mission.sim.state, { systems } = mission, charge = level(systems);
  return (
    <section className="run panel">
      <h2>{q.current ? commandName(q.current) : 'End of commands'}</h2>
      {ACTIVITIES[q.activity] && <p className="note">{ACTIVITIES[q.activity]}</p>}
      <Rows rows={[
        ['Local time', clockText(systems.hour)],
        ['Battery', `${num(charge * 100)}%`, charge < SAFE_LEVEL ? 'bad' : charge < 0.4 ? 'warn' : ''],
        ['Distance', meters(q.travelled)],
        ['Tilt', `${num(s.tilt)}°`, s.tilt > 25 ? 'bad' : s.tilt > 18 ? 'warn' : ''],
        ['Slip', `${num(q.slip * 100)}%`, q.slip > 0.8 ? 'bad' : q.slip > 0.4 ? 'warn' : ''],
      ]} />
      <p className="note">The rover is on its own: you can adjust the plan after the report.</p>
      <TimeScale session={session} />
      <button onClick={() => session.toggleCamera()}>{session.director.on ? 'Follow the rover' : 'Cinematic camera'} <kbd>C</kbd></button>
    </section>
  );
}

/** What comes after a report: another sol, or the end of the mission. */
function Onward({ mission, next }) {
  const { report: r, def } = mission;
  return (
    <div className="actions">
      {r.complete || r.loss
        ? <button className="primary" onClick={() => mission.finish()}>End mission</button>
        : <button className="primary" onClick={() => mission.openPlanning()}>{r.reached && def.endless ? `New target, sol ${next}` : `${r.manual ? 'Drive on' : 'Plan'}, sol ${next}`.replace('Plan, sol', 'Plan sol')}</button>}
    </div>
  );
}

/** The report of a mission with a sample: [title, text], or null when what matters is the drive. */
function sampleNews(mission, r) {
  if (!mission.def.sample || r.lost || (r.failure && !r.drilled)) return null;
  const refused = r.entries.find((e) => e.type === 'sample' && e.note);
  if (r.complete) return ['The sample data is on Earth', `It arrived on sol ${r.sol}, before the storm. ${r.aboard ? 'Some photos were left on board.' : 'Nothing was left on board.'}`];
  if (r.loss === 'storm') return ['The data did not arrive in time', `${r.waiting ? 'The sample is on board, but ' : ''}${r.safe ? 'the next sol is lost to safe mode, and then ' : ''}the storm cuts off communications.`.replace(/^./, (c) => c.toUpperCase())];
  if (r.waiting) return ['Sample collected', 'Its data is still on board, behind the photos taken earlier. Use “Send data” at every pass.'];
  if (refused) return ['The sample failed', `${NOTES[refused.note][0].toUpperCase()}${NOTES[refused.note].slice(1)}. The arm needs the rock less than 2 m away, on nearly level ground.`];
  return r.reached ? ['The rover is next to the rock', `Now the arm can get to work: ${r.manual ? 'use' : 'add'} “Sample”, then “Send data”.`] : null;
}

export function Report({ mission, session }) {
  const r = mission.report;
  if (r.missed) {
    return (
      <section className="card panel">
        <span className="caption">Report · sol {r.sol}</span>
        <h1 className="warn">Window closed, no commands sent</h1>
        <p>The rover stayed put for the whole sol. {r.planned ? 'The plan was ready but never left: press' : 'Press'} “Send to rover” before the countdown runs out. The battery has recharged in the meantime.</p>
        <Onward mission={mission} next={r.sol + 1} />
      </section>
    );
  }
  const next = mission.sol + (r.safe ? 2 : 1);
  const f = r.failure ? (r.manual && WHEEL_FAILURES[r.failure.reason]) || FAILURES[r.failure.reason] : r.reached ? null : r.stuck ? FAILURES.stuck : r.miss > 3 && !r.manual ? FAILURES.astray : null;
  const { def } = mission, news = sampleNews(mission, r), tone = r.lost || r.loss ? 'bad' : news ? (r.complete || r.waiting || !r.entries.some((e) => e.type === 'sample' && e.note) ? 'good' : 'warn') : r.reached ? 'good' : f ? 'warn' : '';
  const title = news ? news[0] : r.complete && def.photo ? 'The panorama has reached Earth' : r.reached ? `Target reached on sol ${r.sol}` : f ? f.title : r.manual ? 'Rover parked for the night' : 'Plan completed';
  const text = news ? news[1] : r.lost ? (def.forgiving ? 'A real mission would end here. In this practice run, the rover goes back to where it was in the morning.' : f.advice)
    : r.complete ? (def.photo ? 'It is the first color panorama of the mission. Objective complete.' : 'The rover is on top, against the sky.')
    : r.waiting ? r.manual ? 'The panorama is still on board: send it when the next orbiter passes.' : 'The panorama is still on board: add “Send data” to the next plan.'
    : r.reached ? (def.endless ? 'The rover is next to the boulder. You can aim for the next one, farther away.' : 'The rover is in the right place. Now take a panorama from here and send it.')
      : `${f ? `${f.advice} ` : ''}The target is ${meters(r.away)} away.`;
  const status = { done: 'done', failed: 'interrupted', pending: 'not run', running: 'interrupted' };
  return (
    <section className="card panel">
      <span className="caption">Report · sol {r.sol}</span>
      <h1 className={tone}>{title}</h1>
      <p>{text}</p>
      <FilmRoll photos={r.received} session={session} />
      {r.safe && <p className="callout">Battery at {num(r.dusk * 100)}% at the end of the day: the rover is in <b>safe mode</b>. Sol {r.sol + 1} is lost to recharging.</p>}
      {r.worn > 0.05 && <p className="callout">The wheels hit sharp rocks: wear is now {num(r.wear * 100)}%. The rover is {num(r.wear * 50)}% slower, for good.</p>}
      <table>
        {!r.manual && <thead><tr><th /><th>Forecast</th><th>Actual</th></tr></thead>}
        <tbody>
          <tr><td>Distance</td>{!r.manual && <td>{meters(r.planned.travelled)}</td>}<td>{meters(r.travelled)}</td></tr>
          <tr><td>Duration</td>{!r.manual && <td>{hours(r.planned.duration)}</td>}<td>{hours(r.duration)}</td></tr>
          <tr><td>Battery at end of sol</td>{!r.manual && <td>{num(r.plannedDusk * 100)}%</td>}<td>{num(r.dusk * 100)}%</td></tr>
          <tr><td>Maximum tilt</td>{!r.manual && <td>{num(r.planned.maxTilt)}°</td>}<td>{num(r.maxTilt)}°</td></tr>
          {(r.worn > 0.005 || r.plannedWear > 0.005) && <tr><td>Wheel wear</td>{!r.manual && <td>{num(r.plannedWear * 100)}%</td>}<td>{num(r.worn * 100)}%</td></tr>}
          <tr><td>Maximum slip</td>{!r.manual && <td>{num(r.planned.maxSlip * 100)}%</td>}<td>{num(r.maxSlip * 100)}%</td></tr>
        </tbody>
      </table>
      <ul className="log">
        {r.entries.map((e, i) => <li key={e.id} className={e.status}><b>{i + 1}</b><span>{commandName(e)}</span><i>{NOTES[e.note] ?? status[e.status]}</i></li>)}
      </ul>
      {r.aboard > 0 && <p className="warn">{def.sample ? 'Files' : 'Photos'} still on board: {r.aboard}.{r.loss || r.complete ? '' : ' The next “Send data” will send them.'}</p>}
      {!r.manual && <p className="note"><span className="swatch planned" /> forecast <span className="swatch driven" /> actual · it stopped {meters(r.miss)} from the expected point</p>}
      <Onward mission={mission} next={next} />
    </section>
  );
}

const STATUS = {
  ok: ['Moving', ''], parked: ['Stopped', ''], warning: ['Caution', 'warn'], danger: ['Rollover risk', 'bad'],
  stuck: ['Stuck in the sand', 'bad'], rolled: ['Rolled over', 'bad'],
};
export function FreeDriving({ session }) {
  const s = session.sim.state, [text, tone] = STATUS[s.status], { steering } = session.free;
  return (
    <section className="run panel">
      <span className="caption">Free driving</span>
      <h2 className={tone}>{text}</h2>
      <Rows rows={[
        ['Tilt', `${num(s.tilt)}°`, s.tilt > 25 ? 'bad' : s.tilt > 18 ? 'warn' : ''],
        ['Slip', `${num(s.slip * 100)}%`, s.slip > 0.8 ? 'bad' : s.slip > 0.4 ? 'warn' : ''],
        ['Wheel sinkage', `${num(s.sink * 100, 1)} cm`, s.sink > 0.12 ? 'bad' : s.sink > 0.06 ? 'warn' : ''],
        ['Actual speed', `${num(s.speed * 3.6, 2)} km/h`],
      ]} />
      <span className="caption">WASD moves <kbd>G</kbd></span>
      <div className="segments">
        <button className={steering ? 'on' : ''} onClick={() => session.steer(true)}>Rover</button>
        <button className={steering ? '' : 'on'} onClick={() => session.steer(false)}>Camera</button>
      </div>
      <span className="caption">Time <kbd>+</kbd> <kbd>−</kbd></span>
      <TimeScale session={session} />
      <button onClick={() => session.free.recover()}>Set upright <kbd>R</kbd></button>
      <button className="primary" onClick={() => session.endFree()}>Back to the mission <kbd>Esc</kbd></button>
      <p className="note">This is only practice: when you leave, the rover goes back to where it was.</p>
    </section>
  );
}
