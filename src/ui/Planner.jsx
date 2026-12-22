// Planning: the command timeline at the bottom and the forecast at the side.
import { WINDOW } from '../sim/commands.js';
import { MODES, FORECAST_PROBLEMS, commandName, degrees, hours, meters, num } from './format.js';

const TONES = ['', 'warn', 'bad'];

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
      {type === 'wait' && [-15, 15].map((m) => (
        <button key={m} disabled={command.minutes + m < 15 || command.minutes + m > 120} onClick={() => set({ minutes: command.minutes + m })}>{m > 0 ? '+' : '−'} 15 min</button>
      ))}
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

function ModePicker({ mission }) {
  const selected = mission.commands.find((c) => c.id === mission.selected && c.type === 'drive');
  const mode = selected?.mode ?? mission.driveMode;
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
    </div>
  );
}

export function Timeline({ mission }) {
  const { commands, forecast, phase, sequencer } = mission, planning = phase === 'plan';
  const selected = commands.findIndex((c) => c.id === mission.selected);
  const over = forecast.duration > WINDOW;
  return (
    <section className="timeline panel">
      {planning && <ModePicker mission={mission} />}
      <div className="track">
        {!commands.length && <p className="empty">Il piano è vuoto. Clicca sul terreno per dire al rover dove andare.</p>}
        {commands.map((c, i) => {
          const r = forecast.results[i], log = sequencer?.log[i];
          const status = log ? log.status : r.skipped ? 'skipped' : '';
          return (
            <button
              key={c.id} className={`clip ${status} ${log ? '' : TONES[r.risk]} ${c.id === mission.selected ? 'on' : ''}`}
              style={{ flexGrow: Math.max(r.duration, 240) }} disabled={!planning} onClick={() => mission.select(c.id)}
            >
              <b>{i + 1}</b><span>{commandName(c)}</span><i>{r.skipped ? 'non eseguito' : hours(r.duration)}</i>
            </button>
          );
        })}
      </div>
      {planning && selected >= 0 && <Editor mission={mission} command={commands[selected]} index={selected} />}
      {planning && (
        <div className="actions">
          <button disabled={mission.full} onClick={() => mission.add({ type: 'turn', angle: Math.PI / 4 })}>+ Ruota</button>
          <button disabled={mission.full} onClick={() => mission.add({ type: 'wait', minutes: 30 })}>+ Attendi</button>
          <button disabled={!commands.length} onClick={() => mission.edit(() => mission.clearPlan())}>Svuota</button>
          <span className="gap" />
          <span className={`total ${over ? 'warn' : ''}`}>{hours(forecast.duration)} <em>di 4 h</em></span>
          <button className="primary" disabled={!commands.length} onClick={() => mission.send()}>Invia al rover</button>
        </div>
      )}
    </section>
  );
}

export function Forecast({ mission }) {
  const { forecast: f, commands, goal } = mission;
  if (!commands.length) return null;
  const left = Math.hypot(goal.x - f.end.x, goal.z - f.end.z), over = f.duration > WINDOW;
  const rows = [
    ['Percorso', meters(f.travelled)],
    ['Durata', hours(f.duration), over ? 'warn' : ''],
    ['Pendenza massima', degrees((f.maxTilt * Math.PI) / 180), f.maxTilt > 27 ? 'bad' : f.maxTilt > 18 ? 'warn' : ''],
    ['Slittamento massimo', `${num(f.maxSlip * 100)} %`, f.maxSlip > 0.8 ? 'bad' : f.maxSlip > 0.4 ? 'warn' : ''],
    ['Terreno mai visto', `${num(f.unknown * 100)} %`, f.unknown > 0.5 ? 'warn' : ''],
  ];
  return (
    <section className="forecast panel">
      <h2>Previsione</h2>
      {f.problem ? <p className="verdict bad">{f.problem.index + 1}. {FORECAST_PROBLEMS[f.problem.reason]}</p>
        : f.rock ? <p className="verdict warn">{f.rock.index + 1}. Passa sopra una roccia alta: aggirala o usa la guida autonoma</p>
        : left < 6 ? <p className="verdict good">Arriva all’obiettivo</p>
          : <p className="verdict">Si ferma a {meters(left)} dall’obiettivo</p>}
      <Rows rows={rows} />
      {over && <p className="note warn">Il rover lavora 4 ore per sol: il resto non verrà eseguito.</p>}
      {f.unknown > 0.05 && <p className="note">Tratteggio: visto solo dall’orbita. Rocce sotto il metro e sabbia soffice non compaiono nella previsione.</p>}
    </section>
  );
}

export const Rows = ({ rows }) => (
  <dl>{rows.map(([name, value, tone = '']) => <div key={name}><dt>{name}</dt><dd className={tone}>{value}</dd></div>)}</dl>
);
