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

Tappa 0: scena vetrina in corso. Inquadrature: `?shot=hero`, `?shot=dusk`, `?shot=day`, `?shot=orbit`. Terreno reale: `?dtm=1` dopo `tools/prepare-dtm.py`.

Il piano completo è nel documento "Mars Mission Control — piano v1".

## Crediti

- Modello 3D del rover: NASA/JPL-Caltech (nasa3d.arc.nasa.gov)
- HiRISE DTM e ortoimmagini: NASA/JPL-Caltech/University of Arizona
