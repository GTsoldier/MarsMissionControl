// Panels of the other phases: briefing, signal travelling, execution, report, free driving.
import { useState } from 'react';
import { airTemperature, clockText } from '../sim/sol.js';
import { SAFE_LEVEL, level } from '../sim/systems.js';
import { say, t } from '../i18n/index.js';
import { AT_THE_WHEEL, BRIEFINGS, FAILURES, NOTES, WHEEL_FAILURES, capital, commandName, hours, meters, num, orders, percent } from './format.js';
import { HowTo, missionTitle } from './Menu.jsx';
import { FilmRoll } from './Photos.jsx';
import { Rows } from './Planner.jsx';
import { rich } from './rich.jsx';

export function Briefing({ mission, session }) {
  const [help, setHelp] = useState(false), { def } = mission;
  return (
    <>
      <section className="card panel">
        <span className="caption">{missionTitle(def)}</span>
        <h1>{def.endless ? t('First target {distance} away', { distance: meters(mission.goalDistance) }) : t(def.goal)}</h1>
        {(session.manual ? AT_THE_WHEEL : BRIEFINGS)[mission.id].map((text) => <p key={text}>{t(text)}</p>)}
        {session.remote && <p className="note">{t('Real operations: once your orders leave, you will not see the rover until its data reaches Earth.')}</p>}
        {def.stars && <ul className="goals">{def.stars.map((s) => <li key={s.text}><b aria-hidden="true">★</b>{t(s.text)}</li>)}</ul>}
        <div className="actions">
          <button className="primary" onClick={() => mission.openPlanning()}>{session.manual ? t('Take the wheel') : t('Prepare the plan')}</button>
          <button onClick={() => setHelp(true)}>{t('How to play')}</button>
          <button onClick={() => mission.openMenu()}>{t('Menu')}</button>
        </div>
        {session.canDrive && <div className="actions"><button onClick={() => session.startFree()}>{t('Try driving it first')}</button></div>}
      </section>
      {help && <HowTo manual={session.manual} onClose={() => setHelp(false)} />}
    </>
  );
}

export function Signal({ mission, session }) {
  const up = mission.phase === 'uplink', p = mission.progress;
  return (
    <section className="signal panel">
      <h2>{up ? t('Commands on their way to Mars') : t('Data coming in from the rover')}</h2>
      <div className={`link ${up ? '' : 'back'}`}>
        <span>{t('Earth')}</span><div><i style={{ left: `${(up ? p : 1 - p) * 100}%` }} /></div><span>{t('Mars')}</span>
      </div>
      <p>{t('At the speed of light this takes {min} min {s} s. Here it is over in seconds.', { min: Math.floor(mission.delay / 60), s: mission.delay % 60 })}</p>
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
      <h2>{phase === 'idle' ? t('No commands received: the rover stays put') : lost ? t('Safe mode: a whole sol spent recharging') : t('Night: the rover sleeps and recharges')}</h2>
      <div className="charge"><i style={{ width: `${now * 100}%` }} /></div>
      <p>{t('Battery')} {percent(now)}{phase === 'night' && <> · {t('it was {level} at sunset', { level: percent(night.from) })}</>}</p>
    </section>
  );
}

export const ACTIVITIES = { heat: say('Heating the motors'), wait: say('Sleeping and recharging'), photo: say('Taking photos'), relay: say('Sending data to the orbiter'), sample: say('The arm is working on the rock') };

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
      <h2>{t('No contact with the rover')}</h2>
      <p>{t('It is carrying out your orders on its own. You will learn how it went when its data reaches Earth.')}</p>
      <Rows rows={[
        [t('Local time'), clockText(hour)],
        [t('By the plan'), now < 0 ? t('Finished') : commandName(commands[now])],
        [t('Plan ends at'), clockText(f.finish)],
        [t('Next orbiter'), next ? `${next.name} ${clockText(next.start)}` : t('None today')],
      ]} />
      <p className="note"><span className="swatch planned" /> {t('The see-through rover stands where the plan expects it to be, not where it is.')}</p>
      <span className="caption">{t('Speed of time')} <kbd>+</kbd> <kbd>−</kbd></span>
      <TimeScale session={session} />
    </section>
  );
}

export function Execution({ mission, session }) {
  const q = mission.sequencer, s = mission.sim.state, { systems } = mission, charge = level(systems);
  return (
    <section className="run panel">
      <h2>{q.current ? commandName(q.current) : t('End of commands')}</h2>
      {ACTIVITIES[q.activity] && <p className="note">{t(ACTIVITIES[q.activity])}</p>}
      <Rows rows={[
        [t('Local time'), clockText(systems.hour)],
        [t('Battery'), `${percent(charge)}`, charge < SAFE_LEVEL ? 'bad' : charge < 0.4 ? 'warn' : ''],
        [t('Distance'), meters(q.travelled)],
        [t('Tilt'), `${num(s.tilt)}°`, s.tilt > 25 ? 'bad' : s.tilt > 18 ? 'warn' : ''],
        [t('Slip'), `${percent(q.slip)}`, q.slip > 0.8 ? 'bad' : q.slip > 0.4 ? 'warn' : ''],
      ]} />
      <p className="note">{t('The rover is on its own: you can adjust the plan after the report.')}</p>
      <TimeScale session={session} />
      <button onClick={() => session.toggleCamera()}>{session.director.on ? t('Follow the rover') : t('Cinematic camera')} <kbd>C</kbd></button>
    </section>
  );
}

