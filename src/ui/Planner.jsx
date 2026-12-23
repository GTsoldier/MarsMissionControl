// Planning: the command timeline at the bottom and the forecast at the side.
import { MEMORY, PHOTOS, SAFE_LEVEL, SAMPLE, stored } from '../sim/systems.js';
import { clockText } from '../sim/sol.js';
import { DayChart } from './DayChart.jsx';
import { MODES, FORECAST_PROBLEMS, NOTES, commandName, degrees, hours, meters, num } from './format.js';

const TONES = ['', 'warn', 'bad'];
const range = (kind, sight = 1) => Math.round(PHOTOS[kind].reach * sight);
const HINTS = {
  wait: 'The rover sleeps: the batteries recharge while the air warms up.',
  turn: 'On sand the wheels dig in: use it where the ground is light.',
  photo: ({ kind }, { storm }) => `${PHOTOS[kind].size} Mbit. Once on Earth, it shows hazards and rocks up to ${range(kind, storm?.sight)} m away${storm?.sight < 0.95 ? ': dust shortens the view' : ', wherever there is a clear view'}.`,
  relay: 'Sleeps until the next orbiter pass, then sends everything to Earth, oldest data first.',
  sample: `Arm and drill: ${SAMPLE.minutes} minutes and ${SAMPLE.size} Mbit. The rock must be in front, less than 2 m away, on a slope below ${SAMPLE.tilt}°.`,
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
          {mission.moving ? 'Click the new point…' : 'Move point'}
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
      <button disabled={index === 0} onClick={() => mission.shift(id, -1)} aria-label="Move earlier">←</button>
      <button disabled={index === mission.commands.length - 1} onClick={() => mission.shift(id, 1)} aria-label="Move later">→</button>
      <button className="remove" onClick={() => mission.remove(id)}>Delete</button>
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
      <span className="caption">Driving</span>
      <div className="segments">
        {Object.entries(MODES).map(([key, { name, hint }]) => (
          <button key={key} className={key === mode ? 'on' : ''} title={hint} onClick={() => choose(key)}>{name}</button>
        ))}
      </div>
      <span className="hint">{MODES[mode].hint}</span>
      <span className="gap" />
      <button className={session.hazards ? 'on' : ''} onClick={() => session.toggleHazards()} title="From the rover’s photos: amber means caution, red means avoid">
        Hazards<i className="key care" /><i className="key avoid" /><kbd>M</kbd>
      </button>
      <button disabled={!way || mission.full} onClick={() => mission.followSuggestion()} title="The dotted route on the ground: it avoids the known hazards">
        Safe route{way ? ` · ${meters(way.length)}` : ''}
      </button>
    </div>
  );
}

export function Timeline({ mission, session }) {
  const { commands, forecast, phase, sequencer, systems: { hour } } = mission, { away } = session, planning = phase === 'plan';
  const selected = commands.findIndex((c) => c.id === mission.selected);
  const add = (command) => mission.add(command);
  return (
    <section className="timeline panel">
      {planning && <ModePicker mission={mission} session={session} />}
      <div className="track">
        {!commands.length && <p className="empty">The plan is empty. Click on the ground to tell the rover where to go.</p>}
        {commands.map((c, i) => {
          const r = forecast.results[i], log = away ? null : sequencer?.log[i];
          const status = log ? log.status : r.skipped ? 'skipped' : !away ? '' : hour >= r.to ? 'over' : hour >= r.from ? 'running' : 'pending'; // out of sight: by the clock
          return (
            <button
              key={c.id} className={`clip ${status} ${log ? '' : TONES[Math.max(r.risk, r.note ? 1 : 0)]} ${c.id === mission.selected ? 'on' : ''}`}
              style={{ flexGrow: Math.max(r.duration, 240) }} disabled={!planning} onClick={() => mission.select(c.id)}
            >
              <b>{i + 1}</b><span>{commandName(c)}</span><i>{r.skipped ? 'not run' : NOTES[(log ?? r).note] ?? `${clockText(r.from)} · ${hours(r.duration)}`}</i>
            </button>
          );
        })}
      </div>
      <DayChart mission={mission} away={away} />
      {planning && selected >= 0 && <Editor mission={mission} command={commands[selected]} index={selected} />}
      {planning && (
        <div className="actions">
          <button disabled={mission.full} onClick={() => add({ type: 'turn', angle: Math.PI / 4 })}>+ Turn</button>
          <button disabled={mission.full} onClick={() => add({ type: 'wait', minutes: 60 })}>+ Wait</button>
          <button disabled={mission.full} onClick={() => add({ type: 'photo', kind: 'navcam' })}>+ Navcam</button>
          <button disabled={mission.full} onClick={() => add({ type: 'photo', kind: 'panorama' })}>+ Panorama</button>
          {mission.def.sample && <button disabled={mission.full || !!mission.systems.sampled || commands.some((c) => c.type === 'sample')} onClick={() => add({ type: 'sample' })}>+ Sample</button>}
          <button disabled={mission.full} onClick={() => add({ type: 'relay' })}>+ Send data</button>
          <button disabled={!commands.length} onClick={() => mission.edit(() => mission.clearPlan())}>Clear</button>
          <span className="gap" />
          <button className="primary" disabled={!commands.length} onClick={() => mission.send()}>Send to rover</button>
        </div>
      )}
    </section>
  );
}

