# `src/wiedza` — poradniki i słownik pojęć (etap 19, ADR-044)

Warstwa czysta (bez Reacta, Three.js i `import()`): schematy i wczytywanie poradników i słownika,
powiązania z krokami procesu budowy, wyszukiwanie offline. Dane w `dane/poradniki/` i słownik według
ADR-044; źródła wstrzykuje `src/app` (dynamiczny `import()`), więc nic z tej warstwy nie trafia do
kawałka startowego. Importuje tylko `wspolne`, `geometria`, `projekt`, `reguly`, `budowa`; używa jej tylko
`app`.