/** What comes after a report: another sol, or the end of the mission. */
function Onward({ mission, next }) {
  const { report: r, def } = mission;
  return (
    <div className="actions">
      {r.complete || r.loss
        ? <button className="primary" onClick={() => mission.finish()}>{t('End mission')}</button>
        : <button className="primary" onClick={() => mission.openPlanning()}>{t(r.reached && def.endless ? say('New target, sol {n}') : r.manual ? say('Drive on, sol {n}') : say('Plan sol {n}'), { n: next })}</button>}
    </div>
  );
}

/** The report of a mission with a sample: [title, text], or null when what matters is the drive. */
function sampleNews(mission, r) {
  if (!mission.def.sample || r.lost || (r.failure && !r.drilled)) return null;
  const refused = r.entries.find((e) => e.type === 'sample' && e.note);
  if (r.complete) return [t('The sample data is on Earth'), `${t('It arrived on sol {n}, before the storm.', { n: r.sol })} ${r.aboard ? t('Some photos were left on board.') : t('Nothing was left on board.')}`];
  if (r.loss === 'storm') return [t('The data did not arrive in time'), r.waiting
    ? r.safe ? t('The sample is on board, but the next sol is lost to safe mode, and then the storm cuts off communications.') : t('The sample is on board, but the storm cuts off communications.')
    : r.safe ? t('The next sol is lost to safe mode, and then the storm cuts off communications.') : t('The storm cuts off communications.')];
  if (r.waiting) return [t('Sample collected'), t('Its data is still on board, behind the photos taken earlier. Use “Send data” at every pass.')];
  if (refused) return [t('The sample failed'), `${capital(t(NOTES[refused.note]))}. ${t('The arm needs the rock less than 2 m away, on nearly level ground.')}`];
  return r.reached ? [t('The rover is next to the rock'), r.manual ? t('Now the arm can get to work: use “Sample”, then “Send data”.') : t('Now the arm can get to work: add “Sample”, then “Send data”.')] : null;
}

