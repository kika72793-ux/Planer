# Projekty wzorcowe

Zapisane projekty `*.planer.json` z oczekiwanymi wynikami. Służą jako testy regresji:
każda zmiana modelu danych, migracji lub reguł musi dać dla nich ten sam (lub świadomie
zmieniony) wynik. Docelowo ok. 200 projektów (PLAN.md: E2-10, E4-10, E6-08).

Zasady:

- Nazwa pliku opisuje przypadek, np. `waska-dzialka-dom-przy-granicy.planer.json`.
- Plik musi przechodzić walidację aktualnego schematu (test `wzorcowe.test.ts`).
- Oczekiwane wyniki zapisujemy obok: `<nazwa>.oczekiwane.json`.
- Projektów wzorcowych nie zmieniamy po cichu — zmiana oczekiwanego wyniku wymaga wpisu w `docs/DZIENNIK.md`.
