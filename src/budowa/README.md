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

## Listy kontrolne (E21-03a, ADR-049 p. 7–8)

- `listy.ts` — schematy Zod (`schematIndeksuList`, `schematListyEtapu`, `schematPunktu`), kontrole
  spójności (`bledyIndeksu`, `bledyListy`, `bledyZbioruList`) i ładowanie leniwe: `wczytajIndeksList`,
  `wczytajListeEtapu(id, zrodla)`, `wczytajWszystkieListy(indeks, zrodla)` — źródła (osobny leniwy
  `import()` na plik etapu, typ `ZrodlaList`) wstrzykuje wywołujący w `src/app` (warstwa czysta nie ma
  importów dynamicznych); moduł tylko w leniwych kawałkach, nigdy w grafie startowym.
- `dane/budowa/listy/indeks.json` — 17 etapów: `finanse` (`rodzaj: lista`), 15 etapów procesu
  w kolejności `proces.json` (`rodzaj: proces`), `po-budowie` (`rodzaj: lista`). Plik na etap:
  `dane/budowa/listy/<idEtapu>.json`. Dopisanie etapu = wpis w indeksie + plik + wpis w mapie źródeł w `src/app`.
- Punkt: `poCo` (nowicjusz, ≤ 300 zn.), `szczegol` (ekspert, ≤ 600), `poziom`, `odpowiada`, `rodzaj`
  (`odbior` + `przedZakryciem` = zdjęcie przed zakryciem i wpis w dzienniku budowy; `decyzja` +
  `najpozniejPrzed` = krok procesu), `zrodla` (`{ poradnik, zrodlo }` albo `{ opis, url https, dostep }`),
  `odwolania` do `reguly/` (progi prawne tylko tak), `doPotwierdzenia` (plakietka). Id punktu jest
  kontraktem (nigdy `moj-…`, nie usuwamy — `wycofany`). Status pliku `do-recenzji` = „wersja robocza”
  do czasu recenzji osoby z uprawnieniami; `gotowy` wymaga `recenzja`.
- Pełna treść wzorcowa tylko `stan-zero`; pozostałe etapy mają po jednym punkcie zalążkowym
  (E21-04). Test danych: `tests/jednostkowe/budowa/listy/dane.test.ts`. Liczby w `szczegol` tylko
  ze źródłem; bez terminów ustawowych, nazw firm i banków.

## Etap 22 — planowane pliki (ADR-051; powstają w kolejnych zadaniach, tylko w leniwych kawałkach)

- `przerwy.ts` — przerwy technologiczne i rezerwa na pogodę w harmonogramie (E22-01a); dane
  `dane/budowa/przerwy.json` (wartości ze źródłem, pusty stan do czasu E22-01b).
- `protokoly.ts` — protokoły prób i odbiorów przy punktach list; bez wymaganych wartości z norm,
  wynik wpisuje podpisujący (E22-04a); dane `dane/budowa/protokoly.json`.
- `wpisyDziennika.ts` — wpisy kierownika do dziennika budowy (E22-05a).
- Nigdy statycznie z `index` (test `tests/jednostkowe/architektura/start.test.ts`). Testy:
  `tests/jednostkowe/budowa/przerwy/`.

## Przerwy technologiczne (E22-01a, ADR-051 p. 6)

- `przerwy.ts` + `dane/budowa/przerwy.json` — pary kroków `po` → `przed`; `dni` i warunek temperatury tylko ze źródłem
  (karta techniczna albo https + data dostępu), inaczej `doUzupelnienia`. `przerwyObowiazujace(dane, projekt)` łączy dane
  z `construction.gaps` (projekt wygrywa); przerwa bez `dni` jest pomijana, więc bez wartości harmonogram jest jak dawniej.
- `harmonogram.ts`: opcje `przerwy` i `rezerwaDni`, ostrzeżenia `lamie-przerwe` i `sezon-zimowy`.
