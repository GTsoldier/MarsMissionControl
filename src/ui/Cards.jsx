// Panels of the other phases: briefing, signal travelling, execution, report, free driving.
import { useState } from 'react';
import { TIME_SCALES } from '../sim/clock.js';
import { airTemperature, clockText } from '../sim/sol.js';
import { SAFE_LEVEL, level } from '../sim/systems.js';
import { BRIEFINGS, FAILURES, NOTES, commandName, hours, meters, num } from './format.js';
import { HowTo } from './Menu.jsx';
import { FilmRoll } from './Photos.jsx';
import { Rows } from './Planner.jsx';

export function Briefing({ mission, session }) {
  const [help, setHelp] = useState(false), { def } = mission;
  return (
    <>
      <section className="card panel">
        <span className="caption">{def.number ? `Missione ${def.number} · ` : ''}{def.name}</span>
        <h1>{def.endless ? `Primo obiettivo a ${meters(mission.goalDistance)}` : def.goal}</h1>
        {BRIEFINGS[mission.id].map((text) => <p key={text}>{text}</p>)}
        {def.stars && <ul className="goals">{def.stars.map((s) => <li key={s.text}><b aria-hidden="true">★</b>{s.text}</li>)}</ul>}
        <div className="actions">
          <button className="primary" onClick={() => mission.openPlanning()}>Prepara il piano</button>
          <button onClick={() => setHelp(true)}>Come si gioca</button>
        </div>
        <div className="actions">
          <button onClick={() => session.startFree()}>Prova prima a guidarlo</button>
          <button onClick={() => mission.openMenu()}>Menu</button>
        </div>
      </section>
      {help && <HowTo onClose={() => setHelp(false)} />}
    </>
  );
}

export function Signal({ mission }) {
  const up = mission.phase === 'uplink', p = mission.progress;
  return (
    <section className="signal panel">
      <h2>{up ? 'Comandi in viaggio verso Marte' : 'Dati in arrivo dal rover'}</h2>
      <div className={`link ${up ? '' : 'back'}`}>
        <span>Terra</span><div><i style={{ left: `${(up ? p : 1 - p) * 100}%` }} /></div><span>Marte</span>
      </div>
      <p>Alla velocità della luce servono {Math.floor(mission.delay / 60)} min {mission.delay % 60} s. Qui passano in pochi secondi.</p>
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
      <h2>{phase === 'idle' ? 'Nessun comando ricevuto: il rover resta fermo' : lost ? 'Safe mode: un sol intero a ricaricare' : 'Notte: il rover dorme e ricarica'}</h2>
      <div className="charge"><i style={{ width: `${now * 100}%` }} /></div>
      <p>Batteria {num(now * 100)} %{phase === 'night' && <> · al tramonto era {num(night.from * 100)} %</>}</p>
    </section>
  );
}

const ACTIVITIES = { heat: 'Scalda i motori', wait: 'Dorme e ricarica', photo: 'Scatta', relay: 'Trasmette all’orbiter', sample: 'Il braccio lavora sulla roccia' };

const TimeScale = ({ session }) => (
  <div className="segments">
    {TIME_SCALES.map((s) => <button key={s} className={s === session.clock.scale ? 'on' : ''} onClick={() => { session.clock.scale = s; session.mission.emit(); }}>×{s}</button>)}
  </div>
);

export function Execution({ mission, session }) {
  const q = mission.sequencer, s = mission.sim.state, { systems } = mission, charge = level(systems);
  return (
    <section className="run panel">
      <h2>{q.current ? commandName(q.current) : 'Fine dei comandi'}</h2>
      {ACTIVITIES[q.activity] && <p className="note">{ACTIVITIES[q.activity]}</p>}
      <Rows rows={[
        ['Ora', clockText(systems.hour)],
        ['Batteria', `${num(charge * 100)} %`, charge < SAFE_LEVEL ? 'bad' : charge < 0.4 ? 'warn' : ''],
        ['Percorsi', meters(q.travelled)],
        ['Pendenza', `${num(s.tilt)}°`, s.tilt > 25 ? 'bad' : s.tilt > 18 ? 'warn' : ''],
        ['Slittamento', `${num(q.slip * 100)} %`, q.slip > 0.8 ? 'bad' : q.slip > 0.4 ? 'warn' : ''],
      ]} />
      <p className="note">Il rover fa da solo: potrai correggere il piano dopo il rapporto.</p>
      <TimeScale session={session} />
      <button onClick={() => session.toggleCamera()}>{session.director.on ? 'Segui il rover' : 'Riprese automatiche'} <kbd>C</kbd></button>
    </section>
  );
}

