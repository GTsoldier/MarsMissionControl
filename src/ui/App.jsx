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
import { Viewer } from './Photos.jsx';
import { countdown, meters, num } from './format.js';
import './ui.css';

const PHASES = [['plan', 'Plan'], ['uplink', 'Uplink'], ['run', 'Execution'], ['downlink', 'Report']];

function TopBar({ mission, session }) {
  const phase = mission.phase === 'report' ? 'downlink' : mission.phase, at = PHASES.findIndex(([k]) => k === phase);
  const urgent = mission.left < 30 ? 'bad' : mission.left < 60 ? 'warn' : '';
  return (
    <header className="top panel">
      <strong>Sol {mission.sol}{mission.def.sols ? ` of ${mission.def.sols}` : ''} <span className="clock">{clockText(mission.systems.hour)}</span></strong>
      {!session.away && !session.driving && <Battery level={level(mission.systems)} />}
      {!session.manual && <nav>{PHASES.map(([k, name], i) => <span key={k} className={i === at ? 'on' : i < at ? 'past' : ''}>{name}</span>)}</nav>}
      {session.manual && <span className="stat">{mission.def.name}</span>}
      {mission.phase === 'plan' && <span className="stat">Radio window <b className={urgent}>{countdown(mission.left)}</b></span>}
      {(mission.phase === 'plan' || mission.phase === 'report') && <span className="stat">Target <b>{meters(mission.goalDistance)}</b> away</span>}
      {mission.storm && ['plan', 'report'].includes(mission.phase) && <span className="stat">Storm <b className={mission.sol >= mission.def.sols ? 'bad' : mission.sol > 1 ? 'warn' : ''}>{num(mission.storm.distance / 1000, mission.storm.distance < 10000 ? 1 : 0)} km</b> away</span>}
      {(['plan', 'report'].includes(mission.phase) || session.away || session.driving) && mission.album.some((p) => p.shot?.url) && <button onClick={() => session.view(mission.album.length - 1)}>Photos</button>}
      {session.canDrive && mission.phase === 'plan' && <button onClick={() => session.startFree()}>Free driving <kbd>G</kbd></button>}
      <button onClick={() => session.pause(true)}>Menu <kbd>Esc</kbd></button>
    </header>
  );
}

const HELP = {
  plan: [['Click', 'marks a point'], ['Drag', 'moves the view'], ['Right button', 'rotates'], ['Wheel', 'zooms'], ['WASD', 'moves'], ['H', 'overview'], ['M', 'hazard map'], ['Esc', 'pauses']],
  look: [['Drag', 'moves the view'], ['Right button', 'rotates'], ['Wheel', 'zooms'], ['WASD', 'moves'], ['H', 'overview'], ['Esc', 'pauses']],
  drive: [['WASD', 'drives the rover'], ['G', 'switches to the camera'], ['Right button', 'rotates the view'], ['Wheel', 'zooms']],
  wheel: [['WASD', 'drives'], ['Right button', 'rotates the view'], ['Wheel', 'zooms'], ['G', 'switches to the camera'], ['C', 'chase camera'], ['M', 'hazards'], ['+ −', 'speed of time'], ['Esc', 'pauses']],
  fly: [['WASD', 'moves the camera'], ['Shift', 'goes faster'], ['G', 'back to driving'], ['Right button', 'rotates'], ['Drag', 'moves the view']],
};
function Help({ mission, session }) {
  const [open, setOpen] = useState(true);
  const { free } = session;
  const set = free.active ? (free.steering ? 'drive' : 'fly') : session.driving ? (free.steering ? 'wheel' : 'fly') : { plan: 'plan', report: 'look', run: session.away && 'look' }[mission.phase];
  if (!set) return null;
  return (
    <div className="help">
      <button aria-expanded={open} aria-label="Show or hide the controls" onClick={() => setOpen(!open)}>?</button>
      {open && HELP[set].map(([key, text]) => <span key={key}><b>{key}</b> {text}</span>)}
    </div>
  );
}

function App({ mission, session }) {
  useSyncExternalStore(mission.subscribe, mission.snapshot);
  const { phase } = mission, props = { mission, session };
  if (session.free.active) return <><SoundControl sound={session.sound} /><FreeDriving session={session} /><div className="foot"><Help {...props} /></div></>;
  return (
    <>
      <SoundControl sound={session.sound} />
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
        <Help {...props} />
        {session.driving ? <Dashboard {...props} /> : (phase === 'plan' || phase === 'uplink' || phase === 'run') && <Timeline {...props} />}
      </div>
      {session.viewing !== null && <Viewer session={session} />}
      </div>
      {session.paused && <Pause {...props} />}
    </>
  );
}

export function mountInterface(mission, session) {
  const root = document.createElement('div');
  root.id = 'ui';
  document.body.append(root);
  createRoot(root).render(<App mission={mission} session={session} />);
}
