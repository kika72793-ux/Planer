# `src/asystent` — asystent „krok po kroku” (etap 12, ADR-046)

Warstwa czysta (bez Reacta, Three.js i `import()`): schemat scenariusza (zamknięta lista rodzajów kroków,
akcji i warunków), sprawdzenie grafu, silnik rozmowy i przygotowanie propozycji operacji. Scenariusze to dane w
`dane/scenariusze/`, wstrzykiwane przez `src/app`; operacje buduje kod, nie dane. Importuje tylko `wspolne`,
`geometria`, `projekt`, `reguly`; używa jej tylko `app`.
