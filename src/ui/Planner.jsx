// Planning: the command timeline at the bottom and the forecast at the side.
import { MEMORY, PHOTOS, SAFE_LEVEL, SAMPLE, stored } from '../sim/systems.js';
import { clockText } from '../sim/sol.js';
import { DayChart } from './DayChart.jsx';
import { MODES, FORECAST_PROBLEMS, NOTES, commandName, degrees, hours, meters, num } from './format.js';

const TONES = ['', 'warn', 'bad'];
const range = (kind, sight = 1) => Math.round(PHOTOS[kind].reach * sight);
const HINTS = {
  wait: 'Il rover dorme: ricarica le batterie, e intanto l’aria si scalda.',
  turn: 'Sulla sabbia scava: usalo dove il terreno è chiaro.',
  photo: ({ kind }, { storm }) => `${PHOTOS[kind].size} Mbit. Una volta trasmessa, mostra rischi e rocce fino a ${range(kind, storm?.sight)} m${storm?.sight < 0.95 ? ': la polvere accorcia la vista' : ', dove arriva lo sguardo'}.`,
  relay: 'Aspetta il prossimo orbiter dormendo, poi invia tutto a Terra: prima i dati più vecchi.',
  sample: `Braccio e trapano: ${SAMPLE.minutes} minuti e ${SAMPLE.size} Mbit. Serve la roccia a meno di 2 m, davanti, e terreno sotto i ${SAMPLE.tilt}°.`,
};

function Editor({ mission, command, index }) {
  const { id, type } = command;
  const set = (values) => mission.change(id, values);
  return (
    <div className="editor">
      <span className="tag">{index + 1}</span>
      <strong>{commandName(command)}</strong>
      {type === 'drive' && (
        <button className={mission.moving ? 'on' : ''} onClick={() => mission.startMoving()}>
          {mission.moving ? 'Clicca il nuovo punto…' : 'Sposta punto'}
        </button>
      )}
      {type === 'turn' && [-45, -15, 15, 45].map((a) => (
        <button key={a} onClick={() => set({ angle: clampTurn(command.angle + (a * Math.PI) / 180, a) })}>{a > 0 ? '↺' : '↻'} {Math.abs(a)}°</button>
      ))}
      {type === 'wait' && [-60, -15, 15, 60].map((m) => (
        <button key={m} disabled={command.minutes + m < 15 || command.minutes + m > 480} onClick={() => set({ minutes: command.minutes + m })}>{m > 0 ? '+' : '−'} {Math.abs(m)} min</button>
      ))}
      {HINTS[type] && <span className="hint">{typeof HINTS[type] === 'function' ? HINTS[type](command, mission) : HINTS[type]}</span>}
      <span className="gap" />
      <button disabled={index === 0} onClick={() => mission.shift(id, -1)} aria-label="Anticipa">←</button>
      <button disabled={index === mission.commands.length - 1} onClick={() => mission.shift(id, 1)} aria-label="Posticipa">→</button>
      <button className="remove" onClick={() => mission.remove(id)}>Elimina</button>
    </div>
  );
}
/** Within half a turn, and never zero. */
function clampTurn(angle, step) {
  const a = Math.min(Math.PI, Math.max(-Math.PI, angle));
  return Math.abs(a) < 0.02 ? (Math.sign(step) * Math.PI) / 12 : a;
}

function ModePicker({ mission, session }) {
  const selected = mission.commands.find((c) => c.id === mission.selected && c.type === 'drive');
  const mode = selected?.mode ?? mission.driveMode;
  const { suggestion: way } = mission;
  const choose = (m) => {
    if (selected) mission.change(selected.id, { mode: m });
    else { mission.driveMode = m; mission.emit(); }
  };
  return (
    <div className="modes">
      <span className="caption">Guida</span>
      <div className="segments">
        {Object.entries(MODES).map(([key, { name, hint }]) => (
          <button key={key} className={key === mode ? 'on' : ''} title={hint} onClick={() => choose(key)}>{name}</button>
        ))}
      </div>
      <span className="hint">{MODES[mode].hint}</span>
      <span className="gap" />
      <button className={session.hazards ? 'on' : ''} onClick={() => session.toggleHazards()} title="Dalle foto del rover: ambra attenzione, rosso evita">
        Rischi<i className="key care" /><i className="key avoid" /><kbd>M</kbd>
      </button>
      <button disabled={!way || mission.full} onClick={() => mission.followSuggestion()} title="Il percorso punteggiato sul terreno: evita i rischi noti">
        Percorso sicuro{way ? ` · ${meters(way.length)}` : ''}
      </button>
    </div>
  );
}

