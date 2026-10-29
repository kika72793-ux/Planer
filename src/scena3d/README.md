# src/scena3d

Scena 3D (React Three Fiber, ADR-021). Tylko czyta projekt (właściwość `projekt`), niczego nie
zapisuje i nie zna magazynu ani operacji. Konwersja mm → m **wyłącznie** w `uklad.ts`
(`mmNaScene`); układ: działka (x, y, h) → scena (x, h, −y) względem `srodekSceny`.

- **Właściciel:** `inzynier-3d`
- Czyste (bez Reacta i WebGL, testy w Node): `uklad.ts`, `teren.ts`, `bryly.ts`, `kamera.ts`,
  `oswietlenie.ts`, `jakosc.ts`, `model.ts` (`modelSceny(projekt)`); modele proceduralne
  (E3-02, ADR-022): `materialy.ts`, `siatka.ts`, `wielokaty2d.ts`, `lico.ts`, `budynki.ts`,
  `dachy.ts`, `zadaszenia.ts`, `ogrodzenia.ts`, `modele.ts` — z Three.js tylko `ShapeUtils`.
- Komponenty: `Scena3D.tsx` (eksport domyślny, ładowany leniwie z `src/app`), `Teren`, `Modele`,
  `Bryly`, `Kamera` (OrbitControls, „Dopasuj widok”), `Swiatla`, `HakTestowy`.
- `frameloop="demand"`: rysowanie tylko po zmianie projektu, ruchu kamery i rozmiaru.
- Brak WebGL i utrata kontekstu pokazują komunikat; rzut 2D działa dalej.
- **Hak testowy** `window.__scena` (tylko build `--mode e2e`, tylko odczyt): `klatki` (ostatnie
  20: `numer`, `czas`, `obiekty` — prostopadłościany `{min,max}` w metrach w układzie sceny),
  `teren` (wierzchołki działki `[x, y]` w m względem środka), `srodek` (mm), `kamera`
  (`pozycja`, `cel`), `rysowania` (`gl.info.render.calls` ostatniej klatki, z przebiegiem
  cieni). Jeden bufor klatek na cały czas życia haka: numeracja rośnie bez przerw także po
  zmianie projektu; `teren`, `srodek`, `kamera` i `rysowania` czytane są na żądanie z ostatniego
  stanu sceny. Modele i bryły zastępcze mają `name = obiekt:<id>`, `userData.idObiektu`
  (dokładnie jeden węzeł na obiekt).

## Modele proceduralne (E3-02, ADR-022)

`siatkaObiektu(obiekt, srodek) → SiatkaObiektu | null` (`modele.ts`): trójkąty bez indeksów,
`pozycje` i `kolory` jako `Float32Array` (metry w układzie sceny, liniowe RGB) i `czesci` —
nazwane zakresy trójkątów (`sciany`, `szyby`, `dach`, `okna-dachowe`, `slupy`, `przesla`,
`bramy`). Geometria powstaje w mm w układzie lokalnym obiektu i przechodzi przez `ukladDomu`
oraz `punktNaScene` (metry tylko w `uklad.ts`). `null` dla tarasu, podjazdu, miejsca
postojowego, szamba i studni — te zostają bryłami zastępczymi (`model.ts` filtruje `maModel`).

- **Ściany** (`budynki.ts`, `lico.ts`): grubość `GRUBOSC_SCIANY` (dom 400, garaż i budynek
  gospodarczy 250 mm) do wnętrza od obrysu; ściana `k` to trapez (`trapezyScian`) między bokiem
  obrysu a bokiem linii wewnętrznej, styk po dwusiecznej. Lica (zewnętrzne, wewnętrzne) to
  kolumny w krawędziach otworów i załamaniach profilu spodu dachu, połączone „zamkami”
  łańcuchów wierzchołków — siatka ścian jest zamknięta (każda krawędź w dwóch trójkątach,
  poza h = 0), bez węzłów T. Otwory przelotowe mają ościeża; okno — szybę w połowie grubości
  (obie strony), drzwi — pusty otwór. Dwa otwory stykające się albo dochodzące do tego samego
  narożnika nie mają wspólnej płaszczyzny ościeża (na wysokościach wspólnych — błona
  pominięta); otwór sięgający spodu dachu nie ma nadproża ani wierzchu nad sobą. Otwór
  całkowicie w narożnym klinie (bez przejścia na drugą stronę) jest pomijany. Brak
  `height` / `sill` → `DOMYSLNE_WYMIARY_OTWORU` (kopia ADR-018; test pilnuje zgodności
  z `DOMYSLNY_OTWOR`, bo architektura sceny zabrania importu `projekt/otwory`).
  Linia wewnętrzna niepoprawna (skrzydło węższe niż 2 × grubość) → bryła pełna bez otworów.
- **Dach** (`dachy.ts`): z `polacieDachu` i `wysokoscPolaci`; spód, wierzch (+ `GRUBOSC_DACHU`),
  czoła tylko na bokach leżących na obrysie okapu. Okno dachowe — wycięcie w wierzchu (rama 50
  mm), ościeża i szyba 50 mm pod wierzchem w części `okna-dachowe`; okno węższe niż 100 mm
  jest pomijane (ramy nie rysujemy — nie ma jak jej zrobić bez nakładki wystającej ponad
  pokrycie).
- **Zadaszenia** (`zadaszenia.ts`): słupy 120 (wiata) / 100 mm (altana) w narożnikach licem
  w obrysie i pośrednie co ≤ 3000 mm, do najwyższego punktu spodu dachu nad przekrojem
  (spód dwu-/czterospadowego jest wklęsły, więc maksimum liczymy też na przecięciach boków
  przekroju z krawędziami połaci i w wierzchołkach połaci pod słupem — bez szczeliny pod
  kalenicą). Wysokość jest ograniczona do spodu w najniższym punkcie przekroju +
  `GRUBOSC_DACHU`: słup nigdy nie wystaje ponad pokrycie; przy bardzo dużym spadku (różnica
  spodu nad przekrojem > 200 mm, ok. 60° i więcej) płaski wierzch słupa kończy się więc
  poniżej najwyższego punktu spodu (wąski klin pod dachem), a nie nad pokryciem.
- **Ogrodzenia** (`ogrodzenia.ts`): `elementyOgrodzenia` (słupki, przęsła, skrzydła) w układzie
  działki; słupki 80 mm w wierzchołkach i co ≤ 2500 mm, 120 mm na krawędziach bram, obrócone
  wzdłuż odcinka (w załamaniu — dwusieczna); zamknięte skrzydło bramy ze szczeliną 20 mm.
- **Materiał i wydajność**: `Modele.tsx` liczy siatkę w `useMemo` po referencji obiektu i
  środku sceny, zwalnia starą geometrię i używa jednego wspólnego `MeshStandardMaterial`
  z `vertexColors` — jeden węzeł (jedno wywołanie rysowania + cień) na obiekt.

Granice warstw wymusza ESLint (`eslint.config.js`, ADR-003).
