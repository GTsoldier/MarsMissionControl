// The pictures of the rover, browsed like a film roll: thumbnails in the report, and the viewer.
import { useEffect, useRef } from 'react';
import { clockText } from '../sim/sol.js';
import { t } from '../i18n/index.js';
import { PHOTO_NAMES } from './format.js';

export const photoName = ({ kind, shot }) => (kind === 'hazcam' ? t(shot?.side === 'rear' ? 'Hazcam, rear' : 'Hazcam, front') : t(PHOTO_NAMES[kind]));

export function FilmRoll({ photos, session }) {
  const { album } = session.mission;
  const list = photos.filter((p) => p.shot?.url);
  if (!list.length) return null;
  return (
    <div className="roll">
      {list.map((p) => (
        <button key={p.shot.id} className={p.kind} onClick={() => session.view(album.indexOf(p))}>
          <img src={p.shot.url} alt={`${photoName(p)}, sol ${p.sol}`} />
          <span>{photoName(p)}</span>
        </button>
      ))}
    </div>
  );
}

/** One picture at a time, as tall as it fits: the wide ones scroll sideways, by dragging or with the wheel. */
export function Viewer({ session }) {
  const { album } = session.mission, at = session.viewing, photo = album[at], frame = useRef(null), drag = useRef(null), moved = useRef(0);
  useEffect(() => {
    const onKey = (e) => {
      if (!['Escape', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape') session.view(null); else session.view(session.viewing + (e.key === 'ArrowLeft' ? -1 : 1));
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [session]);
  const centre = () => { const f = frame.current; if (f) f.scrollLeft = (f.scrollWidth - f.clientWidth) / 2; };
  useEffect(centre, [at]);
  if (!photo?.shot?.url) return null;
  // A click beside the picture closes it; a drag that ends there does not.
  const leave = (e) => {
    const { left, right, top, bottom } = frame.current.firstElementChild.getBoundingClientRect(), inside = e.clientX >= left && e.clientX <= right && e.clientY >= top && e.clientY <= bottom;
    if (drag.current !== null && moved.current < 6 && !inside) session.view(null);
    drag.current = null;
  };
  const slide = (e) => { if (drag.current !== null) { moved.current += Math.abs(drag.current - e.clientX); frame.current.scrollLeft += drag.current - e.clientX; drag.current = e.clientX; } };
  return (
    <section className="viewer" role="dialog" aria-label={t('Rover photos')} onClick={(e) => { if (e.target === e.currentTarget || e.target.tagName === 'HEADER') session.view(null); }}>
      <header>
        <strong>{photoName(photo)}</strong>
        <span className="caption">Sol {photo.sol} · {clockText(photo.hour)}</span>
        <span className="gap" />
        <span className="caption">{t('{n} of {total}', { n: at + 1, total: album.length })}</span>
        <button disabled={at === 0} onClick={() => session.view(at - 1)} aria-label={t('Previous photo')}>←</button>
        <button disabled={at === album.length - 1} onClick={() => session.view(at + 1)} aria-label={t('Next photo')}>→</button>
        <button onClick={() => session.view(null)}>{t('Close')} <kbd>Esc</kbd></button>
      </header>
      <div
        className="frame" ref={frame}
        onPointerDown={(e) => { drag.current = e.clientX; moved.current = 0; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={slide} onPointerUp={leave} onPointerCancel={() => { drag.current = null; }}
        onWheel={(e) => { frame.current.scrollLeft += e.deltaY + e.deltaX; }}
      >
        <img src={photo.shot.url} alt={`${photoName(photo)}, sol ${photo.sol}, ${clockText(photo.hour)}`} draggable={false} onLoad={centre} />
      </div>
    </section>
  );
}
