// Volume, always in the same corner. N mutes.
import { t } from '../i18n/index.js';

export function SoundControl({ sound }) {
  const off = sound.muted || sound.volume === 0;
  return (
    <div className="sound">
      <button aria-pressed={off} aria-label={off ? t('Turn sound on') : t('Mute')} title={`${off ? t('Turn sound on') : t('Mute')} (N)`} onClick={() => sound.toggle()}>
        <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 6h2.5L8 3v10L4.500 10H2z" fill="currentColor" />
          {off ? <path d="M11 6l3.500 4M14.500 6L11 10" /> : <><path d="M10.500 6a3 3 0 0 1 0 4" /><path d="M12.500 4a6 6 0 0 1 0 8" /></>}
        </svg>
      </button>
      <label><input type="range" min="0" max="1" step="0.05" value={sound.muted ? 0 : sound.volume} aria-label={t('Volume')} onChange={(e) => sound.setVolume(Number(e.target.value))} onPointerUp={(e) => e.currentTarget.blur()} /></label>
    </div>
  );
}