export function Report({ mission, session }) {
  const r = mission.report;
  if (r.missed) {
    return (
      <section className="card panel">
        <span className="caption">{t('Report')} · sol {r.sol}</span>
        <h1 className="warn">{t('Window closed, no commands sent')}</h1>
        <p>{t('The rover stayed put for the whole sol.')} {r.planned ? t('The plan was ready but never left: press “Send to rover” before the countdown runs out.') : t('Press “Send to rover” before the countdown runs out.')} {t('The battery has recharged in the meantime.')}</p>
        <Onward mission={mission} next={r.sol + 1} />
      </section>
    );
  }
  const next = mission.sol + (r.safe ? 2 : 1);
  const f = r.failure ? (r.manual && WHEEL_FAILURES[r.failure.reason]) || FAILURES[r.failure.reason] : r.reached ? null : r.stuck ? FAILURES.stuck : r.miss > 3 && !r.manual ? FAILURES.astray : null;
  const { def } = mission, news = sampleNews(mission, r), tone = r.lost || r.loss ? 'bad' : news ? (r.complete || r.waiting || !r.entries.some((e) => e.type === 'sample' && e.note) ? 'good' : 'warn') : r.reached ? 'good' : f ? 'warn' : '';
  const title = news ? news[0] : r.complete && def.photo ? t('The panorama has reached Earth') : r.reached ? t('Target reached on sol {n}', { n: r.sol }) : f ? t(f.title) : r.manual ? t('Rover parked for the night') : t('Plan completed');
  const text = news ? news[1] : r.lost ? (def.forgiving ? t('A real mission would end here. In this practice run, the rover goes back to where it was in the morning.') : t(f.advice))
    : r.complete ? (def.photo ? t('It is the first color panorama of the mission. Objective complete.') : t('The rover is on top, against the sky.'))
    : r.waiting ? r.manual ? t('The panorama is still on board: send it when the next orbiter passes.') : t('The panorama is still on board: add “Send data” to the next plan.')
    : r.reached ? (def.endless ? t('The rover is next to the boulder. You can aim for the next one, farther away.') : t('The rover is in the right place. Now take a panorama from here and send it.'))
      : `${f ? `${t(f.advice)} ` : ''}${t('The target is {distance} away.', { distance: meters(r.away) })}`;
  const status = { done: t('done'), failed: t('interrupted'), pending: t('not run'), running: t('interrupted') };
  return (
    <section className="card panel">
      <span className="caption">{t('Report')} · sol {r.sol}</span>
      <h1 className={tone}>{title}</h1>
      <p>{text}</p>
      <FilmRoll photos={r.received} session={session} />
      {r.safe && <p className="callout">{rich(t('Battery at {level} at the end of the day: the rover is in <b>safe mode</b>. Sol {n} is lost to recharging.', { level: percent(r.dusk), n: r.sol + 1 }))}</p>}
      {r.worn > 0.05 && <p className="callout">{t('The wheels hit sharp rocks: wear is now {wear}. The rover is {slower} slower, for good.', { wear: percent(r.wear), slower: percent(r.wear / 2) })}</p>}
      <table>
        {!r.manual && <thead><tr><th /><th>{t('Forecast')}</th><th>{t('Actual')}</th></tr></thead>}
        <tbody>
          <tr><td>{t('Distance')}</td>{!r.manual && <td>{meters(r.planned.travelled)}</td>}<td>{meters(r.travelled)}</td></tr>
          <tr><td>{t('Duration')}</td>{!r.manual && <td>{hours(r.planned.duration)}</td>}<td>{hours(r.duration)}</td></tr>
          <tr><td>{t('Battery at end of sol')}</td>{!r.manual && <td>{percent(r.plannedDusk)}</td>}<td>{percent(r.dusk)}</td></tr>
          <tr><td>{t('Maximum tilt')}</td>{!r.manual && <td>{num(r.planned.maxTilt)}°</td>}<td>{num(r.maxTilt)}°</td></tr>
          {(r.worn > 0.005 || r.plannedWear > 0.005) && <tr><td>{t('Wheel wear')}</td>{!r.manual && <td>{percent(r.plannedWear)}</td>}<td>{percent(r.worn)}</td></tr>}
          <tr><td>{t('Maximum slip')}</td>{!r.manual && <td>{percent(r.planned.maxSlip)}</td>}<td>{percent(r.maxSlip)}</td></tr>
        </tbody>
      </table>
      <ul className="log">
        {r.entries.map((e, i) => <li key={e.id} className={e.status}><b>{i + 1}</b><span>{commandName(e)}</span><i>{NOTES[e.note] ? t(NOTES[e.note]) : status[e.status]}</i></li>)}
      </ul>
      {r.aboard > 0 && <p className="warn">{def.sample ? t('Files still on board') : t('Photos still on board')}: {r.aboard}.{r.loss || r.complete ? '' : ` ${t('The next “Send data” will send them.')}`}</p>}
      {!r.manual && <p className="note"><span className="swatch planned" /> {t('forecast')} <span className="swatch driven" /> {t('actual')} · {t('it stopped {distance} from the expected point', { distance: meters(r.miss) })}</p>}
      <Onward mission={mission} next={next} />
    </section>
  );
}

const STATUS = {
  ok: [say('Moving'), ''], parked: [say('Stopped'), ''], warning: [say('Caution'), 'warn'], danger: [say('Rollover risk'), 'bad'],
  stuck: [say('Stuck in the sand'), 'bad'], rolled: [say('Rolled over'), 'bad'],
};
export function FreeDriving({ session }) {
  const s = session.sim.state, [text, tone] = STATUS[s.status], { steering } = session.free;
  return (
    <section className="run panel">
      <span className="caption">{t('Free driving')}</span>
      <h2 className={tone}>{t(text)}</h2>
      <Rows rows={[
        [t('Tilt'), `${num(s.tilt)}°`, s.tilt > 25 ? 'bad' : s.tilt > 18 ? 'warn' : ''],
        [t('Slip'), `${percent(s.slip)}`, s.slip > 0.8 ? 'bad' : s.slip > 0.4 ? 'warn' : ''],
        [t('Wheel sinkage'), `${num(s.sink * 100, 1)} cm`, s.sink > 0.12 ? 'bad' : s.sink > 0.06 ? 'warn' : ''],
        [t('Actual speed'), `${num(s.speed * 3.6, 2)} km/h`],
      ]} />
      <span className="caption">{t('WASD moves')} <kbd>G</kbd></span>
      <div className="segments">
        <button className={steering ? 'on' : ''} onClick={() => session.steer(true)}>{t('Rover')}</button>
        <button className={steering ? '' : 'on'} onClick={() => session.steer(false)}>{t('Camera')}</button>
      </div>
      <span className="caption">{t('Time')} <kbd>+</kbd> <kbd>−</kbd></span>
      <TimeScale session={session} />
      <button onClick={() => session.free.recover()}>{t('Set upright')} <kbd>R</kbd></button>
      <button className="primary" onClick={() => session.endFree()}>{t('Back to the mission')} <kbd>Esc</kbd></button>
      <p className="note">{t('This is only practice: when you leave, the rover goes back to where it was.')}</p>
    </section>
  );
}
