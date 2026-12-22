// The pictures of the rover, browsed like a film roll: thumbnails in the report, and the viewer.
import { useEffect, useRef } from 'react';
import { clockText } from '../sim/sol.js';
import { PHOTO_NAMES } from './format.js';

export const photoName = ({ kind, shot }) => (kind === 'hazcam' ? `Hazcam ${shot?.side === 'rear' ? 'posteriore' : 'anteriore'}` : PHOTO_NAMES[kind]);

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
  const { album } = session.mission, at = session.viewing, photo = album[at], frame = useRef(null), drag = useRef(null);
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
  const slide = (e) => { if (drag.current !== null) { frame.current.scrollLeft += drag.current - e.clientX; drag.current = e.clientX; } };
  return (
    <section className="viewer" role="dialog" aria-label="Foto del rover">
      <header>
        <strong>{photoName(photo)}</strong>
        <span className="caption">Sol {photo.sol} · {clockText(photo.hour)}</span>
        <span className="gap" />
        <span className="caption">{at + 1} di {album.length}</span>
        <button disabled={at === 0} onClick={() => session.view(at - 1)} aria-label="Foto precedente">←</button>
        <button disabled={at === album.length - 1} onClick={() => session.view(at + 1)} aria-label="Foto successiva">→</button>
        <button onClick={() => session.view(null)}>Chiudi <kbd>Esc</kbd></button>
      </header>
      <div
        className="frame" ref={frame}
        onPointerDown={(e) => { drag.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={slide} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
        onWheel={(e) => { frame.current.scrollLeft += e.deltaY + e.deltaX; }}
      >
        <img src={photo.shot.url} alt={`${photoName(photo)}, sol ${photo.sol}, ore ${clockText(photo.hour)}`} draggable={false} onLoad={centre} />
      </div>
    </section>
  );
}
