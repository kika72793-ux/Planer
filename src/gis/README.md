# `src/gis` — geoportal (etap 11, ADR-045)

Warstwa czysta (bez Reacta, Three.js i `import()`): układ EPSG:2180 ↔ lokalny układ działki w mm, kafle
WMTS, siatka NMT, warstwice i spadki, odczyt planu miejscowego. Importuje tylko `wspolne`, `geometria`,
`projekt`; używają jej `widok2d`, `scena3d` i `app`. Usługi GUGiK tylko przez `api/gis` (proxy); nic z tej
warstwy nie trafia do kawałka startowego.
