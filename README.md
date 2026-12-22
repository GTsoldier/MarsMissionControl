# Mars Mission Control

Sei il mission control di un rover nel cratere Jezero. Programmi i comandi, li invii, aspetti il ritardo e scopri se il rover ce l'ha fatta.

Terreno reale da HiRISE (NASA/JPL/University of Arizona), fisica vera, energia nucleare (MMRTG) e batterie, ciclo del sol.

## Avvio

```bash
npm install
npm run dev
```

Serve un browser con WebGPU (Chrome, Edge, Safari recenti); altrimenti si usa WebGL2 in automatico.

## Stato

Tappa 1 (terreno navigabile): 2x2 km di Jezero a 1 m di risoluzione, camera libera, rocce, dintorni fino al bordo del cratere.
Dentro la striscia HiRISE (circa 8x21 km) il rilievo è reale; il bordo del cratere all'orizzonte è ricostruito.

Tappa 2 (rover con fisica): sei ruote con sospensione rocker-bogie, slittamento e insabbiamento sulla sabbia scura,
ribaltamento oltre circa 30°, solchi e polvere.

Guida di prova: frecce per guidare (sinistra/destra da sole: rotazione sul posto), `+` e `-` per il tempo (da ×1 a ×60),
C per la camera che insegue, R per rimettere in piedi il rover.

Camera: trascina per orbitare, tasto destro per spostare, rotella per lo zoom, WASD per muoverti, Q/E per ruotare,
Maiusc per andare veloce, H per tornare al punto di partenza.

Inquadrature: `?shot=hero`, `?shot=dusk`, `?shot=day`, `?shot=orbit`. Terreno procedurale: `?dtm=0`.
Screenshot: `docs/screenshots/tappa1-*.jpg`, `tappa2-*.jpg`.

Il piano completo è nel documento "Mars Mission Control — piano v1".

## Crediti

- Modello 3D del rover: NASA/JPL-Caltech (nasa3d.arc.nasa.gov)
- HiRISE DTM e ortoimmagini: NASA/JPL-Caltech/University of Arizona
