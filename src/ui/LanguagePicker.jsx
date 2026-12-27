// The language of the game, in the top right corner.
import { useEffect, useRef, useState } from 'react';
import { LANGUAGES, currentLanguage, setLanguage, t } from '../i18n/index.js';

/** over: stays reachable above the pause page. */
export function LanguagePicker({ over }) {
  const [open, setOpen] = useState(false), box = useRef(null), now = currentLanguage();
  useEffect(() => {
    if (!open) return undefined;
    const items = [...box.current.querySelectorAll('[role=menuitemradio]')], button = box.current.querySelector('button');
    items.find((el) => el.ariaChecked === 'true')?.focus();
    const onKey = (e) => {
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (!step && e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation(); // neither the pause nor the rover
      if (step) items[(items.indexOf(document.activeElement) + step + items.length) % items.length].focus();
      else { setOpen(false); button.focus(); }
    };
    const onPointer = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPointer, true);
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('pointerdown', onPointer, true); };
  }, [open]);
  return (
    <div className={`corner language ${over ? 'over' : ''}`} ref={box}>
      <button className={open ? 'on' : ''} aria-haspopup="menu" aria-expanded={open} aria-label={`${t('Language')}: ${LANGUAGES[now]}`} title={t('Language')} onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
          <circle cx="8" cy="8" r="6.3" /><ellipse cx="8" cy="8" rx="2.7" ry="6.3" /><path d="M1.7 8h12.6" />
        </svg>
        {now.toUpperCase()}
      </button>
      {open && (
        <div className="languages" role="menu" aria-label={t('Language')}>
          {Object.entries(LANGUAGES).map(([code, name]) => (
            <button key={code} role="menuitemradio" aria-checked={code === now} lang={code} className={code === now ? 'on' : ''} onClick={() => { setLanguage(code); setOpen(false); }}>{name}</button>
          ))}
        </div>
      )}
    </div>
  );
}
