// The languages of the game. The English text in the code is the key: t('Send data') looks it up in the dictionary of the
// language in use, and falls back to English. {names} are filled in after. tools/check-languages.mjs finds what is missing.
import { de } from './de.js';
import { es } from './es.js';
import { fr } from './fr.js';
import { it } from './it.js';

export const LANGUAGES = { en: 'English', es: 'Español', it: 'Italiano', de: 'Deutsch', fr: 'Français' };
const DICTIONARIES = { en: {}, es, it, de, fr };
const KEY = 'mars-mission-control.language';

let language = 'en';
try { language = localStorage.getItem(KEY) ?? language; } catch { /* English */ }
if (!Object.hasOwn(LANGUAGES, language)) language = 'en';
const listeners = new Set();

// The keys that move are read by position: on a French keyboard those four letters are ZQSD. Only Chromium can tell.
let moveKeys = 'WASD';
globalThis.navigator?.keyboard?.getLayoutMap?.().then((map) => {
  const letters = ['KeyW', 'KeyA', 'KeyS', 'KeyD'].map((code) => map.get(code)?.toUpperCase());
  if (letters.every((c) => /^[A-Z]$/.test(c ?? ''))) moveKeys = letters.join('');
}).catch(() => { /* not allowed here */ });

export function t(text, values) {
  const found = DICTIONARIES[language][text] ?? text;
  const full = values ? found.replace(/\{(\w+)\}/g, (all, name) => values[name] ?? all) : found;
  return full.replace('WASD', moveKeys);
}
/** Marks a text that is translated later, where it is shown. */
export const say = (text) => text;

export const currentLanguage = () => language;
export const onLanguage = (fn) => { listeners.add(fn); };

/** The texts that are in index.html, marked with data-t. */
function page() {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = language;
  for (const el of document.querySelectorAll('[data-t]')) {
    el.dataset.t ||= el.textContent;
    el.textContent = t(el.dataset.t);
  }
}
page();

export function setLanguage(next) {
  if (next === language || !Object.hasOwn(LANGUAGES, next)) return;
  language = next;
  try { localStorage.setItem(KEY, next); } catch { /* not remembered */ }
  page();
  for (const fn of listeners) fn();
}

/** Decimals with a comma everywhere but in English. */
export const decimal = (digits) => (language === 'en' ? digits : digits.replace('.', ','));
/** "25%" in English and Italian, "25 %" in the others. */
export const percentSign = () => (language === 'en' || language === 'it' ? '%' : '\u00a0%');
