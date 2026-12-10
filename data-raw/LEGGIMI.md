# data-raw

Qui vanno i file grezzi pesanti, che non finiscono nel gioco né su GitHub:

- `Perseverance.blend` (modello NASA per Blender, circa 22 MB)
- il DTM HiRISE `DTEEC_..._U01.IMG` (circa 700 MB) e l'ortoimmagine `..._RED_C_..._ORTHO.JP2`

`tools/prepare-dtm.py` legge da qui e scrive i file leggeri in `public/data/`.
