# Projekty wzorcowe

Zapisane projekty `*.planer.json` z oczekiwanymi wynikami. Służą jako testy regresji:
każda zmiana modelu danych, migracji lub reguł musi dać dla nich ten sam (lub świadomie
zmieniony) wynik. Docelowo ok. 200 projektów (PLAN.md: E2-10, E4-10, E6-08).

Zasady:

- Nazwa pliku opisuje przypadek, np. `waska-dzialka-dom-przy-granicy.planer.json`.
- Plik musi przechodzić walidację aktualnego schematu (test `wzorcowe.test.ts`).
- Oczekiwane wyniki zapisujemy obok: `<nazwa>.oczekiwane.json`.
- Projektów wzorcowych nie zmieniamy po cichu — zmiana oczekiwanego wyniku wymaga wpisu w `docs/DZIENNIK.md`.

## Pierwsza partia (E2-10)

Format `<nazwa>.oczekiwane.json` nowych projektów: `{ "opis", "wymiary": { ... } }` — wartości
policzone ręcznie (boki, pole, powierzchnia zabudowy, odległości od najbliższego boku granicy
w pełnych mm w dół, odległości między obiektami, długość ogrodzenia, wymiary ręczne). Test
`wzorcowe.test.ts` porównuje je z wynikami kodu. Starsze pliki zawierają cały projekt.

- `waska-12x60-dom-3m-od-granicy`, `waska-14x45-dom-3m-od-granicy-garaz` — wąskie działki
- `waska-12x60-dom-przy-granicy-0m-slepa-sciana`, `dom-4m-od-granicy-sciana-z-oknami` — dom przy granicy (0 m, 4 m)
- `dzialka-L-dom-i-garaz`, `dzialka-L-dom-przy-wkleslym-narozniku` — działka w „L”
- `dzialka-trapez-dom-i-wiata-przy-skosie`, `dzialka-trojkat-3-4-5-dom-przy-przeciwprostokatnej` — boki ukośne
- `dzialka-nieregularna-droga-na-skos` — pięciokąt z drogą na skośnym boku
- `dom-obrocony-45-stopni`, `obrot-90-i-180-stopni` — obroty (odległość niecałkowita → floor)
- `ogrodzenie-z-brama-i-furtka` — ogrodzenie po obwodzie z bramą i furtką
- `dom-garaz-i-budynek-gospodarczy`, `wiata-z-samochodem-podjazd-i-miejsce-postojowe` — zabudowa, wiata, podjazd
- `szambo-i-studnia-blisko`, `szambo-i-studnia-daleko-od-domu`, `waska-12x60-dom-wiata-szambo-studnia` — instalacje
- `dachy-czterospadowy-plaski-z-swietlikiem`, `dachy-jednospadowy-dwuspadowy-altana` — rodzaje dachów
- `wymiary-reczne-na-dzialce` — wymiary dodane ręcznie
- `stary-format-v6-batch` — historia v6 z operacjami zbiorczymi `batch` (wklejenie z ogrodzeniem, usunięcie wielu obiektów)
- `stary-format-v6-sciany` — ściany S/E/N/W i spadki w formacie v6 (dom, garaż obrócony o 90°, wiata, historia z `setOpening`/`setRoof`/`batch`) → numery boków i `at` od początku boku w v7 (E2-11, ADR-020); oczekiwany projekt przeliczony ręcznie

## Zieleń — schemat 8 (E3-03)

- `stary-format-v7-wszystkie-typy` — wszystkie 11 typów sprzed zieleni w wersji 7, z historią
  (`addObject`, `setAttributes`, `batch`) → ten sam projekt w wersji 8 (migracja 7 → 8 zmienia
  tylko numer, ADR-023). Przy tej zmianie pełne `.oczekiwane.json` starszych wzorców podbite
  ręcznie z `schemaVersion` 7 na 8 (bez innych zmian).