/** What comes after a report: another sol, or the end of the mission. */
function Onward({ mission, next }) {
  const { report: r, def } = mission;
  return (
    <div className="actions">
      {r.complete || r.loss
        ? <button className="primary" onClick={() => mission.finish()}>Fine missione</button>
        : <button className="primary" onClick={() => mission.openPlanning()}>{r.reached && def.endless ? `Nuovo obiettivo, sol ${next}` : `Pianifica il sol ${next}`}</button>}
    </div>
  );
}

/** The report of a mission with a sample: [title, text], or null when what matters is the drive. */
function sampleNews(mission, r) {
  if (!mission.def.sample || r.lost || (r.failure && !r.drilled)) return null;
  const refused = r.entries.find((e) => e.type === 'sample' && e.note);
  if (r.complete) return ['I dati del campione sono a Terra', `Arrivati al sol ${r.sol}, prima della tempesta. ${r.aboard ? 'Qualche foto è rimasta a bordo.' : 'A bordo non è rimasto nulla.'}`];
  if (r.loss === 'storm') return ['I dati non sono arrivati in tempo', `${r.waiting ? 'Il campione è a bordo, ma ' : ''}${r.safe ? 'il prossimo sol è perso in safe mode e poi ' : ''}la tempesta chiude le comunicazioni.`.replace(/^./, (c) => c.toUpperCase())];
  if (r.waiting) return ['Campione prelevato', 'I dati sono ancora a bordo, dietro le foto scattate prima. Usa “Trasmetti” a ogni passaggio.'];
  if (refused) return ['Il campione non è riuscito', `${NOTES[refused.note][0].toUpperCase()}${NOTES[refused.note].slice(1)}. Il braccio lavora con la roccia a meno di 2 m, su terreno quasi piano.`];
  return r.reached ? ['Il rover è accanto alla roccia', 'Ora il braccio può lavorare: aggiungi “Campione” e poi “Trasmetti”.'] : null;
}

