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
  blind: { name: 'Cieca', hint: 'Veloce. Non guarda dove va: urta le rocce e rovina le ruote, e sulla sabbia arriva corta.' },
  visual: { name: 'Visiva', hint: 'Metà velocità. Corregge lo slittamento e si ferma davanti a rocce alte e pendii troppo ripidi.' },
  auto: { name: 'Autonoma', hint: 'La più lenta. Segue la mappa dei rischi e aggira da sola ciò che incontra, ma può fermarsi.' },
};

export const PHOTO_NAMES = { navcam: 'Foto Navcam', panorama: 'Panorama', hazcam: 'Hazcam', sample: 'Dati del campione' };
/** Why a command did nothing. */
export const NOTES = { memory: 'memoria piena, foto persa', nopass: 'nessun passaggio rimasto', partial: 'invio parziale',
  reach: 'roccia fuori portata', slope: 'terreno troppo inclinato', again: 'già prelevato' };

/** What stopped the rover, and what to do about it. */
export const FAILURES = {
  rock: { title: 'Fermo davanti a una roccia alta', advice: 'Le camere l’hanno vista in tempo e il rover sta bene. Fotografa e segui il percorso sicuro.' },
  tilt: { title: 'Fermo per sicurezza: pendio troppo ripido', advice: 'Il rover sta bene. Aggira il pendio con un waypoint a lato.' },
  slip: { title: 'Fermo per sicurezza: le ruote slittano', advice: 'La sabbia scura è soffice. Torna indietro e passa sul terreno più chiaro.' },
  stuck: { title: 'Insabbiato', advice: 'Le ruote girano a vuoto. Metti un waypoint pochi metri dietro il rover: di solito esce in retromarcia.' },
  blocked: { title: 'Bloccato da un ostacolo', advice: 'Arretra di qualche metro e scegli un’altra strada, o usa la guida autonoma.' },
  astray: { title: 'Arrivato nel posto sbagliato', advice: 'La guida cieca conta i giri delle ruote: dove slittano, il rover crede di essere più avanti di quanto è. Sulla sabbia usa la guida visiva.' },
  time: { title: 'Sol finito prima dei comandi', advice: 'Alle 17 il rover si spegne per la notte: riprendi da dove si è fermato.' },
  power: { title: 'Batteria scarica: comandi interrotti', advice: 'Guida e foto consumano più di quanto entra. Accorcia il piano o aggiungi un’attesa per ricaricare.' },
  rolled: { title: 'Rover ribaltato', advice: 'Da Terra non si può raddrizzare. Oltre 30° di pendenza laterale si rovescia.' },
};
export const BRIEFINGS = {
  first: ['Il rover è appena arrivato su Marte e non puoi guidarlo in diretta: un comando impiega più di dieci minuti. Prepara un piano, invialo, leggi com’è andata.', 'La strada fino al masso è già stata fotografata durante la discesa. Qui puoi sbagliare: è una prova.'],
  crest: ['Dall’orbita la strada diritta sembra buona. Ma da lassù la sabbia soffice e le rocce piccole non si vedono.', 'Perdi se il rover si insabbia, si ribalta o va in safe mode.'],
  storm: ['Una tempesta di polvere arriva da nord. L’ultimo orbiter passa alle 14:20 del sol 3: dopo, nessuno può più ricevere i dati.', 'Il braccio lavora solo accanto alla roccia. Guida lunga e campione nello stesso sol scaricano la batteria.', 'Perdi se i dati non arrivano a Terra in tempo, o se il rover si insabbia o si ribalta.'],
  explore: ['Un masso dopo l’altro, sempre più lontano, su terreno che nessuno ha mai visto da vicino. Finisce solo se il rover si ribalta.'],
};
/** Why a mission is lost. */
export const LOSSES = {
  rolled: { title: 'Rover ribaltato: missione finita', advice: 'Oltre 30° di pendenza laterale si rovescia, e da Terra non si può raddrizzare.' },
  stuck: { title: 'Rover insabbiato: missione finita', advice: 'La sabbia scura è una trappola: fotografala prima e giraci attorno.' },
  safe: { title: 'Safe mode: missione finita', advice: 'La batteria è scesa troppo. Dividi la strada in tappe più corte e lascia riposare il rover.' },
  storm: { title: 'La tempesta è arrivata prima dei dati', advice: 'Il campione conta solo quando è a Terra. Arriva al masso il primo sol, preleva la mattina del secondo e tieni libera la memoria.' },
  late: { title: 'I sol sono finiti', advice: 'Il rover non è arrivato in tempo. Servono circa 80 m al sol: usa ogni finestra.' },
};
export const FORECAST_PROBLEMS = {
  rock: 'Roccia alta sulla strada: si fermerà lì davanti',
  tilt: 'Pendio troppo ripido: si fermerà per sicurezza', slip: 'Sabbia soffice: si fermerà per sicurezza', stuck: 'Rischia di insabbiarsi',
  time: 'Non finisce prima delle 17', power: 'Batteria scarica prima della fine', blocked: 'Nessun passaggio trovato', rolled: 'Rischia di ribaltarsi',
};
export const commandName = (c) => {
  if (c.type === 'drive') return `Guida ${MODES[c.mode].name.toLowerCase()}`;
  if (c.type === 'turn') return `Ruota ${degrees(c.angle)} ${c.angle > 0 ? 'a sinistra' : 'a destra'}`;
  if (c.type === 'photo') return PHOTO_NAMES[c.kind];
  if (c.type === 'relay') return 'Trasmetti i dati';
  if (c.type === 'sample') return 'Campione';
  return `Attendi ${hours(c.minutes * 60)}`;
};
