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
Dentro la striscia HiRISE (circa 8x21 km) il rilievo è reale; fuori, il cratere con il suo bordo e i monti all'orizzonte vengono dal DEM CTX a 20 m dell'USGS. Solo oltre la copertura del DEM (più di 29 km a ovest, 46 km a sud) il terreno è inventato.

Tappa 2 (rover con fisica): sei ruote con sospensione rocker-bogie, slittamento e insabbiamento sulla sabbia scura,
ribaltamento oltre circa 30°, solchi e polvere.

Tappa 3 (un sol completo): clicchi sul terreno per preparare il piano, un rover trasparente mostra cosa dovrebbe succedere,
invii i comandi prima che la finestra radio si chiuda, il rover li esegue da solo e il rapporto confronta previsto e reale.

Tappa 4 (energia e ciclo del sol): batteria e generatore nucleare, motori da scaldare al mattino, sole che si muove e notte, foto da trasmettere
nei due passaggi degli orbiter. Con la batteria sotto il 25 % alle 17 il rover va in safe mode e si perde un sol.

Tappa 5 (visione del rover): Navcam, Hazcam e panorama Mastcam-Z scattati davvero dal punto in cui sta il rover, da sfogliare nel rapporto.
Dalla profondità delle foto nasce la mappa dei rischi (tasto M), che suggerisce un percorso sicuro. Dove il rover non ha fotografato,
rocce e sabbia soffice restano sconosciute: le rocce alte fermano il rover, quelle appuntite ne consumano le ruote.

Comandi: clic segna un punto, trascina sposta la vista, tasto destro ruota, rotella zoom, WASD muovi, Maiusc più veloce, Q/E ruota,
H vista d'insieme, `+` e `-` tempo, C riprese automatiche o inseguimento.
Guida libera: G per entrare e guidare con WASD, G di nuovo per passare alla telecamera, R raddrizza il rover, Esc torna alla missione.

Inquadrature: `?shot=hero`, `?shot=dusk`, `?shot=day`, `?shot=orbit`. Terreno procedurale: `?dtm=0`.
Screenshot: `docs/screenshots/tappa1-*.jpg`, `tappa2-*.jpg`, `tappa3-*.jpg`, `tappa4-*.jpg`, `tappa5-*.jpg`.

Il piano completo è nel documento "Mars Mission Control — piano v1".

## Crediti

- Modello 3D del rover: NASA/JPL-Caltech (nasa3d.arc.nasa.gov)
- HiRISE DTM e ortoimmagini: NASA/JPL-Caltech/University of Arizona
- Cratere e orizzonte: Mars 2020 Science Investigation CTX DEM Mosaic, USGS Astrogeology (immagini CTX: NASA/JPL-Caltech/MSSS)
- Rocce e materiali del suolo scansionati: Poly Haven (CC0)