export function Timeline({ mission, session }) {
  const { commands, forecast, phase, sequencer } = mission, planning = phase === 'plan';
  const selected = commands.findIndex((c) => c.id === mission.selected);
  const add = (command) => mission.add(command);
  return (
    <section className="timeline panel">
      {planning && <ModePicker mission={mission} session={session} />}
      <div className="track">
        {!commands.length && <p className="empty">Il piano è vuoto. Clicca sul terreno per dire al rover dove andare.</p>}
        {commands.map((c, i) => {
          const r = forecast.results[i], log = sequencer?.log[i];
          const status = log ? log.status : r.skipped ? 'skipped' : '';
          return (
            <button
              key={c.id} className={`clip ${status} ${log ? '' : TONES[Math.max(r.risk, r.note ? 1 : 0)]} ${c.id === mission.selected ? 'on' : ''}`}
              style={{ flexGrow: Math.max(r.duration, 240) }} disabled={!planning} onClick={() => mission.select(c.id)}
            >
              <b>{i + 1}</b><span>{commandName(c)}</span><i>{r.skipped ? 'non eseguito' : NOTES[(log ?? r).note] ?? `${clockText(r.from)} · ${hours(r.duration)}`}</i>
            </button>
          );
        })}
      </div>
      <DayChart mission={mission} />
      {planning && selected >= 0 && <Editor mission={mission} command={commands[selected]} index={selected} />}
      {planning && (
        <div className="actions">
          <button disabled={mission.full} onClick={() => add({ type: 'turn', angle: Math.PI / 4 })}>+ Ruota</button>
          <button disabled={mission.full} onClick={() => add({ type: 'wait', minutes: 60 })}>+ Attendi</button>
          <button disabled={mission.full} onClick={() => add({ type: 'photo', kind: 'navcam' })}>+ Navcam</button>
          <button disabled={mission.full} onClick={() => add({ type: 'photo', kind: 'panorama' })}>+ Panorama</button>
          {mission.def.sample && <button disabled={mission.full || !!mission.systems.sampled || commands.some((c) => c.type === 'sample')} onClick={() => add({ type: 'sample' })}>+ Campione</button>}
          <button disabled={mission.full} onClick={() => add({ type: 'relay' })}>+ Trasmetti</button>
          <button disabled={!commands.length} onClick={() => mission.edit(() => mission.clearPlan())}>Svuota</button>
          <span className="gap" />
          <button className="primary" disabled={!commands.length} onClick={() => mission.send()}>Invia al rover</button>
        </div>
      )}
    </section>
  );
}

/** What the plan does for the sample: [text, tone], or null when the drive says it all. */
function sampleVerdict({ def, commands }, f) {
  if (!def.sample) return null;
  const failed = f.results.findIndex((r, i) => commands[i].type === 'sample' && !r.skipped && r.note);
  if (failed >= 0) return [`${failed + 1}. Il campione non riesce: ${NOTES[f.results[failed].note]}`, 'warn'];
  const data = f.memory.find((k) => k.kind === 'sample');
  if (!data) return null;
  return data.sent >= data.size ? ['Campione prelevato e dati a Terra', 'good'] : [`Campione a bordo: mancano ${num(data.size - data.sent)} Mbit da inviare`, 'warn'];
}

