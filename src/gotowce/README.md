# gotowce — gotowe układy domów (etap 14, ADR-043)

Warstwa czysta (bez Reacta i Three.js; bez `import()` i `import.meta.glob` — źródła danych podaje wywołujący).
Importuje `wspolne`, `geometria`, `projekt`, `zapis`, `reguly`, `wnetrza`.

- `katalog.ts` — schemat `katalog.json`, `wczytajKatalogGotowcow(zrodlo)`, `wczytajUklad(id, zrodla)`,
  `podsumowanieUkladu`, `obiektyUkladu`, `rzutUkladu` (miniatury).
- Dane: `dane/gotowce/katalog.json` i `dane/gotowce/uklady/<id>.planer.json` (pliki projektu w bieżącym
  schemacie; przy podbiciu `schemaVersion` podbijane razem z wzorcami).
- Metraże pokoi układów: `tests/wzorcowe/gotowce.gotowce.json` z `tests/wzorcowe/gotowce-licz.py`
  (po uruchomieniu skryptu: `npx prettier --write tests/wzorcowe/gotowce.gotowce.json`).
- Układy tylko własne i proste; każdy opis ma dopisek „układ przykładowy — nie jest projektem budowlanym”.
