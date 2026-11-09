# `src/budowa` — proces budowy jako dane (ADR-041, E16-01c)

Warstwa **czysta** (bez Reacta i Three.js). Importuje `wspolne`, `geometria`, `projekt`, `reguly`.

- `proces.ts` — schemat Zod szablonu procesu (`dane/budowa/proces.json`), `wczytajProces(zrodlo)`
  (źródło wstrzykuje wywołujący, np. leniwy `import()` w `src/app`), `krokiObowiazujace(proces, procedura)`.
- `graf.ts` — kolejność topologiczna, cykle, `coBlokuje` (zależności), `planujOdDaty`.
- `daty.ts` — daty ISO `RRRR-MM-DD` ↔ numer dnia, bez `Date` i stref czasowych.

Zasady: czasy typowe to **szacunek** w dniach kalendarzowych („typowo — szacunek”), nie przepis.
Terminy ustawowe i podstawy prawne tylko jako odwołania `{ zestaw, klucz }` do `reguly/` —
żadnych liczb prawnych w danych procesu. Zależność od kroku wyłączonego przez procedurę
uznajemy za spełnioną. Id etapów i kroków są kontraktem — nie usuwamy, najwyżej `wycofany`.
Powiązania: `listaKontrolna` (krok `reguly/lista-kontrolna.json`, dokładnie jeden krok procesu na
krok listy), `procedura` (kroki tylko przy danej procedurze domu), `poradnik` (slug).
