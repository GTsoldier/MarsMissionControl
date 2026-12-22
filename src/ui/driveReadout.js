// Test-drive indicator: slope, slip, sinkage, state. Plain DOM; the real interface is React, from tappa 3.
const STATUS = {
  ok: ['In marcia', 'ok'], parked: ['Fermo', 'ok'], warning: ['Attenzione', 'warn'], danger: ['Rischio ribaltamento', 'bad'],
  stuck: ['Insabbiato', 'bad'], rolled: ['Ribaltato', 'bad'],
};
const CSS = `
#drive { position: fixed; top: 14px; right: 16px; width: 214px; padding: 12px 14px; background: #0e141bd9; color: #dce5ec;
  border: 1px solid #ffffff14; border-radius: 6px; font: 12px/1.5 Inter, system-ui, sans-serif; pointer-events: none; }
#drive h2 { margin: 0 0 8px; font-size: 14px; font-weight: 600; color: #5eead4; }
#drive h2.warn { color: #f5a524; } #drive h2.bad { color: #f2545b; }
#drive dl { display: grid; grid-template-columns: 1fr auto; gap: 2px 10px; margin: 0; }
#drive dt { color: #93a4b1; } #drive dd { margin: 0; font: 12px/1.5 "IBM Plex Mono", ui-monospace, Consolas, monospace; text-align: right; }
#drive dd.warn { color: #f5a524; } #drive dd.bad { color: #f2545b; }
#drive p { margin: 8px 0 0; color: #93a4b1; font-size: 11px; }`;
const level = (v, warn, bad) => (v >= bad ? 'bad' : v >= warn ? 'warn' : '');
const num = (v, digits = 0) => v.toFixed(digits).replace('.', ',').replace(/^-(0(,0+)?)$/, '$1').replace('-', '−');

export function createDriveReadout() {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const el = document.createElement('div');
  el.id = 'drive';
  el.hidden = true;
  const title = document.createElement('h2'), list = document.createElement('dl'), keys = document.createElement('p');
  keys.innerHTML = 'Frecce guida · + − tempo<br>C camera · R rimetti in piedi';
  const cells = ['Pendenza', 'Rollio', 'Slittamento', 'Affondamento', 'Velocità', 'Percorsi', 'Tempo'].map((name) => {
    const dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = name;
    list.append(dt, dd);
    return dd;
  });
  el.append(title, list, keys);
  document.body.append(el);

  return {
    el,
    update(state, timeScale) {
      const [text, tone] = STATUS[state.status];
      title.textContent = text;
      title.className = tone;
      const rows = [
        [`${num(state.tilt)}°`, level(state.tilt, 18, 25)],
        [`${num(state.roll)}°`, level(Math.abs(state.roll), 18, 25)],
        [`${num(state.slip * 100)} %`, level(state.slip, 0.4, 0.8)],
        [`${num(state.sink * 100, 1)} cm`, level(state.sink, 0.06, 0.12)],
        [`${num(state.speed * 3.6, 2)} km/h`, ''],
        [`${num(state.odometer, 1)} m`, ''],
        [`×${timeScale}`, ''],
      ];
      rows.forEach(([value, cls], i) => { cells[i].textContent = value; cells[i].className = cls; });
    },
  };
}
