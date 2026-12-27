// The working day at true scale: battery through the hours (forecast and, during the run, reality), orbiter passes,
// and when each command happens.
import { useState } from 'react';
import { DAY_START, DAY_END, clockText } from '../sim/sol.js';
import { SAFE_LEVEL, level } from '../sim/systems.js';
import { t } from '../i18n/index.js';
import { percent } from './format.js';

const x = (hour) => ((Math.min(Math.max(hour, DAY_START), DAY_END) - DAY_START) / (DAY_END - DAY_START)) * 100;
const y = (level) => 100 - level * 78; // the top is left to the names of the orbiters
const line = (points) => points.map((p, i) => `${i ? 'L' : 'M'}${x(p.hour).toFixed(2)} ${y(p.level).toFixed(2)}`).join('');
const HOURS = Array.from({ length: DAY_END - DAY_START + 1 }, (_, i) => DAY_START + i);
const TONES = ['', 'warn', 'bad'];

function valueAt(points, hour) {
  const i = points.findIndex((p) => p.hour >= hour);
  if (i < 0) return null;
  if (i === 0) return points[0].level;
  const a = points[i - 1], b = points[i], t = b.hour > a.hour ? (hour - a.hour) / (b.hour - a.hour) : 1;
  return a.level + (b.level - a.level) * t;
}

/** away: the rover is out of sight, there is only the forecast to show. */
export function DayChart({ mission, away = false }) {
  const [at, setAt] = useState(null);
  const { forecast, systems, sequencer: q, def } = mission, last = def.storm && mission.sol >= def.sols ? systems.passes.at(-1) : null, real = q && !away ? [...q.history, { hour: systems.hour, level: level(systems) }] : null;
  const path = line(forecast.history), tone = forecast.dusk < SAFE_LEVEL ? 'bad' : '';
  const planned = at === null ? null : valueAt(forecast.history, at), happened = at === null || !real ? null : valueAt(real, at);
  const move = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    setAt(DAY_START + Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * (DAY_END - DAY_START));
  };
  return (
    <div className="day" role="img" aria-label={`${t('Battery forecast at the end of the sol')}: ${percent(forecast.dusk)}`}>
      <div className="plot" onPointerMove={move} onPointerLeave={() => setAt(null)}>
        {systems.passes.map((p) => (
          <div key={p.name} className="orbiter" style={{ left: `${x(p.start)}%`, width: `${x(p.end) - x(p.start)}%` }}><span>{p.name} {clockText(p.start)}{p === last ? ` · ${t('last')}` : ''}</span></div>
        ))}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          <path className="limit" d={`M0 ${y(SAFE_LEVEL)}H100`} />
          <path className="area" d={`${path}L100 100L${x(forecast.history[0].hour)} 100Z`} />
          <path className="planned" d={path} />
          {away && <path className="now" d={`M${x(systems.hour).toFixed(2)} 0V100`} />}
          {real && <path className="real" d={line(real)} />}
        </svg>
        <span className="limit-name" style={{ top: `${y(SAFE_LEVEL)}%` }}>{t('limit')} {percent(SAFE_LEVEL)}</span>
        <span className={`last ${tone}`} style={{ top: `${Math.max(18, y(forecast.dusk))}%` }}>{percent(forecast.dusk)}</span>
        {at !== null && planned !== null && (
          <div className="cross" style={{ left: `${x(at)}%` }}>
            <div className={x(at) > 75 ? 'left' : ''}>
              <b>{clockText(at)}</b><br />{t('Battery')} {percent(planned)}{happened !== null && <><br />{t('Actual')} {percent(happened)}</>}
            </div>
          </div>
        )}
      </div>
      <div className="blocks">
        {forecast.results.map((r, i) => !r.skipped && r.to > r.from && (
          <i key={mission.commands[i]?.id ?? i} className={TONES[r.risk]} style={{ left: `${x(r.from)}%`, width: `${Math.max(x(r.to) - x(r.from), 0.4)}%` }} />
        ))}
      </div>
      <div className="hours">{HOURS.map((h) => <span key={h} style={{ left: `${x(h)}%` }}>{h}</span>)}</div>
      <span className="name">{t('Battery')}</span>
    </div>
  );
}

export function Battery({ level }) {
  const tone = level < SAFE_LEVEL ? 'bad' : level < 0.4 ? 'warn' : '';
  return (
    <span className="battery stat" title={t('Battery')}>
      <span className={`cell ${tone}`}><i style={{ width: `${level * 100}%` }} /></span><b className={tone}>{percent(level)}</b>
    </span>
  );
}
