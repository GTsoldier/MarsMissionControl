// Mission control interface. The world stays at the centre: status on top, plan at the bottom, details at the sides.
import { useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { Forecast, Timeline } from './Planner.jsx';
import { clockText } from '../sim/sol.js';
import { level } from '../sim/systems.js';
import { Battery } from './DayChart.jsx';
import { Briefing, Execution, FreeDriving, OutOfSight, Report, Resting, Signal } from './Cards.jsx';
import { Ending, Menu, Pause } from './Menu.jsx';
import { Dashboard, Wheel } from './Wheel.jsx';
import { SoundControl } from './SoundControl.jsx';
import { LanguagePicker } from './LanguagePicker.jsx';
import { Viewer } from './Photos.jsx';
import { rich } from './rich.jsx';
import { onLanguage, say, t } from '../i18n/index.js';
import { countdown, meters, num } from './format.js';
import './ui.css';

const PHASES = [['plan', say('Plan')], ['uplink', say('Uplink')], ['run', say('Execution')], ['downlink', say('Report')]];

function TopBar({ mission, session }) {
  const phase = mission.phase === 'report' ? 'downlink' : mission.phase, at = PHASES.findIndex(([k]) => k === phase);
  const urgent = mission.left < 30 ? 'bad' : mission.left < 60 ? 'warn' : '';
  return (
    <header className="top panel">
      <strong>{mission.def.sols ? t('Sol {n} of {total}', { n: mission.sol, total: mission.def.sols }) : `Sol ${mission.sol}`} <span className="clock">{clockText(mission.systems.hour)}</span></strong>
      {!session.away && !session.driving && <Battery level={level(mission.systems)} />}
      {!session.manual && <nav>{PHASES.map(([k, name], i) => <span key={k} className={i === at ? 'on' : i < at ? 'past' : ''}>{t(name)}</span>)}</nav>}
      {session.manual && <span className="stat">{t(mission.def.name)}</span>}
      {mission.phase === 'plan' && <span className="stat">{rich(t('Radio window <b>{time}</b>', { time: countdown(mission.left) }), urgent)}</span>}
      {(mission.phase === 'plan' || mission.phase === 'report') && <span className="stat">{rich(t('Target <b>{distance}</b> away', { distance: meters(mission.goalDistance) }))}</span>}
      {mission.storm && ['plan', 'report'].includes(mission.phase) && <span className="stat">{rich(t('Storm <b>{distance}</b> away', { distance: `${num(mission.storm.distance / 1000, mission.storm.distance < 10000 ? 1 : 0)}\u00a0km` }), mission.sol >= mission.def.sols ? 'bad' : mission.sol > 1 ? 'warn' : '')}</span>}
      {(['plan', 'report'].includes(mission.phase) || session.away || session.driving) && mission.album.some((p) => p.shot?.url) && <button onClick={() => session.view(mission.album.length - 1)}>{t('Photos')}</button>}
      {session.canDrive && mission.phase === 'plan' && <button onClick={() => session.startFree()}>{t('Free driving')} <kbd>G</kbd></button>}
      <button onClick={() => session.pause(true)}>{t('Menu')} <kbd>Esc</kbd></button>
    </header>
  );
}

const HELP = {
  plan: [[say('Click'), say('marks a point')], [say('Drag'), say('moves the view')], [say('Right button'), say('rotates')], [say('Wheel'), say('zooms')], [say('WASD'), say('moves')], [say('H'), say('overview')], [say('M'), say('hazard map')], [say('Esc'), say('pauses')]],
  look: [[say('Drag'), say('moves the view')], [say('Right button'), say('rotates')], [say('Wheel'), say('zooms')], [say('WASD'), say('moves')], [say('H'), say('overview')], [say('Esc'), say('pauses')]],
  drive: [[say('WASD'), say('drives the rover')], [say('G'), say('switches to the camera')], [say('Right button'), say('rotates the view')], [say('Wheel'), say('zooms')]],
  wheel: [[say('WASD'), say('drives')], [say('Right button'), say('rotates the view')], [say('Wheel'), say('zooms')], [say('G'), say('switches to the camera')], [say('C'), say('chase camera')], [say('M'), say('hazards')], [say('+ −'), say('speed of time')], [say('Esc'), say('pauses')]],
  fly: [[say('WASD'), say('moves the camera')], [say('Shift'), say('goes faster')], [say('G'), say('back to driving')], [say('Right button'), say('rotates')], [say('Drag'), say('moves the view')]],
};
/** Which keys are worth listing now, or null. */
function keysFor({ mission, session }) {
  const { free } = session;
  return free.active ? (free.steering ? 'drive' : 'fly') : session.driving ? (free.steering ? 'wheel' : 'fly') : { plan: 'plan', report: 'look', run: session.away && 'look' }[mission.phase] || null;
}
const Help = ({ set }) => <p className="help panel">{HELP[set].map(([key, text]) => <span key={key}><b>{t(key)}</b> {t(text)}</span>)}</p>;

const KEY = 'mars-mission-control.controls';
/** The list of controls: on at first, then as the player left it. */
function useControls() {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } });
  const toggle = () => { try { localStorage.setItem(KEY, open ? 'off' : 'on'); } catch { /* not remembered */ } setOpen(!open); };
  return [open, toggle];
}

function App({ mission, session }) {
  useSyncExternalStore(mission.subscribe, mission.snapshot);
  const [open, toggle] = useControls();
  const { phase } = mission, props = { mission, session }, set = keysFor(props);
  const help = open && set && <Help set={set} />;
  const corner = (
    <>
    <div className="corner">
      <SoundControl sound={session.sound} />
      {set && <button className={open ? 'on' : ''} aria-expanded={open} aria-label={t('Show or hide the controls')} title={t('Controls')} onClick={toggle}>?</button>}
    </div>
    <LanguagePicker over={session.paused} />
    </>
  );
  if (session.free.active) return <>{corner}<FreeDriving session={session} /><div className="foot">{help}</div></>;
  return (
    <>
      {corner}
      <div className="game" inert={session.paused}>
      {!['menu', 'briefing', 'night', 'idle', 'end'].includes(phase) && <TopBar {...props} />}
      {phase === 'menu' && <Menu {...props} />}
      {phase === 'end' && <Ending {...props} />}
      {phase === 'briefing' && <Briefing key={mission.id} {...props} />}
      {phase === 'plan' && <Forecast mission={mission} />}
      {(phase === 'uplink' || phase === 'downlink') && <Signal {...props} />}
      {(phase === 'night' || phase === 'idle') && <Resting mission={mission} />}
      {phase === 'run' && (session.driving ? <Wheel {...props} /> : session.away ? <OutOfSight {...props} /> : <Execution {...props} />)}
      {phase === 'report' && <Report {...props} />}
      <div className="foot">
        {help}
        {session.driving ? <Dashboard {...props} /> : (phase === 'plan' || phase === 'uplink' || phase === 'run') && <Timeline {...props} />}
      </div>
      {session.viewing !== null && <Viewer session={session} />}
      </div>
      {session.paused && <Pause {...props} />}
    </>
  );
}

export function mountInterface(mission, session) {
  onLanguage(() => mission.emit());
  const root = document.createElement('div');
  root.id = 'ui';
  document.body.append(root);
  createRoot(root).render(<App mission={mission} session={session} />);
}