- `zielen-i-samochody` (v8) — drzewo liściaste i iglaste, drzewo z koroną nad granicą, krzew, podjazd,
  miejsca postojowe (z autem, za małe bez auta, obrócone o 90°), trzy wiaty (`parking` true z autem,
  `parking` false, za niska), taras na gruncie i podniesiony, szambo `tank` prostokątne i `treatment`
  okrągłe, studnia kopana i wiercona. Oczekiwane: `wymiary` (zabudowa tylko z wiat; odległości budynków,
  zadaszeń i instalacji; **osobne pole `odlegloscZielenOdGranicyMm`** — odległość od korony, bo
  `maOdleglosc` w `wzorcowe.test.ts` obejmuje tylko budynek / zadaszenie / instalację) i `obwiednie3dMm`
  policzone ręcznie; czytają je `modele-wzorcowe-zielen.test.ts` i `scena3d-zielen.spec.ts`.

## Modele 3D (E3-02)

- `modele-3d` — dom dwuspadowy z oknem dachowym, dom „L” jednospadowy, dom czterospadowy,
  garaż obrócony o 30°, wiata, altana i ogrodzenie z bramą. Oczekiwane (`.oczekiwane.json`):
  oprócz `wymiary` pole `obwiednie3dMm` — ręcznie policzone obwiednie 3D w mm (`min`/`max` jako
  `[x, y, h]` w układzie działki); czytają je `modele-wzorcowe.test.ts` (Vitest) i
  `scena3d-modele.spec.ts` (e2e).

## Wydajność i pomiar spaceru (E3-05, ADR-025)

- `wydajnosc-spacer` (v8) — działka 40 × 60 m, droga przy boku 0, **30 obiektów**: 11 zwykłych
  (dom z dachem dwuspadowym, drzwiami 900 mm, sześcioma oknami i oknem dachowym, garaż, budynek
  gospodarczy, wiata z `parking: true`, altana, taras, podjazd, miejsce postojowe, szambo, studnia,
  ogrodzenie po obwodzie z bramą i furtką), 12 drzew (8 liściastych, 4 iglaste,
  dwa z `rot` 3000) i 7 krzewów. Oczekiwane: `instancje` (pień 12, korona liściasta 8, iglasta 4,
  krzew 7), `budzet` (`U` 11, `R` 4), `obwiednie3dMm` zieleni policzone ręcznie i `spacer`
  (start oraz wolny pas x 18 000…22 000 mm, y 1500…58 000 mm). Czytają je `wydajnosc-wzorcowe.test.ts`
  (Vitest) i `wydajnosc.spec.ts` (e2e). Jest też wzorcem do **pomiaru właściciela na telefonie**
  (procedura w ADR-025): start pieszego (20 000, 1500) patrzy w głąb działki; trasa pomiaru to
  marsz joystickiem naprzód wzdłuż pasa x 18 000…22 000 mm (ok. 10 s w głąb), obrót o ok. 180°,
  marsz z powrotem (ok. 10 s), obrót, i tak do 30 s — pas jest wolny od przeszkód, więc
  kolizje nie przerywają ruchu.

## Zrzuty sceny 3D (E3-07)

Wzorce obrazów: `tests/e2e/scena3d-zrzuty.spec.ts-snapshots/*-{desktop,telefon}-linux.png`
(tylko platforma linux — zgodna z CI ubuntu; nie generuj wzorców na macOS/Windows). Zrzuty są
deterministyczne dzięki stałemu poziomowi jakości (`__scena.ustawPoziom`, adaptacja wyłączona),
stałemu oknu profilu i zamaskowanym nakładkom; tolerancja `maxDiffPixelRatio` 0,02 (SwiftShader).

Świadoma aktualizacja (zmiana wyglądu sceny, modeli, świateł, kadru):

1. `npm run build -- --mode e2e`, potem
   `npx playwright test tests/e2e/scena3d-zrzuty.spec.ts --update-snapshots` (tylko ten plik).
2. Obejrzyj każdy zmieniony PNG (`git diff --stat`, podgląd obrazu) — zmiana ma być zamierzona.
3. Uruchom plik jeszcze 2 razy bez `--update-snapshots`; muszą przejść.
4. Zacommituj PNG razem ze zmianą kodu i dopisz wpis w `docs/DZIENNIK.md` (co i dlaczego).
   Nie zwiększaj tolerancji, żeby przejść CI.

## Import z ULDK — schemat 9 (E4-02)

- `stary-format-v8-uldk-historia` — działka z ULDK (`parcelId`, `origin2180`) w wersji 8, historia
  `setBoundary`, `setRoad`, `addObject` → ten sam projekt w wersji 9 (migracja 8 → 9 zmienia tylko
  numer — nowa operacja `setParcel`, ADR-028). Przy tej zmianie pełne `.oczekiwane.json` i bieżące
  wzorce v8 (`spacer-*`, `wydajnosc-spacer`, `zielen-i-samochody`) podbite ręcznie z 8 na 9.

