// Opening page, "how to play", and the last page of a mission. Both stand on the rover at sunset.
import { useEffect, useState } from 'react';
import { MISSIONS, bestOf } from '../game/missions.js';
import { SAFE_LEVEL } from '../sim/systems.js';
import { LOSSES, meters, num } from './format.js';
import { photoName } from './Photos.jsx';
import { STYLES, currentStyle, setStyle } from './style.js';

export function Stars({ count, of = 3 }) {
  return <span className="stars" role="img" aria-label={`${count} of ${of} stars`}>{Array.from({ length: of }, (_, i) => <i key={i} className={i < count ? 'on' : ''}>★</i>)}</span>;
}

const PLANNING = [
  ['Plan.', ' Click on the ground to mark the route. The see-through rover shows the forecast.'],
  ['Take photos.', ' Rocks and sand only show up where the rover has looked. Red marks the ground to avoid.'],
  ['Send data.', ' A photo counts once it is on Earth, and that takes an orbiter passing overhead.'],
  ['Send the plan', ' before the radio window closes, then find out how the rover did.'],
  ['Watch the battery:', ` below ${num(SAFE_LEVEL * 100)}% at 17:00, the rover shuts down for a whole sol, a Martian day.`],
];
const DRIVING = [
  ['Drive', ' with WASD or the arrow keys toward the yellow target. The arrow at the bottom points to it.'],
  ['Choose your way.', ' Sharp rocks wear down the wheels, dark sand traps them, and side slopes above 30° roll the rover over.'],
  ['Take photos and samples', ' with the buttons at the bottom. The rover stands still meanwhile.'],
  ['Send data.', ' A photo counts once it is on Earth, and that takes an orbiter passing overhead.'],
  ['End the sol', ` with enough charge: below ${num(SAFE_LEVEL * 100)}% at 17:00, the rover shuts down for a whole sol, a Martian day.`],
];

