// Opening page, "how to play", and the last page of a mission. Both stand on the rover at sunset.
import { useEffect, useState } from 'react';
import { MISSIONS, bestOf } from '../game/missions.js';
import { SAFE_LEVEL } from '../sim/systems.js';
import { say, t } from '../i18n/index.js';
import { LOSSES, meters, percent } from './format.js';
import { photoName } from './Photos.jsx';

/** "Mission 1 · First sol" */
export const missionTitle = (def) => (def.number ? `${t('Mission {n}', { n: def.number })} · ` : '') + t(def.name);

export function Stars({ count, of = 3 }) {
  return <span className="stars" role="img" aria-label={t('{count} of {of} stars', { count, of })}>{Array.from({ length: of }, (_, i) => <i key={i} className={i < count ? 'on' : ''}>★</i>)}</span>;
}

const PLANNING = [
  [say('Plan.'), say('Click on the ground to mark the route. The see-through rover shows the forecast.')],
  [say('Take photos.'), say('Rocks and sand only show up where the rover has looked. Red marks the ground to avoid.')],
  [say('Send data.'), say('A photo counts once it is on Earth, and that takes an orbiter passing overhead.')],
  [say('Send the plan'), say('before the radio window closes, then find out how the rover did.')],
  [say('Watch the battery:'), say('below {level} at 17:00, the rover shuts down for a whole sol, a Martian day.')],
];
const DRIVING = [
  [say('Drive'), say('with WASD or the arrow keys toward the yellow target. The arrow at the bottom points to it.')],
  [say('Choose your way.'), say('Sharp rocks wear down the wheels, dark sand traps them, and side slopes above 30° roll the rover over.')],
  [say('Take photos and samples'), say('with the buttons at the bottom. The rover stands still meanwhile.')],
  [say('Send data.'), say('A photo counts once it is on Earth, and that takes an orbiter passing overhead.')],
  [say('End the sol'), say('with enough charge: below {level} at 17:00, the rover shuts down for a whole sol, a Martian day.')],
];

export function HowTo({ manual = false, onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return (
    <section className="howto" role="dialog" aria-label={t('How to play')}>
      <div className="panel">
        <h1>{t('How to play')}</h1>
        <p>{manual ? t('You are at the wheel. Light delay is left out: the rover does what you do, on real terrain and with real physics.') : t('A command takes minutes to reach Mars. You do not steer the rover: you plan its day, and learn later how it went.')}</p>
        <ol>
          {(manual ? DRIVING : PLANNING).map(([lead, text]) => <li key={lead}><b>{t(lead)}</b> {t(text, { level: percent(SAFE_LEVEL) })}</li>)}
        </ol>
        <p className="note">{manual ? t('WASD drives · right button rotates the view · wheel zooms · G switches to the camera · C chase camera · + and − speed of time · N sound · Esc pauses') : t('Click marks a point · drag moves the view · right button rotates · wheel zooms · WASD moves · M hazard map · N sound · Esc pauses')}</p>
        <div className="actions"><button className="primary" autoFocus onClick={onClose}>{t('Got it')}</button></div>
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
    <section className="pause" role="dialog" aria-modal="true" aria-label={t('Paused')}>
      <div className="panel">
        <span className="caption">{missionTitle(mission.def)} · sol {mission.sol}</span>
        <h1>{t('Paused')}</h1>
        <button className="primary" autoFocus onClick={() => session.pause(false)}>{t('Resume')} <kbd>Esc</kbd></button>
        <button onClick={() => setHelp(true)}>{t('How to play')}</button>
        <button className={sure ? 'on' : ''} onBlur={() => setSure(false)} onClick={() => (sure ? session.quit() : setSure(true))}>{sure ? t('Abandon the mission?') : t('Main menu')}</button>
        <p className="note">{t('If you go back to the main menu, your progress in this mission is lost.')}</p>
      </div>
    </section>
  );
}

const VIEWS = [
  ['live', say('Live view'), say('Plan the day, then watch the rover carry it out.')],
  ['drive', say('At the wheel'), say('Drive the rover yourself. You see the target: the way there is up to you.')],
  ['real', say('Real operations'), say('You only give orders. The rover works out of sight, and you learn how it went when its data reaches Earth.')],
];
/** How the missions are followed. Same missions, same rules. */
function ViewPicker({ session }) {
  return (
    <div className="view" role="group" aria-label={t('How to follow the rover')}>
      <div className="segments">
        {VIEWS.map(([mode, name]) => <button key={mode} aria-pressed={mode === session.mode} className={mode === session.mode ? 'on' : ''} onClick={() => session.setMode(mode)}>{t(name)}</button>)}
      </div>
      <p className="note">{t(VIEWS.find(([mode]) => mode === session.mode)[2])}</p>
    </div>
  );
}

export function Menu({ mission, session }) {
  const [help, setHelp] = useState(false);
  return (
    <>
      <section className="menu">
        <header>
          <span className="caption">{t('Jezero Crater, Mars')}</span>
          <h1>Mars Mission Control</h1>
          <p>{t('You decide what the rover does next.')}</p>
        </header>
        <nav aria-label={t('Missions')}>
          {Object.entries(MISSIONS).map(([id, m]) => (
            <button key={id} onClick={() => mission.begin(id)}>
              <b>{m.number ?? '∞'}</b><strong>{t(m.name)}</strong>{m.stars && <Stars count={bestOf(id)} />}<span className="goal">{t(m.goal)}</span>
            </button>
          ))}
        </nav>
        <ViewPicker session={session} />
        <div className="actions">
          <button onClick={() => setHelp(true)}>{t('How to play')}</button>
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
      <span className="caption">{missionTitle(def)}</span>
      <h1 className={loss ? 'bad' : 'good'}>{loss ? t(loss.title) : t('Mission accomplished')}</h1>
      {loss ? <p>{t(loss.advice)}</p> : (
        <>
          <Stars count={o.count} />
          <ul className="goals">
            {def.stars.map((s, i) => <li key={s.text} className={o.stars[i] ? 'on' : ''}><b aria-label={o.stars[i] ? t('Earned') : t('Missed')}>{o.stars[i] ? '★' : '☆'}</b>{t(s.text)}</li>)}
          </ul>
        </>
      )}
      {photo && (
        <div className="roll"><button className={photo.kind} onClick={() => session.view(mission.album.indexOf(photo))}><img src={photo.shot.url} alt={photoName(photo)} /><span>{photoName(photo)}, sol {photo.sol}</span></button></div>
      )}
      <dl>
        <div><dt>{t('Sols used')}</dt><dd>{o.sols}</dd></div>
        <div><dt>{t('Distance driven')}</dt><dd>{meters(o.travelled)}</dd></div>
        <div><dt>{t('Photos received on Earth')}</dt><dd>{o.photos}</dd></div>
        <div><dt>{t('Battery at the end')}</dt><dd>{percent(o.charge)}</dd></div>
        <div><dt>{t('Wheel wear')}</dt><dd>{percent(o.wear)}</dd></div>
      </dl>
      <div className="actions">
        {!loss && next && <button className="primary" onClick={() => mission.begin(next)}>{t(MISSIONS[next].name)}</button>}
        <button className={loss || !next ? 'primary' : ''} onClick={() => mission.begin()}>{t('Try again')}</button>
        <button onClick={() => mission.openMenu()}>{t('Menu')}</button>
      </div>
    </section>
  );
}