## Plan miejscowy / WZ — schemat 10 (E4-08)

- `stary-format-v9-uldk` — projekt v9 (działka z ULDK, historia) → ten sam w v10 (migracja 9 → 10
  zmienia tylko numer, ADR-030). Przy tej zmianie pełne `.oczekiwane.json` i bieżące wzorce v9
  (`spacer-*`, `wydajnosc-spacer`, `zielen-i-samochody`) podbite ręcznie z 9 na 10.
- `plan-miejscowy-wskazniki` (v10) — działka 20 × 40 m z fikcyjnym MPZP; `.oczekiwane.json` ma
  `wymiary` i `wskazniki` (zabudowa, biologicznie czynna, intensywność, wysokości, kąty, linie
  zabudowy i wyniki porównania) policzone ręcznie — czyta je `reguly/wskazniki.test.ts`.

## Procedury i lista kontrolna — schemat 11 (E4-09)

- `stary-format-v10-plan` — projekt v10 (plan miejscowy) → ten sam w v11 (migracja 10 → 11
  zmienia tylko numer, ADR-033). Przy tej zmianie pełne `.oczekiwane.json` i bieżące wzorce v10
  podbite ręcznie z 10 na 11.

## Ściana działowa — schemat 12 (E8-01)

- `stary-format-v11-procedury` — projekt v11 (plan miejscowy, procedury, lista kontrolna) → ten sam
  w v12 (migracja 11 → 12 zmienia tylko numer). Przy tej zmianie pełne `.oczekiwane.json`
  i bieżące wzorce v11 podbite ręcznie z 11 na 12.
- `sciana-dzialowa-w-domu` (v12) — `reguly-budynek-przy-granicy` z dwiema ścianami działowymi
  (łamana z drzwiami 900 mm; prosta 2,0 m z wąskimi drzwiami 400 mm). Wyniki reguł identyczne
  jak bez ścian — ściana działowa (kategoria `wnetrze`) nie wchodzi do reguł ani zabudowy.

## Kondygnacje — schemat 13 (E13-01a, ADR-039)

- `stary-format-v12-dzialowe` — projekt v12: dom w „L” (okna i drzwi na ścianach 0, 3, 5), garaż
  z bramą, dwie ściany działowe z drzwiami, historia (`addObject` garażu i domu, `setOpening` na
  garażu, `batch` z `setOutline` i `setOpening`, dom usunięty w historii z `setOpening`, `setDoor`,
  `batch` z `addObject` ściany). `.oczekiwane.json` przeliczony ręcznie według ADR-039: dom
  `wallThickness` 400 i jeden „Parter” (`dom-1-parter`, `height` 3000, `slab` 0), każdy otwór
  domu z `floor`; garaż i ściany działowe bez zmian; w historii te same pola (`dom-2` usunięty —
  `dom-2-parter`, `height` 2800). Wyniki reguł w `.reguly-fikcyjne.json` (sprawdzone ręcznie).
- Przy tej zmianie wszystkie bieżące wzorce v12 i pełne `.oczekiwane.json` podbite do 13
  migracją 12 → 13 (tylko dodane pola, bez zmian geometrii).

## Meble — schemat 14 (E15-01a, ADR-040)

- `stary-format-v13-kondygnacje` — projekt v13: dom 10 × 8 m z parterem i piętrem, pokoje
  z wykończeniami (podłoga, ściany, sufit), schody L 8 + 8 na parterze, drzwi i okna na obu
  kondygnacjach, garaż; historia (`addObject` domu z samym parterem, `setFloor` piętra,
  `setRoom`, `batch` z `setRoom`, `setStairs`, `setOpening`, `addObject` garażu).
  `.oczekiwane.json` przeliczony ręcznie według ADR-040: `schemaVersion` 14 i `furniture: []`
  w każdej kondygnacji domu (dwie w obiekcie, jedna w `addObject` historii); `setFloor`, garaż
  i reszta bez zmian; `interiorStyle` nie powstaje. Wyniki reguł w `.reguly-fikcyjne.json`.
