// Mission control interface. The world stays at the centre: status on top, plan at the bottom, details at the sides.
import { useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { Forecast, Timeline } from './Planner.jsx';
import { clockText } from '../sim/sol.js';
import { level } from '../sim/systems.js';
import { Battery } from './DayChart.jsx';
import { Briefing, Execution, FreeDriving, Report, Resting, Signal } from './Cards.jsx';
import { Ending, Menu } from './Menu.jsx';
import { SoundControl } from './SoundControl.jsx';
import { Viewer } from './Photos.jsx';
import { countdown, meters, num } from './format.js';
import './ui.css';

const PHASES = [['plan', 'Piano'], ['uplink', 'Invio'], ['run', 'Esecuzione'], ['downlink', 'Rapporto']];

function TopBar({ mission, session }) {
  const phase = mission.phase === 'report' ? 'downlink' : mission.phase, at = PHASES.findIndex(([k]) => k === phase);
  const urgent = mission.left < 30 ? 'bad' : mission.left < 60 ? 'warn' : '';
  return (
    <header className="top panel">
      <strong>Sol {mission.sol}{mission.def.sols ? ` di ${mission.def.sols}` : ''} <span className="clock">{clockText(mission.systems.hour)}</span></strong>
      <Battery level={level(mission.systems)} />
      <nav>{PHASES.map(([k, name], i) => <span key={k} className={i === at ? 'on' : i < at ? 'past' : ''}>{name}</span>)}</nav>
      {mission.phase === 'plan' && <span className="stat">Finestra radio <b className={urgent}>{countdown(mission.left)}</b></span>}
      {(mission.phase === 'plan' || mission.phase === 'report') && <span className="stat">Obiettivo a <b>{meters(mission.goalDistance)}</b></span>}
      {mission.storm && ['plan', 'report'].includes(mission.phase) && <span className="stat">Tempesta a <b className={mission.sol >= mission.def.sols ? 'bad' : mission.sol > 1 ? 'warn' : ''}>{num(mission.storm.distance / 1000, mission.storm.distance < 10000 ? 1 : 0)} km</b></span>}
      {['plan', 'report'].includes(mission.phase) && mission.album.some((p) => p.shot?.url) && <button onClick={() => session.view(mission.album.length - 1)}>Foto</button>}
      {mission.phase === 'plan' && <button onClick={() => session.startFree()}>Guida libera <kbd>G</kbd></button>}
      {['plan', 'report'].includes(mission.phase) && <Leave mission={mission} />}
    </header>
  );
}

/** Back to the menu: asks once, the mission is lost. */
function Leave({ mission }) {
  const [sure, setSure] = useState(false);
  return <button className={sure ? 'on' : ''} onBlur={() => setSure(false)} onClick={() => (sure ? mission.openMenu() : setSure(true))}>{sure ? 'Abbandoni la missione?' : 'Menu'}</button>;
}

const HELP = {
  plan: [['Clic', 'segna un punto'], ['Trascina', 'sposta la vista'], ['Tasto destro', 'ruota'], ['Rotella', 'zoom'], ['WASD', 'muovi'], ['H', 'vista d’insieme'], ['M', 'mappa dei rischi']],
  look: [['Trascina', 'sposta la vista'], ['Tasto destro', 'ruota'], ['Rotella', 'zoom'], ['WASD', 'muovi'], ['H', 'vista d’insieme']],
  drive: [['WASD', 'guida il rover'], ['G', 'passa alla telecamera'], ['Tasto destro', 'ruota la vista'], ['Rotella', 'zoom']],
  fly: [['WASD', 'muovi la telecamera'], ['Maiusc', 'più veloce'], ['G', 'torna a guidare'], ['Tasto destro', 'ruota'], ['Trascina', 'sposta la vista']],
};
function Help({ mission, session }) {
  const [open, setOpen] = useState(true);
  const { free } = session;
  const set = free.active ? (free.steering ? 'drive' : 'fly') : { plan: 'plan', report: 'look' }[mission.phase];
  if (!set) return null;
  return (
    <div className="help">
      <button aria-expanded={open} aria-label="Mostra o nascondi i comandi" onClick={() => setOpen(!open)}>?</button>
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
      {!['menu', 'briefing', 'night', 'idle', 'end'].includes(phase) && <TopBar {...props} />}
      {phase === 'menu' && <Menu mission={mission} />}
      {phase === 'end' && <Ending {...props} />}
      {phase === 'briefing' && <Briefing key={mission.id} {...props} />}
      {phase === 'plan' && <Forecast mission={mission} />}
      {(phase === 'uplink' || phase === 'downlink') && <Signal mission={mission} />}
      {(phase === 'night' || phase === 'idle') && <Resting mission={mission} />}
      {phase === 'run' && <Execution {...props} />}
      {phase === 'report' && <Report {...props} />}
      <div className="foot">
        <Help {...props} />
        {(phase === 'plan' || phase === 'uplink' || phase === 'run') && <Timeline {...props} />}
      </div>
      {session.viewing !== null && <Viewer session={session} />}
    </>
  );
}

export function mountInterface(mission, session) {
  const root = document.createElement('div');
  root.id = 'ui';
  document.body.append(root);
  createRoot(root).render(<App mission={mission} session={session} />);
}
