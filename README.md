# Mars Mission Control

Sei il mission control di un rover nel cratere Jezero. Programmi i comandi, li invii, aspetti il ritardo e scopri se il rover ce l'ha fatta.

Terreno reale da HiRISE (NASA/JPL/University of Arizona), fisica vera, energia solare, ciclo del sol.

## Avvio

```bash
npm install
npm run dev
```

Serve un browser con WebGPU (Chrome, Edge, Safari recenti); altrimenti si usa WebGL2 in automatico.

## Stato

Tappa 0 (scena vetrina) completata: rover NASA sul bordo di un cratere di Jezero, terreno reale HiRISE, luce del tramonto.
Inquadrature: `?shot=hero`, `?shot=dusk`, `?shot=day`, `?shot=orbit`. Terreno procedurale: `?dtm=0`.
Screenshot: `docs/screenshots/tappa0-*.jpg`.

Il piano completo è nel documento "Mars Mission Control — piano v1".

## Crediti

- Modello 3D del rover: NASA/JPL-Caltech (nasa3d.arc.nasa.gov)
- HiRISE DTM e ortoimmagini: NASA/JPL-Caltech/University of Arizona