- Przy tej zmianie wszystkie bieżące wzorce v13 i pełne `.oczekiwane.json` podbite do 14
  (tylko `schemaVersion` i `furniture: []` w kondygnacjach domów, także w historii).

## Plan budowy — schemat 15 (E16-01a, ADR-041)

- `stary-format-v14-meble` — projekt v14: dom z parterem i piętrem jak `stary-format-v13-kondygnacje`,
  trzy meble (kolor, odbicie, obrót 90°/270°), styl wnętrza `skandynawski`, procedura `permit`,
  lista kontrolna `projekt`; historia jak w v13 plus `setFurniture`, `batch` (`setFurniture` ×2,
  `setInteriorStyle`), `setProcedure`, `setChecklistStep` — odtwarza projekt. `.oczekiwane.json`
  przeliczony ręcznie według ADR-041: migracja zmienia tylko `schemaVersion` na 15 (bez
  `construction`, historia bez zmian). Wyniki reguł jak w `stary-format-v13-kondygnacje`.
- Przy tej zmianie wszystkie bieżące wzorce v14 i pełne `.oczekiwane.json` podbite do 15
  (tylko `schemaVersion`).

## Kosztorys — schemat 16 (E17-01a, ADR-042)

- `stary-format-v15-budowa` — projekt v15: `stary-format-v14-meble` plus plan budowy (`construction`:
  dwóch wykonawców, dwa wpisy notatnika — jeden ze zdjęciem — trzy kroki); historia jak w v14 plus
  `setConstructionPlan`, `setContractor`, `setConstructionStep`, `setJournalEntry`, `batch` — odtwarza
  projekt. Migracja zmienia tylko `schemaVersion` na 16 (bez `costs`).
- Przy tej zmianie 50 bieżących wzorców v15 i pełne `.oczekiwane.json` podbite do 16 (tylko
  `schemaVersion`); `*.przedmiar.json` bez zmian.

## Test akceptacyjny etapu 17 — `kosztorys-dom-pietrowy` (E17-06, ADR-042)

- `kosztorys-dom-pietrowy.planer.json` — dom, ściany działowe, meble i plan budowy jak w
  `budowa-dom-pietrowy` (dziś = 2027-09-15), plus garaż 4 × 6 m (dach dwuspadowy 30°, brama, okno),
  ogrodzenie po granicy z bramą i dwiema furtkami oraz `costs`: region `14`, 5 nadpisań cen,
  3 pozycje własne (jedna bez stawki VAT), 2 wybrane warianty, budżet ręczny 4 etapów, 15 wydatków
  (2 ze skanami, 2 zwroty, netto bez stawki, nieznany etap / krok / pozycja, krok z innego etapu).
- `kosztorys-dom-pietrowy.ceny-fikcyjne.json` (cennik FIKCYJNY; furtka i okno trzyszybowe celowo
  bez ceny), `kosztorys-dom-pietrowy.warianty-fikcyjne.json` (3 grupy, bez tez). Stawki VAT w
  `costs.vatRates` są zmyślone (1100 i 700 pb) — nie są stawkami z ustawy.
- `kosztorys-dom-pietrowy.oczekiwane.json` (przedmiar, kosztorys, warianty, budżet) i pliki
  `.kosztorys.csv`, `.wydatki.csv`, `.budzet.csv` liczy **niezależny** skrypt
  `kosztorys-dom-pietrowy-licz.py` (arytmetyka całkowita, bez kodu aplikacji; przedmiar domu z
  ręcznego `budowa-dom-pietrowy.przedmiar.json`, stan etapów z ręcznego
  `budowa-dom-pietrowy.oczekiwane.json`). Po uruchomieniu skryptu: `prettier --write` na
  `.oczekiwane.json`. Wyniki reguł fikcyjnych w `.reguly-fikcyjne.json` (garaż sprawdzony ręcznie).
- Czytają je `tests/jednostkowe/koszty/akceptacja-etap17.test.ts` i
  `tests/e2e/akceptacja-etap17.spec.ts`.

## Wyniki reguł i raport zmian (E4-10)

