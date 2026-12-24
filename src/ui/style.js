// Three looks for the interface, to choose from: ui.css has one block for each. In development the menu has a switch.
const KEY = 'mars-mission-control.style';
export const STYLES = { glass: 'Glass', console: 'Console', daylight: 'Daylight' };
const DEFAULT = 'glass';

export const currentStyle = () => document.documentElement.dataset.style;
export function setStyle(name, keep = true) {
  document.documentElement.dataset.style = STYLES[name] ? name : DEFAULT;
  if (keep) try { localStorage.setItem(KEY, name); } catch { /* not remembered */ }
}
/** At the start: ?style=..., or the last one chosen while developing. */
export function applyStyle() {
  let saved = null;
  if (import.meta.env.DEV) try { saved = localStorage.getItem(KEY); } catch { /* the default */ }
  setStyle(new URLSearchParams(location.search).get('style') ?? saved, false);
}
