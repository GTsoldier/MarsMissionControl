// Panels of the other phases: briefing, signal travelling, execution, report, free driving.
import { TIME_SCALES } from '../sim/clock.js';
import { airTemperature, clockText } from '../sim/sol.js';
import { SAFE_LEVEL, level } from '../sim/systems.js';
import { FAILURES, NOTES, commandName, hours, meters, num } from './format.js';
import { FilmRoll } from './Photos.jsx';
import { Rows } from './Planner.jsx';

export function Briefing({ mission, session }) {
  return (
    <section className="card panel">
      <span className="caption">Missione 1 · Primo sol</span>
      <h1>Porta il rover al masso, a {meters(mission.goalDistance)}</h1>
      <p>Il rover è su Marte: un tuo comando ci mette più di dieci minuti ad arrivare. Non puoi guidarlo in diretta. Prepari un piano, lo invii e scopri dopo com’è andata.</p>
      <ol>
        <li><b>Pianifica.</b> Clicca sul terreno per segnare i punti da raggiungere. Un rover trasparente mostra cosa dovrebbe succedere.</li>
        <li><b>Guarda dove vai.</b> Conosci rocce e sabbia solo dove il rover ha fotografato. Le foto disegnano sul terreno la mappa dei rischi.</li>
        <li><b>Invia</b> prima che la finestra radio si chiuda, o il rover resta fermo un sol, cioè un giorno marziano.</li>
        <li><b>Risparmia energia.</b> Il generatore nucleare ricarica piano: se alle 17 la batteria è sotto il {num(SAFE_LEVEL * 100)} %, perdi un sol.</li>
        <li><b>Leggi il rapporto</b> e correggi il piano nel sol successivo.</li>
      </ol>
      <div className="actions">
        <button className="primary" onClick={() => mission.openPlanning()}>Prepara il piano</button>
        <button onClick={() => session.startFree()}>Prova prima a guidarlo</button>
      </div>
    </section>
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

const ACTIVITIES = { heat: 'Scalda i motori', wait: 'Dorme e ricarica', photo: 'Scatta', relay: 'Trasmette all’orbiter' };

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

export function Report({ mission, session }) {
  const r = mission.report;
  if (r.missed) {
    return (
      <section className="card panel">
        <span className="caption">Rapporto · sol {r.sol}</span>
        <h1 className="warn">Finestra chiusa, nessun comando inviato</h1>
        <p>Il rover è rimasto fermo per tutto il sol. {r.planned ? 'Il piano era pronto ma non è partito: ' : ''}premi “Invia al rover” prima che il conto alla rovescia finisca. La batteria intanto si è ricaricata.</p>
        <div className="actions"><button className="primary" onClick={() => mission.openPlanning()}>Pianifica il sol {r.sol + 1}</button></div>
      </section>
    );
  }
  const next = mission.sol + (r.safe ? 2 : 1);
  const f = r.failure ? FAILURES[r.failure.reason] : r.reached ? null : r.stuck ? FAILURES.stuck : r.miss > 3 ? FAILURES.astray : null;
  const tone = r.lost ? 'bad' : r.reached ? 'good' : f ? 'warn' : '';
  const title = r.reached ? `Obiettivo raggiunto al sol ${r.sol}` : f ? f.title : 'Piano completato';
  const text = r.lost ? f.advice
    : r.reached ? 'Il rover è accanto al masso. Puoi puntare al prossimo, più lontano.'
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
      {r.aboard > 0 && <p className="warn">Foto ancora a bordo: {r.aboard}. Partiranno con il prossimo “Trasmetti”.</p>}
      <p className="note"><span className="swatch planned" /> previsto <span className="swatch driven" /> reale · arrivo a {meters(r.miss)} dal punto previsto</p>
      <div className="actions">
        {!r.lost && <button className="primary" onClick={() => mission.openPlanning()}>{r.reached ? `Nuovo obiettivo, sol ${next}` : `Pianifica il sol ${next}`}</button>}
        {(r.lost || r.reached) && <button className={r.lost ? 'primary' : ''} onClick={() => mission.restart()}>Ricomincia da capo</button>}
      </div>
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