export function HowTo({ manual = false, onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return (
    <section className="howto" role="dialog" aria-label="How to play">
      <div className="panel">
        <h1>How to play</h1>
        <p>{manual ? 'You are at the wheel. Light delay is left out: the rover does what you do, on real terrain and with real physics.' : 'A command takes minutes to reach Mars. You do not steer the rover: you plan its day, and learn later how it went.'}</p>
        <ol>
          {(manual ? DRIVING : PLANNING).map(([lead, text]) => <li key={lead}><b>{lead}</b>{text}</li>)}
        </ol>
        <p className="note">{manual ? 'WASD drives · right button rotates the view · wheel zooms · G gives WASD to the camera · C chase camera · + and − speed of time · N sound · Esc pauses' : 'Click marks a point · drag moves the view · right button rotates · wheel zooms · WASD moves · M hazard map · N sound · Esc pauses'}</p>
        <div className="actions"><button className="primary" autoFocus onClick={onClose}>Got it</button></div>
      </div>
    </section>
  );
}

/** Everything stops, and the ground is covered: no planning while the radio window stands still. */
export function Pause({ mission, session }) {
  const [help, setHelp] = useState(false), [sure, setSure] = useState(false);
  useEffect(() => {
    if (help) return undefined; // "how to play" has its own Esc
    const onKey = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); if (!e.repeat) session.pause(false); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [help, session]);
  if (help) return <div className="pause"><HowTo manual={session.manual} onClose={() => setHelp(false)} /></div>;
  return (
    <section className="pause" role="dialog" aria-modal="true" aria-label="Paused">
      <div className="panel">
        <span className="caption">{mission.def.number ? `Mission ${mission.def.number} · ` : ''}{mission.def.name} · sol {mission.sol}</span>
        <h1>Paused</h1>
        <button className="primary" autoFocus onClick={() => session.pause(false)}>Resume <kbd>Esc</kbd></button>
        <button onClick={() => setHelp(true)}>How to play</button>
        <button className={sure ? 'on' : ''} onBlur={() => setSure(false)} onClick={() => (sure ? session.quit() : setSure(true))}>{sure ? 'Abandon the mission?' : 'Main menu'}</button>
        <p className="note">If you go back to the main menu, your progress in this mission is lost.</p>
      </div>
    </section>
  );
}

const VIEWS = [
  ['live', 'Live view', 'Plan the day, then watch the rover carry it out.'],
  ['drive', 'At the wheel', 'Drive the rover yourself. You see the target: the way there is up to you.'],
  ['real', 'Real operations', 'You only give orders. The rover works out of sight, and you learn how it went when its data reaches Earth.'],
];
/** How the missions are followed. Same missions, same rules. */
function ViewPicker({ session }) {
  return (
    <div className="view" role="group" aria-label="How to follow the rover">
      <div className="segments">
        {VIEWS.map(([mode, name]) => <button key={mode} aria-pressed={mode === session.mode} className={mode === session.mode ? 'on' : ''} onClick={() => session.setMode(mode)}>{name}</button>)}
      </div>
      <p className="note">{VIEWS.find(([mode]) => mode === session.mode)[2]}</p>
    </div>
  );
}

/** Development only, until one is chosen. */
const StylePicker = ({ mission, session }) => (
  <div className="segments" role="group" aria-label="Style of the interface">
    {Object.entries(STYLES).map(([id, name]) => <button key={id} aria-pressed={id === currentStyle()} className={id === currentStyle() ? 'on' : ''} onClick={() => { setStyle(id); session.explorer.flyTo(session.opening(), 0.8); mission.emit(); }}>{name}</button>)}
  </div>
);

export function Menu({ mission, session }) {
  const [help, setHelp] = useState(false);
  return (
    <>
      <section className="menu">
        <header>
          <span className="caption">Jezero Crater, Mars</span>
          <h1>Mars Mission Control</h1>
          <p>You decide what the rover does next.</p>
        </header>
        <nav aria-label="Missions">
          {Object.entries(MISSIONS).map(([id, m]) => (
            <button key={id} onClick={() => mission.begin(id)}>
              <b>{m.number ?? '∞'}</b><strong>{m.name}</strong>{m.stars && <Stars count={bestOf(id)} />}<span className="goal">{m.goal}</span>
            </button>
          ))}
        </nav>
        <ViewPicker session={session} />
        <div className="actions">
          <button onClick={() => setHelp(true)}>How to play</button>
          {import.meta.env.DEV && <StylePicker mission={mission} session={session} />}
        </div>
      </section>
      {help && <HowTo manual={session.manual} onClose={() => setHelp(false)} />}
    </>
  );
}

export function Ending({ mission, session }) {
  const { def, id, outcome: o } = mission, ids = Object.keys(MISSIONS), next = ids[ids.indexOf(id) + 1];
  const loss = o.loss && LOSSES[o.loss], photo = !loss && (mission.album.findLast((p) => p.kind === (def.photo ?? 'panorama') && p.shot?.url) ?? mission.album.findLast((p) => p.sol > 0 && p.shot?.url));
  return (
    <section className="card panel ending">
      <span className="caption">{def.number ? `Mission ${def.number} · ` : ''}{def.name}</span>
      <h1 className={loss ? 'bad' : 'good'}>{loss ? loss.title : 'Mission accomplished'}</h1>
      {loss ? <p>{loss.advice}</p> : (
        <>
          <Stars count={o.count} />
          <ul className="goals">
            {def.stars.map((s, i) => <li key={s.text} className={o.stars[i] ? 'on' : ''}><b aria-label={o.stars[i] ? 'Earned' : 'Missed'}>{o.stars[i] ? '★' : '☆'}</b>{s.text}</li>)}
          </ul>
        </>
      )}
      {photo && (
        <div className="roll"><button className={photo.kind} onClick={() => session.view(mission.album.indexOf(photo))}><img src={photo.shot.url} alt={photoName(photo)} /><span>{photoName(photo)}, sol {photo.sol}</span></button></div>
      )}
      <dl>
        <div><dt>Sols used</dt><dd>{o.sols}</dd></div>
        <div><dt>Distance driven</dt><dd>{meters(o.travelled)}</dd></div>
        <div><dt>Photos received on Earth</dt><dd>{o.photos}</dd></div>
        <div><dt>Battery at the end</dt><dd>{num(o.charge * 100)}%</dd></div>
        <div><dt>Wheel wear</dt><dd>{num(o.wear * 100)}%</dd></div>
      </dl>
      <div className="actions">
        {!loss && next && <button className="primary" onClick={() => mission.begin(next)}>{MISSIONS[next].name}</button>}
        <button className={loss || !next ? 'primary' : ''} onClick={() => mission.begin()}>Try again</button>
        <button onClick={() => mission.openMenu()}>Menu</button>
      </div>
    </section>
  );
}
