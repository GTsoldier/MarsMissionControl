// Italian number formatting and the wording of what can go wrong.
export const num = (v, digits = 0) => {
  const s = Math.abs(v).toFixed(digits).replace('.', ',');
  return v < 0 && /[1-9]/.test(s) ? `−${s}` : s;
};
export const meters = (v) => `${num(v, v < 10 ? 1 : 0)} m`;
export const degrees = (rad) => `${num((Math.abs(rad) * 180) / Math.PI)}°`;
/** Rover time: "1 h 05 min", "12 min". */
export const hours = (seconds) => {
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
};
export const countdown = (seconds) => {
  const s = Math.ceil(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const MODES = {
  blind: { name: 'Cieca', hint: 'Veloce. Non guarda dove va: non si ferma davanti a nulla e sulla sabbia arriva corta.' },
  visual: { name: 'Visiva', hint: 'Metà velocità. Le camere correggono lo slittamento e fermano il rover se il pendio è troppo ripido.' },
  auto: { name: 'Autonoma', hint: 'La più lenta. Aggira da sola rocce e pendii, ma può deviare dal piano o fermarsi.' },
};

/** What stopped the rover, and what to do about it. */
export const FAILURES = {
  tilt: { title: 'Fermo per sicurezza: pendio troppo ripido', advice: 'Il rover sta bene. Aggira il pendio con un waypoint a lato.' },
  slip: { title: 'Fermo per sicurezza: le ruote slittano', advice: 'La sabbia scura è soffice. Torna indietro e passa sul terreno più chiaro.' },
  stuck: { title: 'Insabbiato', advice: 'Le ruote girano a vuoto. Metti un waypoint pochi metri dietro il rover: di solito esce in retromarcia.' },
  blocked: { title: 'Bloccato da un ostacolo', advice: 'Arretra di qualche metro e scegli un’altra strada, o usa la guida autonoma.' },
  astray: { title: 'Arrivato nel posto sbagliato', advice: 'La guida cieca conta i giri delle ruote: dove slittano, il rover crede di essere più avanti di quanto è. Sulla sabbia usa la guida visiva.' },
  time: { title: 'Sol finito prima dei comandi', advice: 'Il rover lavora 4 ore per sol: riprendi da dove si è fermato.' },
  rolled: { title: 'Rover ribaltato', advice: 'Da Terra non si può raddrizzare. Oltre 30° di pendenza laterale si rovescia.' },
};
export const FORECAST_PROBLEMS = {
  tilt: 'Pendio troppo ripido: si fermerà per sicurezza', slip: 'Sabbia soffice: si fermerà per sicurezza', stuck: 'Rischia di insabbiarsi',
  blocked: 'Nessun passaggio trovato', rolled: 'Rischia di ribaltarsi',
};
export const commandName = (c) => {
  if (c.type === 'drive') return `Guida ${MODES[c.mode].name.toLowerCase()}`;
  if (c.type === 'turn') return `Ruota ${degrees(c.angle)} ${c.angle > 0 ? 'a sinistra' : 'a destra'}`;
  return `Attendi ${c.minutes} min`;
};