Prawdziwe zestawy (`reguly/WT-2024.json`, `reguly/PB-procedury.json`) są puste (brak tekstów
prawnych), więc oczekiwane wyniki reguł liczymy na **FIKCYJNYM** zestawie
`tests/fikstury/reguly/zestaw-fikcyjny.json` (progi zmyślone, nie są prawem) na dzień 2026-06-01.
Wszystkie 51 wzorców ma pole `regulyFikcyjne` (lista `{regulaId, obiektId, [obiektDrugiId],
element, status, wartosc}` posortowana po regule/obiekcie/elemencie) w `.oczekiwane.json`; pełne
projekty (13 plików v0–v10, których `.oczekiwane.json` jest projektem) mają je w
`<nazwa>.reguly-fikcyjne.json`. Czyta je `tests/jednostkowe/reguly/wzorce-reguly.test.ts`.

- Nowe wzorce `reguly-*` (8): ściana z oknem 4099/4100 mm (próg fikcyjny 4100), ściana bez okien
  3100/3099, budynek przy granicy, ściana nierównoległa, okap i okno dachowe, wiata z autem przy
  granicy, szambo przy studni, działka L z domem przy wcięciu. Wyniki przeliczone ręcznie
  (m.in. progi, okap 3599/3600, okno dachowe 3000/4200, studnia–szambo 15099/15100, odległość
  korony/okapu od narożnika L 1414/707, rotacja wokół `pos`: floor(10000 − 6000·cos 5°) = 4022).
- Dla 43 starszych wzorców wyniki wygenerowane narzędziem; ręcznie sprawdzono kilka: dom 4 m od
  granicy z oknami (ściana W 4000 < 4100), wąska działka z domem 3 m od granicy, garaż przy
  granicy (0 m — reguła „przy granicy”), trójkąt 3-4-5 (przeciwprostokątna).
- Raport: `npm run raport:reguly -- --stary <zestaw.json> --nowy <zestaw.json> [--wyjscie plik.md]`
  (logika w `scripts/raport-regul.ts`, uruchamia ją Vite — bez nowych zależności). Wypisuje liczbę
  zmienionych wyników, projekty i tabelę Markdown; kod wyjścia 0. W CI dopisuje się do
  podsumowania zadania; w E6-06 „stary” = zestaw z gałęzi bazowej.

## Gotowe układy na działce — etap 14 (E14-04, ADR-043)

- `gotowiec-na-dzialce-przed` / `gotowiec-na-dzialce` (v16) — działka trapezowa 1088 m² z drogą (bok 0),
  fikcyjnym MPZP (linie zabudowy 8000 od drogi i 4000 od boku 3, wskaźniki), garażem 6000 × 6000
  i domem 10000 × 8000 do zastąpienia („przed”); „po” = układ `pietrowy-4-sypialnie-garaz`
  wstawiony przez „Zastąp dom”: propozycja 1 → „R” (+90°) → „Odbij”.
- Wszystkie oczekiwane wartości liczy `gotowiec-na-dzialce-licz.py` bez kodu aplikacji (uruchomienie
  w jego nagłówku): `.planer.json` (oba), `.ustawienie.json` (propozycje siłowo, bez i z odbiciem),
  `.gotowce.json` (pos/rot, metraże pokoi, odległości od boków, wskaźniki MPZP, przedmiar posadzek,
  liczby usuwane przy „Zastąp dom”). Wyniki reguł fikcyjnych w `.reguly-fikcyjne.json`
  (odległości sprawdzone ręcznie względem skryptu). Czytają je `gotowce/akceptacja-etap14.test.ts`
  i `e2e/akceptacja-etap14.spec.ts`.

## Długa historia — E23-06a

- `dluga-historia` — NIE plik, lecz generator `generujDlugaHistorie.ts` (deterministyczny): `dom-3-kondygnacje`
  z 3 000 wpisami historii (`batch` po 14 operacji `move`), tekst zwarty > 2 MB (powyżej progu propozycji
  wyczyszczenia). Używany w testach jednostkowych (`bezHistorii.test.ts`) i e2e (Historia wersji, udostępnianie).

## DXF (E22-09a)

`dxf-maly-projekt.projekt.json` → `dxf-maly-projekt.oczekiwane.dxf` (bajt w bajt; `python3 -I tests/wzorcowe/dxf-licz.py`),
`dxf.oczekiwane.json` (punkty i warstwy 3 wzorców; `python3 -I tests/wzorcowe/dxf-wzorce-licz.py`). Skrypty nie używają kodu aplikacji.
