// The page shown while the world loads (markup and style in index.html, to be there from the first moment).
import { t } from '../i18n/index.js';

const page = document.getElementById('loading');

export function loading(part, text) {
  if (!page) return;
  page.querySelector('i').style.transform = `scaleX(${part})`;
  page.querySelector('span').textContent = t(text);
}

/** Whatever stops the game before it starts is said in words, instead of a bar that never ends. */
function failed(event) {
  if (!page?.isConnected || page.classList.contains('done')) return;
  console.error(event.reason ?? event.error ?? event.message);
  const gpu = !navigator.gpu && !document.createElement('canvas').getContext('webgl2');
  page.querySelector('div').hidden = true;
  page.querySelector('span').textContent = gpu
    ? t('This browser cannot draw the scene. Try a recent Chrome, Edge or Safari on a computer.')
    : t('Contact lost while loading. Check your connection and reload the page.');
}
window.addEventListener('error', failed);
window.addEventListener('unhandledrejection', failed);

/** The world is ready: fades out. */
export function loaded() {
  if (!page) return;
  window.removeEventListener('error', failed);
  window.removeEventListener('unhandledrejection', failed);
  loading(1, 'Connected');
  page.classList.add('done');
  setTimeout(() => page.remove(), 1000);
}
