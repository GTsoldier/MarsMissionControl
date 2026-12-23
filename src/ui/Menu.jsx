// Opening page, "how to play", and the last page of a mission. Both stand on the rover at sunset.
import { useEffect, useState } from 'react';
import { MISSIONS, bestOf } from '../game/missions.js';
import { SAFE_LEVEL } from '../sim/systems.js';
import { LOSSES, meters, num } from './format.js';
import { photoName } from './Photos.jsx';

export function Stars({ count, of = 3 }) {
  return <span className="stars" role="img" aria-label={`${count} stelle su ${of}`}>{Array.from({ length: of }, (_, i) => <i key={i} className={i < count ? 'on' : ''}>★</i>)}</span>;
}

export function HowTo({ onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return (
    <section className="howto" role="dialog" aria-label="Come si gioca">
      <div className="panel">
        <h1>Come si gioca</h1>
        <p>Un comando impiega minuti ad arrivare su Marte. Non guidi il rover: prepari la sua giornata e scopri dopo com’è andata.</p>
        <ol>
          <li><b>Pianifica.</b> Clicca sul terreno per segnare la strada. Il rover trasparente mostra la previsione.</li>
          <li><b>Fotografa.</b> Rocce e sabbia si vedono solo dove il rover ha guardato. In rosso il terreno da evitare.</li>
          <li><b>Trasmetti.</b> Una foto conta quando arriva a Terra: serve il passaggio di un orbiter.</li>
          <li><b>Invia</b> prima che la finestra radio si chiuda, poi guarda il rover eseguire.</li>
          <li><b>Tieni d’occhio la batteria:</b> sotto il {num(SAFE_LEVEL * 100)} % alle 17 il rover si blocca per un sol, cioè un giorno marziano.</li>
        </ol>
        <p className="note">Clic segna un punto · trascina sposta la vista · tasto destro ruota · rotella zoom · WASD muovi · M mappa dei rischi · N suoni</p>
        <div className="actions"><button className="primary" autoFocus onClick={onClose}>Ho capito</button></div>
      </div>
    </section>
  );
}

export function Menu({ mission }) {
  const [help, setHelp] = useState(false);
  return (
    <>
      <section className="menu">
        <span className="caption">Cratere Jezero, Marte</span>
        <h1>Mars Mission Control</h1>
        <p>Sei tu a decidere la prossima giornata del rover. Hai una sola finestra per dirglielo.</p>
        <nav aria-label="Missioni">
          {Object.entries(MISSIONS).map(([id, m]) => (
            <button key={id} onClick={() => mission.begin(id)}>
              <b>{m.number ?? '∞'}</b><strong>{m.name}</strong>{m.stars && <Stars count={bestOf(id)} />}<span>{m.goal}</span>
            </button>
          ))}
        </nav>
        <div className="actions"><button onClick={() => setHelp(true)}>Come si gioca</button></div>
      </section>
      {help && <HowTo onClose={() => setHelp(false)} />}
    </>
  );
}

export function Ending({ mission, session }) {
  const { def, id, outcome: o } = mission, ids = Object.keys(MISSIONS), next = ids[ids.indexOf(id) + 1];
  const loss = o.loss && LOSSES[o.loss], photo = !loss && (mission.album.findLast((p) => p.kind === (def.photo ?? 'panorama') && p.shot?.url) ?? mission.album.findLast((p) => p.sol > 0 && p.shot?.url));
  return (
    <section className="card panel ending">
      <span className="caption">{def.number ? `Missione ${def.number} · ` : ''}{def.name}</span>
      <h1 className={loss ? 'bad' : 'good'}>{loss ? loss.title : 'Missione compiuta'}</h1>
      {loss ? <p>{loss.advice}</p> : (
        <>
          <Stars count={o.count} />
          <ul className="goals">
            {def.stars.map((s, i) => <li key={s.text} className={o.stars[i] ? 'on' : ''}><b aria-label={o.stars[i] ? 'Ottenuta' : 'Mancata'}>{o.stars[i] ? '★' : '☆'}</b>{s.text}</li>)}
          </ul>
        </>
      )}
      {photo && (
        <div className="roll"><button className={photo.kind} onClick={() => session.view(mission.album.indexOf(photo))}><img src={photo.shot.url} alt={photoName(photo)} /><span>{photoName(photo)}, sol {photo.sol}</span></button></div>
      )}
      <dl>
        <div><dt>Sol usati</dt><dd>{o.sols}</dd></div>
        <div><dt>Percorsi</dt><dd>{meters(o.travelled)}</dd></div>
        <div><dt>Foto arrivate a Terra</dt><dd>{o.photos}</dd></div>
        <div><dt>Batteria alla fine</dt><dd>{num(o.charge * 100)} %</dd></div>
        <div><dt>Usura delle ruote</dt><dd>{num(o.wear * 100)} %</dd></div>
      </dl>
      <div className="actions">
        {!loss && next && <button className="primary" onClick={() => mission.begin(next)}>{MISSIONS[next].name}</button>}
        <button className={loss || !next ? 'primary' : ''} onClick={() => mission.begin()}>Riprova</button>
        <button onClick={() => mission.openMenu()}>Menu</button>
      </div>
    </section>
  );
}
