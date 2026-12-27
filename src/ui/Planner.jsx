// Planning: the command timeline at the bottom and the forecast at the side.
import { MEMORY, PHOTOS, SAFE_LEVEL, SAMPLE, stored } from '../sim/systems.js';
import { clockText } from '../sim/sol.js';
import { DayChart } from './DayChart.jsx';
import { t } from '../i18n/index.js';
import { MODES, FORECAST_PROBLEMS, NOTES, commandName, degrees, hours, meters, num, percent } from './format.js';

const TONES = ['', 'warn', 'bad'];
const range = (kind, sight = 1) => Math.round(PHOTOS[kind].reach * sight);
const HINTS = {
  wait: () => t('The rover sleeps: the batteries recharge while the air warms up.'),
  turn: () => t('On sand the wheels dig in: use it where the ground is light.'),
  photo: ({ kind }, { storm }) => t(storm?.sight < 0.95
    ? '{size} Mbit. Once on Earth, it shows hazards and rocks up to {range} m away: dust shortens the view.'
    : '{size} Mbit. Once on Earth, it shows hazards and rocks up to {range} m away, wherever there is a clear view.', { size: PHOTOS[kind].size, range: range(kind, storm?.sight) }),
  relay: () => t('Sleeps until the next orbiter pass, then sends everything to Earth, oldest data first.'),
  sample: () => t('Arm and drill: {minutes} minutes and {size} Mbit. The rock must be in front, less than 2 m away, on a slope below {tilt}°.', SAMPLE),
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
          {mission.moving ? t('Click the new point…') : t('Move point')}
        </button>
      )}
      {type === 'turn' && [-45, -15, 15, 45].map((a) => (
        <button key={a} onClick={() => set({ angle: clampTurn(command.angle + (a * Math.PI) / 180, a) })}>{a > 0 ? '↺' : '↻'} {Math.abs(a)}°</button>
      ))}
      {type === 'wait' && [-60, -15, 15, 60].map((m) => (
        <button key={m} disabled={command.minutes + m < 15 || command.minutes + m > 480} onClick={() => set({ minutes: command.minutes + m })}>{m > 0 ? '+' : '−'} {Math.abs(m)} min</button>
      ))}
      {HINTS[type] && <span className="hint">{HINTS[type](command, mission)}</span>}
      <span className="gap" />
      <button disabled={index === 0} onClick={() => mission.shift(id, -1)} aria-label={t('Move earlier')}>←</button>
      <button disabled={index === mission.commands.length - 1} onClick={() => mission.shift(id, 1)} aria-label={t('Move later')}>→</button>
      <button className="remove" onClick={() => mission.remove(id)}>{t('Delete')}</button>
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
      <span className="caption">{t('Driving')}</span>
      <div className="segments">
        {Object.entries(MODES).map(([key, { name, hint }]) => (
          <button key={key} className={key === mode ? 'on' : ''} title={t(hint)} onClick={() => choose(key)}>{t(name)}</button>
        ))}
      </div>
      <span className="hint">{t(MODES[mode].hint)}</span>
      <span className="gap" />
      <button className={session.hazards ? 'on' : ''} onClick={() => session.toggleHazards()} title={t('From the rover’s photos: amber means caution, red means avoid')}>
        {t('Hazards')}<i className="key care" /><i className="key avoid" /><kbd>M</kbd>
      </button>
      <button disabled={!way || mission.full} onClick={() => mission.followSuggestion()} title={t('The dotted route on the ground: it avoids the known hazards')}>
        {t('Safe route')}{way ? ` · ${meters(way.length)}` : ''}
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
        {!commands.length && <p className="empty">{t('The plan is empty. Click on the ground to tell the rover where to go.')}</p>}
        {commands.map((c, i) => {
          const r = forecast.results[i], log = away ? null : sequencer?.log[i];
          const status = log ? log.status : r.skipped ? 'skipped' : !away ? '' : hour >= r.to ? 'over' : hour >= r.from ? 'running' : 'pending'; // out of sight: by the clock
          return (
            <button
              key={c.id} className={`clip ${status} ${log ? '' : TONES[Math.max(r.risk, r.note ? 1 : 0)]} ${c.id === mission.selected ? 'on' : ''}`}
              style={{ flexGrow: Math.max(r.duration, 240) }} disabled={!planning} onClick={() => mission.select(c.id)}
            >
              <b>{i + 1}</b><span>{commandName(c)}</span><i>{r.skipped ? t('not run') : NOTES[(log ?? r).note] ? t(NOTES[(log ?? r).note]) : `${clockText(r.from)} · ${hours(r.duration)}`}</i>
            </button>
          );
        })}
      </div>
      <DayChart mission={mission} away={away} />
      {planning && selected >= 0 && <Editor mission={mission} command={commands[selected]} index={selected} />}
      {planning && (
        <div className="actions">
          <button disabled={mission.full} onClick={() => add({ type: 'turn', angle: Math.PI / 4 })}>+ {t('Turn')}</button>
          <button disabled={mission.full} onClick={() => add({ type: 'wait', minutes: 60 })}>+ {t('Wait')}</button>
          <button disabled={mission.full} onClick={() => add({ type: 'photo', kind: 'navcam' })}>+ {t('Navcam')}</button>
          <button disabled={mission.full} onClick={() => add({ type: 'photo', kind: 'panorama' })}>+ {t('Panorama')}</button>
          {mission.def.sample && <button disabled={mission.full || !!mission.systems.sampled || commands.some((c) => c.type === 'sample')} onClick={() => add({ type: 'sample' })}>+ {t('Sample')}</button>}
          <button disabled={mission.full} onClick={() => add({ type: 'relay' })}>+ {t('Send data')}</button>
          <button disabled={!commands.length} onClick={() => mission.edit(() => mission.clearPlan())}>{t('Clear')}</button>
          <span className="gap" />
          <button className="primary" disabled={!commands.length} onClick={() => mission.send()}>{t('Send to rover')}</button>
        </div>
      )}
    </section>
  );
}