export function Forecast({ mission }) {
  const { forecast: f, commands, goal, def } = mission, sampling = sampleVerdict(mission, f);
  if (!commands.length) return null;
  const left = Math.hypot(goal.x - f.end.x, goal.z - f.end.z), unsafe = f.dusk < SAFE_LEVEL && !(def.storm && mission.sol >= def.sols), there = left < mission.radius;
  const heat = f.results.reduce((n, r) => n + r.heat, 0), aboard = stored(f), data = f.memory.length;
  const drive = commands.findLastIndex((c) => c.type === 'drive');
  const blind = drive >= 0 && !there && !commands.slice(drive).some((c) => c.type === 'photo');
  const rows = [
    ['Percorso', meters(f.travelled)],
    ['Fine dei comandi', clockText(f.finish)],
    heat > 60 && [def.sample ? 'Riscaldamento' : 'Riscaldamento motori', hours(heat)],
    ['Batteria a fine sol', `${num(f.dusk * 100)} %`, unsafe ? 'bad' : f.dusk < SAFE_LEVEL + 0.1 ? 'warn' : ''],
    ['Pendenza massima', degrees((f.maxTilt * Math.PI) / 180), f.maxTilt > 27 ? 'bad' : f.maxTilt > 18 ? 'warn' : ''],
    ['Slittamento massimo', `${num(f.maxSlip * 100)} %`, f.maxSlip > 0.8 ? 'bad' : f.maxSlip > 0.4 ? 'warn' : ''],
    f.wear > 0.005 && ['Usura delle ruote', `${num(f.wear * 100)} %`, f.wear > 0.3 ? 'bad' : f.wear > 0.1 ? 'warn' : ''],
    ['Terreno mai visto', `${num(f.unknown * 100)} %`, f.unknown > 0.5 ? 'warn' : ''],
    data > 0 && [def.sample ? 'Dati non inviati' : 'Foto non inviate', `${num(aboard)} / ${MEMORY} Mbit`, aboard > 0 ? 'warn' : ''],
  ].filter(Boolean);
  return (
    <section className="forecast panel">
      <h2>Previsione</h2>
      {f.problem ? <p className="verdict bad">{f.problem.index + 1}. {FORECAST_PROBLEMS[f.problem.reason]}</p>
        : unsafe ? <p className="verdict bad">Batteria troppo bassa a fine sol: safe mode, perdi il sol dopo</p>
          : sampling ? <p className={`verdict ${sampling[1]}`}>{sampling[0]}</p>
          : f.rock ? <p className="verdict warn">{f.rock.index + 1}. Passa vicino a una roccia alta: aggirala o segui il percorso sicuro</p>
            : there && f.unknown > 0.2 ? <p className="verdict warn">Arriva, se il terreno mai visto ({num(f.unknown * 100)} %) non nasconde nulla</p>
            : there ? <p className="verdict good">{def.sample ? 'Arriva accanto alla roccia' : 'Arriva all’obiettivo'}</p>
              : <p className="verdict">Si ferma a {meters(left)} dall’obiettivo</p>}
      <Rows rows={rows} />
      {heat > 60 && <p className="note">Al mattino i motori sono freddi. Se parti più tardi, il riscaldamento costa meno.</p>}
      {blind && <p className="note">Non fotografi il punto d’arrivo: domani pianifichi su terreno mai visto.</p>}
      {aboard > 0 && <p className="note">{def.sample ? 'Foto e campione contano' : 'Le foto contano'} solo quando arrivano {def.sample ? 'interi' : 'intere'} a Terra: {commands.some((c) => c.type === 'relay') ? 'un passaggio non basta, serve un altro “Trasmetti”.' : 'aggiungi un “Trasmetti”.'}</p>}
      {f.unknown > 0.05 && <p className="note">Tratteggio: visto solo dall’orbita, senza rocce piccole e sabbia soffice.</p>}
    </section>
  );
}

export const Rows = ({ rows }) => (
  <dl>{rows.map(([name, value, tone = '']) => <div key={name}><dt>{name}</dt><dd className={tone}>{value}</dd></div>)}</dl>
);