/** What the plan does for the sample: [text, tone], or null when the drive says it all. */
function sampleVerdict({ def, commands }, f) {
  if (!def.sample) return null;
  const failed = f.results.findIndex((r, i) => commands[i].type === 'sample' && !r.skipped && r.note);
  if (failed >= 0) return [`${failed + 1}. The sample will fail: ${NOTES[f.results[failed].note]}`, 'warn'];
  const data = f.memory.find((k) => k.kind === 'sample');
  if (!data) return null;
  return data.sent >= data.size ? ['Sample collected, data on Earth', 'good'] : [`Sample on board: ${num(data.size - data.sent)} Mbit still to send`, 'warn'];
}

export function Forecast({ mission }) {
  const { forecast: f, commands, goal, def } = mission, sampling = sampleVerdict(mission, f);
  if (!commands.length) return null;
  const left = Math.hypot(goal.x - f.end.x, goal.z - f.end.z), unsafe = f.dusk < SAFE_LEVEL && !(def.storm && mission.sol >= def.sols), there = left < mission.radius;
  const heat = f.results.reduce((n, r) => n + r.heat, 0), aboard = stored(f), data = f.memory.length;
  const drive = commands.findLastIndex((c) => c.type === 'drive');
  const blind = drive >= 0 && !there && !commands.slice(drive).some((c) => c.type === 'photo');
  const rows = [
    ['Distance', meters(f.travelled)],
    ['Commands end at', clockText(f.finish)],
    heat > 60 && [def.sample ? 'Heating' : 'Motor heating', hours(heat)],
    ['Battery at end of sol', `${num(f.dusk * 100)}%`, unsafe ? 'bad' : f.dusk < SAFE_LEVEL + 0.1 ? 'warn' : ''],
    ['Maximum tilt', degrees((f.maxTilt * Math.PI) / 180), f.maxTilt > 27 ? 'bad' : f.maxTilt > 18 ? 'warn' : ''],
    ['Maximum slip', `${num(f.maxSlip * 100)}%`, f.maxSlip > 0.8 ? 'bad' : f.maxSlip > 0.4 ? 'warn' : ''],
    f.wear > 0.005 && ['Wheel wear', `${num(f.wear * 100)}%`, f.wear > 0.3 ? 'bad' : f.wear > 0.1 ? 'warn' : ''],
    ['Unseen ground', `${num(f.unknown * 100)}%`, f.unknown > 0.5 ? 'warn' : ''],
    data > 0 && [def.sample ? 'Data not sent' : 'Photos not sent', `${num(aboard)} / ${MEMORY} Mbit`, aboard > 0 ? 'warn' : ''],
  ].filter(Boolean);
  return (
    <section className="forecast panel">
      <h2>Forecast</h2>
      {f.problem ? <p className="verdict bad">{f.problem.index + 1}. {FORECAST_PROBLEMS[f.problem.reason]}</p>
        : unsafe ? <p className="verdict bad">Battery too low at the end of the sol: safe mode, you lose the next sol</p>
          : sampling ? <p className={`verdict ${sampling[1]}`}>{sampling[0]}</p>
          : f.rock ? <p className="verdict warn">{f.rock.index + 1}. Passes close to a tall rock: go around it or follow the safe route</p>
            : there && f.unknown > 0.2 ? <p className="verdict warn">It gets there, if the unseen ground ({num(f.unknown * 100)}%) hides nothing</p>
            : there ? <p className="verdict good">{def.sample ? 'It arrives next to the rock' : 'It reaches the target'}</p>
              : <p className="verdict">It stops {meters(left)} from the target</p>}
      <Rows rows={rows} />
      {heat > 60 && <p className="note">The motors are cold in the morning. If you start later, heating costs less.</p>}
      {blind && <p className="note">No photo at the end of the drive: tomorrow you will plan on unseen ground.</p>}
      {aboard > 0 && <p className="note">{def.sample ? 'Photos and sample data' : 'Photos'} only count once they are complete on Earth: {commands.some((c) => c.type === 'relay') ? 'one pass is not enough, add another “Send data”.' : 'add “Send data”.'}</p>}
      {f.unknown > 0.05 && <p className="note">Dashed: only seen from orbit, so small rocks and soft sand are missing.</p>}
    </section>
  );
}

export const Rows = ({ rows }) => (
  <dl>{rows.map(([name, value, tone = '']) => <div key={name}><dt>{name}</dt><dd className={tone}>{value}</dd></div>)}</dl>
);