/** What the plan does for the sample: [text, tone], or null when the drive says it all. */
function sampleVerdict({ def, commands }, f) {
  if (!def.sample) return null;
  const failed = f.results.findIndex((r, i) => commands[i].type === 'sample' && !r.skipped && r.note);
  if (failed >= 0) return [`${failed + 1}. ${t('The sample will fail')}: ${t(NOTES[f.results[failed].note])}`, 'warn'];
  const data = f.memory.find((k) => k.kind === 'sample');
  if (!data) return null;
  return data.sent >= data.size ? [t('Sample collected, data on Earth'), 'good'] : [t('Sample on board: {size} Mbit still to send', { size: num(data.size - data.sent) }), 'warn'];
}

export function Forecast({ mission }) {
  const { forecast: f, commands, goal, def } = mission, sampling = sampleVerdict(mission, f);
  if (!commands.length) return null;
  const left = Math.hypot(goal.x - f.end.x, goal.z - f.end.z), unsafe = f.dusk < SAFE_LEVEL && !(def.storm && mission.sol >= def.sols), there = left < mission.radius;
  const heat = f.results.reduce((n, r) => n + r.heat, 0), aboard = stored(f), data = f.memory.length;
  const drive = commands.findLastIndex((c) => c.type === 'drive');
  const blind = drive >= 0 && !there && !commands.slice(drive).some((c) => c.type === 'photo');
  const rows = [
    [t('Distance'), meters(f.travelled)],
    [t('Commands end at'), clockText(f.finish)],
    heat > 60 && [def.sample ? t('Heating') : t('Motor heating'), hours(heat)],
    [t('Battery at end of sol'), `${percent(f.dusk)}`, unsafe ? 'bad' : f.dusk < SAFE_LEVEL + 0.1 ? 'warn' : ''],
    [t('Maximum tilt'), degrees((f.maxTilt * Math.PI) / 180), f.maxTilt > 27 ? 'bad' : f.maxTilt > 18 ? 'warn' : ''],
    [t('Maximum slip'), `${percent(f.maxSlip)}`, f.maxSlip > 0.8 ? 'bad' : f.maxSlip > 0.4 ? 'warn' : ''],
    f.wear > 0.005 && [t('Wheel wear'), `${percent(f.wear)}`, f.wear > 0.3 ? 'bad' : f.wear > 0.1 ? 'warn' : ''],
    [t('Unseen ground'), `${percent(f.unknown)}`, f.unknown > 0.5 ? 'warn' : ''],
    data > 0 && [def.sample ? t('Data not sent') : t('Photos not sent'), `${num(aboard)} / ${MEMORY} Mbit`, aboard > 0 ? 'warn' : ''],
  ].filter(Boolean);
  return (
    <section className="forecast panel">
      <h2>{t('Forecast')}</h2>
      {f.problem ? <p className="verdict bad">{f.problem.index + 1}. {t(FORECAST_PROBLEMS[f.problem.reason])}</p>
        : unsafe ? <p className="verdict bad">{t('Battery too low at the end of the sol: safe mode, you lose the next sol')}</p>
          : sampling ? <p className={`verdict ${sampling[1]}`}>{sampling[0]}</p>
          : f.rock ? <p className="verdict warn">{f.rock.index + 1}. {t('Passes close to a tall rock: go around it or follow the safe route')}</p>
            : there && f.unknown > 0.2 ? <p className="verdict warn">{t('It gets there, if the unseen ground ({part}) hides nothing', { part: percent(f.unknown) })}</p>
            : there ? <p className="verdict good">{def.sample ? t('It arrives next to the rock') : t('It reaches the target')}</p>
              : <p className="verdict">{t('It stops {distance} from the target', { distance: meters(left) })}</p>}
      <Rows rows={rows} />
      {heat > 60 && <p className="note">{t('The motors are cold in the morning. If you start later, heating costs less.')}</p>}
      {blind && <p className="note">{t('No photo at the end of the drive: tomorrow you will plan on unseen ground.')}</p>}
      {aboard > 0 && <p className="note">{def.sample ? t('Photos and sample data only count once they are complete on Earth:') : t('Photos only count once they are complete on Earth:')} {commands.some((c) => c.type === 'relay') ? t('one pass is not enough, add another “Send data”.') : t('add “Send data”.')}</p>}
      {f.unknown > 0.05 && <p className="note">{t('Dashed: only seen from orbit, so small rocks and soft sand are missing.')}</p>}
    </section>
  );
}

export const Rows = ({ rows }) => (
  <dl>{rows.map(([name, value, tone = '']) => <div key={name}><dt>{name}</dt><dd className={tone}>{value}</dd></div>)}</dl>
);