export function Report({ mission, session }) {
  const r = mission.report;
  if (r.missed) {
    return (
      <section className="card panel">
        <span className="caption">Rapporto · sol {r.sol}</span>
        <h1 className="warn">Finestra chiusa, nessun comando inviato</h1>
        <p>Il rover è rimasto fermo per tutto il sol. {r.planned ? 'Il piano era pronto ma non è partito: ' : ''}premi “Invia al rover” prima che il conto alla rovescia finisca. La batteria intanto si è ricaricata.</p>
        <Onward mission={mission} next={r.sol + 1} />
      </section>
    );
  }
  const next = mission.sol + (r.safe ? 2 : 1);
  const f = r.failure ? FAILURES[r.failure.reason] : r.reached ? null : r.stuck ? FAILURES.stuck : r.miss > 3 ? FAILURES.astray : null;
  const { def } = mission, news = sampleNews(mission, r), tone = r.lost || r.loss ? 'bad' : news ? (r.complete || r.waiting || !r.entries.some((e) => e.type === 'sample' && e.note) ? 'good' : 'warn') : r.reached ? 'good' : f ? 'warn' : '';
  const title = news ? news[0] : r.complete && def.photo ? 'Il panorama è arrivato a Terra' : r.reached ? `Obiettivo raggiunto al sol ${r.sol}` : f ? f.title : 'Piano completato';
  const text = news ? news[1] : r.lost ? (def.forgiving ? 'In una missione vera sarebbe finita qui. In questa prova il rover torna dov’era al mattino.' : f.advice)
    : r.complete ? (def.photo ? 'È il primo panorama a colori della missione. Obiettivo completato.' : 'Il rover è sulla cima, contro il cielo.')
    : r.waiting ? 'Il panorama è ancora a bordo: aggiungi “Trasmetti” al prossimo piano.'
    : r.reached ? (def.endless ? 'Il rover è accanto al masso. Puoi puntare al prossimo, più lontano.' : 'Il rover è al posto giusto. Ora scatta un panorama da qui e trasmettilo.')
      : `${f ? `${f.advice} ` : ''}Mancano ${meters(r.away)} all’obiettivo.`;
  const status = { done: 'eseguito', failed: 'interrotto', pending: 'non eseguito', running: 'interrotto' };
  return (
    <section className="card panel">
      <span className="caption">Rapporto · sol {r.sol}</span>
      <h1 className={tone}>{title}</h1>
      <p>{text}</p>
      <FilmRoll photos={r.received} session={session} />
      {r.safe && <p className="callout">Batteria al {num(r.dusk * 100)} % a fine giornata: il rover è in <b>safe mode</b>. Il sol {r.sol + 1} è perso, serve a ricaricare.</p>}
      {r.worn > 0.05 && <p className="callout">Le ruote hanno urtato rocce appuntite: usura al {num(r.wear * 100)} %. Il rover va più piano del {num(r.wear * 50)} %, per sempre.</p>}
      <table>
        <thead><tr><th /><th>Previsto</th><th>Reale</th></tr></thead>
        <tbody>
          <tr><td>Percorso</td><td>{meters(r.planned.travelled)}</td><td>{meters(r.travelled)}</td></tr>
          <tr><td>Durata</td><td>{hours(r.planned.duration)}</td><td>{hours(r.duration)}</td></tr>
          <tr><td>Batteria a fine sol</td><td>{num(r.plannedDusk * 100)} %</td><td>{num(r.dusk * 100)} %</td></tr>
          <tr><td>Pendenza massima</td><td>{num(r.planned.maxTilt)}°</td><td>{num(r.maxTilt)}°</td></tr>
          {(r.worn > 0.005 || r.plannedWear > 0.005) && <tr><td>Ruote consumate</td><td>{num(r.plannedWear * 100)} %</td><td>{num(r.worn * 100)} %</td></tr>}
          <tr><td>Slittamento massimo</td><td>{num(r.planned.maxSlip * 100)} %</td><td>{num(r.maxSlip * 100)} %</td></tr>
        </tbody>
      </table>
      <ul className="log">
        {r.entries.map((e, i) => <li key={e.id} className={e.status}><b>{i + 1}</b><span>{commandName(e)}</span><i>{NOTES[e.note] ?? status[e.status]}</i></li>)}
      </ul>
      {r.aboard > 0 && <p className="warn">{def.sample ? 'Invii ancora a bordo' : 'Foto ancora a bordo'}: {r.aboard}.{r.loss || r.complete ? '' : ' Partiranno con il prossimo “Trasmetti”.'}</p>}
      <p className="note"><span className="swatch planned" /> previsto <span className="swatch driven" /> reale · arrivo a {meters(r.miss)} dal punto previsto</p>
      <Onward mission={mission} next={next} />
    </section>
  );
}

const STATUS = {
  ok: ['In marcia', ''], parked: ['Fermo', ''], warning: ['Attenzione', 'warn'], danger: ['Rischio ribaltamento', 'bad'],
  stuck: ['Insabbiato', 'bad'], rolled: ['Ribaltato', 'bad'],
};
export function FreeDriving({ session }) {
  const s = session.sim.state, [text, tone] = STATUS[s.status], { steering } = session.free;
  return (
    <section className="run panel">
      <span className="caption">Guida libera</span>
      <h2 className={tone}>{text}</h2>
      <Rows rows={[
        ['Pendenza', `${num(s.tilt)}°`, s.tilt > 25 ? 'bad' : s.tilt > 18 ? 'warn' : ''],
        ['Slittamento', `${num(s.slip * 100)} %`, s.slip > 0.8 ? 'bad' : s.slip > 0.4 ? 'warn' : ''],
        ['Affondamento', `${num(s.sink * 100, 1)} cm`, s.sink > 0.12 ? 'bad' : s.sink > 0.06 ? 'warn' : ''],
        ['Velocità reale', `${num(s.speed * 3.6, 2)} km/h`],
      ]} />
      <span className="caption">WASD muove <kbd>G</kbd></span>
      <div className="segments">
        <button className={steering ? 'on' : ''} onClick={() => session.steer(true)}>Rover</button>
        <button className={steering ? '' : 'on'} onClick={() => session.steer(false)}>Telecamera</button>
      </div>
      <span className="caption">Tempo <kbd>+</kbd> <kbd>−</kbd></span>
      <TimeScale session={session} />
      <button onClick={() => session.free.recover()}>Raddrizza <kbd>R</kbd></button>
      <button className="primary" onClick={() => session.endFree()}>Torna alla missione <kbd>Esc</kbd></button>
      <p className="note">È una prova: all’uscita il rover torna dov’era.</p>
    </section>
  );
}
