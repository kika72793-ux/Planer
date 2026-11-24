# src/scena3d

Scena 3D (React Three Fiber, ADR-021). Tylko czyta projekt (właściwość `projekt`), niczego nie
zapisuje i nie zna magazynu ani operacji. Konwersja mm → m **wyłącznie** w `uklad.ts`
(`mmNaScene`); układ: działka (x, y, h) → scena (x, h, −y) względem `srodekSceny`.

- **Właściciel:** `inzynier-3d`
- Czyste (bez Reacta i WebGL, testy w Node): `uklad.ts`, `teren.ts`, `kamera.ts`,
  `oswietlenie.ts`, `jakosc.ts`, `pomiar.ts`, `instancje.ts`, `model.ts` (`modelSceny(site)`); modele proceduralne
  (E3-02, ADR-022): `materialy.ts`, `siatka.ts`, `wielokaty2d.ts`, `lico.ts`, `budynki.ts`,
  `dachy.ts`, `zadaszenia.ts`, `ogrodzenia.ts`, `modele.ts` — z Three.js tylko `ShapeUtils`; szczegóły architektury
  budynków (E9-10): `szczegoly.ts`, `szczegolyOkna.ts`, `szczegolyDach.ts`, `szczegolyCokol.ts`, `szczegolyBryly.ts`;
  nawierzchnie, instalacje, zieleń i samochód (E3-03, ADR-023): `nawierzchnie.ts`,
  `instalacje.ts`, `zielen.ts`, `samochod.ts`.
- Komponenty: `Scena3D.tsx` (eksport domyślny, ładowany leniwie z `src/app`), `Teren`, `Modele`,
  `Kamera` (OrbitControls, „Dopasuj widok”, powrót ze spaceru), `Spacer` (pętla pieszego,
  zdarzenia, nakładka dotyku), `Swiatla`, `Instancje`, `AdaptacjaJakosci`, `Diagnostyka`
  (E3-05), `HakTestowy`; wspólny materiał i `geometriaZSiatki` — `geometriaSceny.ts`.
- `frameloop="demand"`: rysowanie tylko po zmianie projektu, ruchu kamery i rozmiaru.
- Brak WebGL i utrata kontekstu pokazują komunikat; rzut 2D działa dalej. Ponowny montaż
  `Canvas` („Odśwież widok 3D”, „Spróbuj ponownie”, przywrócenie kontekstu) kończy spacer; po
  spacerze fokus wraca na przycisk „Spacer”. Szczegóły utraty kontekstu — „Utrata kontekstu grafiki”.
- **Hak testowy** `window.__scena` (tylko build `--mode e2e`, tylko odczyt): `klatki` (ostatnie
  20: `numer`, `czas`, `obiekty` — prostopadłościany `{min,max}` w metrach w układzie sceny),
  `teren` (wierzchołki działki `[x, y]` w m względem środka), `srodek` (mm), `kamera`
  (`pozycja`, `cel`), `rysowania` (`gl.info.render.calls` ostatniej klatki, z przebiegiem
  cieni). Jeden bufor klatek na cały czas życia haka: numeracja rośnie bez przerw także po
  zmianie projektu; `teren`, `srodek`, `kamera` i `rysowania` czytane są na żądanie z ostatniego
  stanu sceny; `spacer` — `{ pozycja (mm), odchylenie, pochylenie } | null` (poza spacerem
  `null`, w spacerze `kamera.cel` to punkt patrzenia). Modele mają `name = obiekt:<id>`, `userData.idObiektu`
  (zwykły model: jeden węzeł na obiekt; zieleń: `InstancedMesh` z `userData.idObiektow`,
  patrz „Wydajność”). `ustawPoziom(n)` (e2e: wymusza poziom jakości); `wydajnosc` (E3-05, tylko odczyt): `{ probki, klS, p50, p95, poziom,
poziomStartowy, dpr, rozmiarCieni, cienieWKlatce, trojkaty, instancje }`; `klatki[].obiekty` ma
  nadal dokładnie jeden wpis na obiekt (instancje pnia i korony łączone po id); `roslinnosc` (E9-04, tylko odczyt):
  `{ bogate, lod: { blisko, daleko }, korony: { id → { rodzaj, macierz, losowe, lod } }, trawa: { liczba, kepki }, wiatr: { sila, czas }, obrzeze }`;
  `szczegoly` (E9-10, tylko odczyt): `{ budynki: { id → liczby elementów }, emisjaSzyb, emisjaLampy }` (patrz „Szczegóły architektury”);
  prostopadłościan w `klatki[].obiekty` budynku liczony jest **bez** szczegółów (`geometry.userData.obwiednia`).

## Modele proceduralne (E3-02, ADR-022)

`siatkaObiektu(obiekt, srodek) → SiatkaObiektu` (`modele.ts`; `switch` po `o.type` z gałęzią
`never` — typ bez modelu to błąd kompilacji, nie ma brył zastępczych): trójkąty bez indeksów,
`pozycje` i `kolory` jako `Float32Array` (metry w układzie sceny, liniowe RGB) i `czesci` —
nazwane zakresy trójkątów (`sciany`, `szyby`, `dach`, `okna-dachowe`, `slupy`, `przesla`,
`bramy`, `nawierzchnia`, `pokrywa`, `wlazy`, `krag`, `pien`, `korona`, `samochod`). Geometria
powstaje w mm w układzie lokalnym obiektu i przechodzi przez `ukladDomu` oraz `punktNaScene`
(metry tylko w `uklad.ts`).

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
  Spód dachu różniący się od `height` o mniej niż `PRZYCIAGANIE_WYSOKOSCI_SCIAN` (0,05 mm) lico traktuje jak `height` —
  przy nachyleniu 0,01° otwór sięgający stropu dawał pas cieńszy niż 0,01 mm (trójkąty zdegenerowane po zaokrągleniu).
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
- **Nawierzchnie** (`nawierzchnie.ts`): płyty rzutu bez spodu (ściany od h = 0, nic nie leży
  w płaszczyźnie terenu): podjazd 50 mm, miejsce postojowe 70 mm, taras max(`elevation`, 90)
  mm (taras na gruncie jest w 3D wyższy niż w danych — świadomie). Wierzchy różnią się o ≥ 20 mm,
  więc nachodzące na siebie nawierzchnie nie migoczą. Budżet: płyta ≤ 12 trójkątów.
  Znane ryzyka (świadome): wierzch tarasu max(`elevation`, 90) może zrównać się z wysokością
  innego obiektu pod nim lub obok (120 pokrywa szamba, 170 właz, 300 obudowa, 800 kręg) —
  tylko tam, gdzie rzuty się nakładają, i wtedy możliwe migotanie; ściany boczne płyt o
  wspólnej krawędzi (sąsiednie nawierzchnie) są współpłaszczyznowe. Cofnięcie ścian o 1 mm
  do wewnątrz łamałoby kryterium „obwiednia 3D = 2D" (tolerancja 0,005 mm), więc go nie ma.
- **Instalacje** (`instalacje.ts`): szambo — pokrywa (prostokąt rzutu albo 24-kąt) do 120 mm
  i włazy (walec 12-kątny ø min(600, 0,6 × krótszy bok)) do 170 mm: `tank` jeden w środku,
  `treatment` dwa w 1/3 i 2/3 osi x; studnia — pełny walec 24-kątny z pokrywą, `dug` do 800,
  `drilled` do 300 mm. Przy `treatment` średnica włazu ≤ 0,9 × w / 3 (włazy się nie nakładają).
- **Zieleń** (`zielen.ts`): pień (walec 6-kątny, średnica z `pienDrzewa`, `projekt/obiekty.ts`,
  bez denek, do środka korony) i korona — liściaste: elipsoida 12 × 6 pasów (pionowo
  min(ø, 2/3 `height`), wierzchołek na `height`), iglaste: stożek 12-kątny z denkiem od
  `height` / 6; krzew: elipsoida od 0 do `height`. Największy pierścień leży **na** okręgu
  w kątach k · 30° od osi +x działki (faza kompensuje `rot`), więc obwiednia w rzucie to
  dokładnie kwadrat koła. Budżety: drzewo 132 (≤ 200), krzew 120 (≤ 150).
- **Samochód** (`samochod.ts`): 4500 × 1800 × 1500 mm z prostopadłościanów (nadwozie, kabina)
  i czterech kół 8-kątnych; wzdłuż dłuższego boku, wyśrodkowany, tylko gdy się mieści
  (`miesciSieSamochod`): na każdym miejscu postojowym (na płycie, +70 mm) i pod wiatą
  z `parking: true` (po odjęciu słupów, `height` ≥ 1600). Część `samochod` ma 134 trójkąty
  (≤ 300), miejsce postojowe z autem 144 (≤ 320). Nie jest polem w danych projektu.
- **Materiał**: `Modele.tsx` liczy siatkę w `useMemo` po referencji obiektu i środku sceny,
  zwalnia starą geometrię i używa jednego wspólnego `MeshStandardMaterial` z `vertexColors`
  (`MATERIAL_MODELI`) — jeden węzeł (jedno wywołanie rysowania + cień) na obiekt, poza zielenią.

## Kondygnacje w 3D (E13-01e, ADR-039)

- `kondygnacje3d.ts` (czysty): `stropy` (część `stropy`: płyta w obrysie wewnętrznym `liniaWewnetrzna(obrys, wallThickness)` od spodu
  stropu `poziom + height` o `slab`; bez poddasza, ucięta do terenu i `height` domu; otwory na schody — E13-03d),
  `przytnijDom` (widok „Pokaż do”: `height` = poziom + wysokość w świetle wybranej, dach płaski, bez komina i okien dachowych),
  `widokiObiektow` (ściana działowa: poziom swojej kondygnacji, ukrycie wyższych), `opcjePrzelacznika`. Opcje `siatkaObiektu(o, srodek, a, opcje)`.
- Otwory (`budynki.ts`): `sill` od posadzki kondygnacji, nachodzenie w parze (ściana, kondygnacja), ucięcie do terenu (piwnica pod ziemią
  nie jest rysowana) i do stropu nad kondygnacją (`MIN_PRZEGRODA` 50 mm); `Lico` obsługuje kilka otworów w kolumnie (okna nad sobą).
- `gruboscScian(b)`: dom — `wallThickness`, garaż i budynek gospodarczy — `GRUBOSC_SCIANY` (250).
- Nakładka `PrzelacznikKondygnacji` („Pokaż do: Wszystkie / Parter / Piętro”, bez piwnicy i poddasza; stan widoku w `Scena3D`).
  Hak: `__scena.kondygnacje = { pokazDo, siatki }`. Wyłącznik: `PoziomJakosci.kondygnacje` (false — bez stropów i przełącznika).
- Spacer: `StanPieszego.poziom/kondygnacja`; start na piętrze wewnątrz domu, oczy `poziom + WYSOKOSC_OCZU`; ściany zewnętrzne ponad parterem
  pełne; ściany działowe blokują tylko na kondygnacji pieszego. Eksport glTF: zawsze pełny dom (stropy w węźle `id/stropy`).

## Wykończenia pomieszczeń w 3D (E13-04c, ADR-039)

- `wykonczenia3d.ts` (czysty): `wykonczeniaDomu(dom, obiekty)` — pokoje z `pomieszczeniaKondygnacji` + materiał/kolor z
  `rozstrzygnijWykonczenie` (nieznany materiał → wygląd domyślny funkcji + ostrzeżenie), obszary posadzki (minus rzut schodów
  niższej kondygnacji) i sufitu (minus rzut schodów w stropie — jak w przedmiarze). Pamięć per wersja domu: zależy tylko od domu,
  ścian działowych i domów, więc zmiana drzewa/ogrodzenia zwraca tę samą referencję (siatka domu się nie przebudowuje).
  `dodajWykonczenia` → części siatki `posadzki` (10 mm nad posadzką kondygnacji), `sufity` (10 mm pod spodem stropu),
  `okladziny` (5 mm przed licem ścian zewnętrznych i działowych w obrębie pokoju; okna i drzwi wycięte). Kolor to kolor
  wierzchołków, rodzaj PBR — atrybut `powierzchnia` (`BudowniczySiatki.trojkat(..., rodzaj)`).
- To **płaskie, jednostronne okładziny**, nie bryły: testy zamkniętości (krawędź w dwóch trójkątach) ich nie dotyczą; siatka domu
  bez opcji `wykonczenia` (domyślna) jest jak przed zadaniem. Brak posadzki pod terenem (piwnica), poddasze (skosy) tylko
  z posadzką, „Pokaż do” ucina kondygnacje wyższe i sufit wybranej (dach zdjęty — widać posadzkę z góry).
- Wyłącznik: `PoziomJakosci.wykonczenia` (0–3 włączone, 4 = jak dziś). Wszystko w siatce domu — budżet wywołań bez zmian.
  Clipper/pomieszczenia są w chunku `Scena3D` (nie w `index`). Stropy: obszary płyt (Clipper) pamiętane per kondygnacja
  (`obszarStropu`), więc zmiana „Pokaż do”/poziomu nie woła Clippera ponownie.
- Hak: `__scena.wykonczenia = { wlaczone, pokoje: [{ domId, kondygnacja, klucz, nazwa, kolorPodlogi, podloga|sciana|sufit:
{ kolor, material (id katalogu albo null), rodzaj }, ostrzezenia }] }` oraz `ekranZMm(x, y, h)` (punkt działki → px strony,
  do próbek piksela). Test: `tests/e2e/wykonczenia-3d.spec.ts` (wzorzec `wykonczenia-3d`).

## Meble w 3D (E15-01e, ADR-040)

- `meble3d.ts` (czysty): `siatkaMebli(dom, srodek, katalog | null, { doKondygnacji })` → jedna scalona siatka (część `meble`)
  na dom z `zakresy` trójkątów per mebel (`id`, `catalogId`, `kondygnacja`, `od`, `liczba`). Szablon bryły (mm, układ mebla, po skali do
  `size` i odbiciu) jest pamiętany per (`catalogId`, `size`, `mirror`) i katalog; wstawienie = obrót o `dom.rot + rot`, przesunięcie i
  `mmNaScene` (metry tylko w `uklad.ts`). Mebel stoi na posadzce swojej kondygnacji (`poziomyKondygnacji`), `size[2]` to wysokość.
  Kolor elementów `kolorowana`: `color` mebla, inaczej `kolorDomyslny` pozycji (styl wnętrza — E15-03b); rodzaj PBR z bryły
  (nieznana nazwa → neutralny). Nieznany `catalogId` albo brak katalogu → prostopadłościan `size`, rodzaj neutralny, szary.
  Walec z osią y ma lustrzaną parametryzację (x, z), więc obieg trójkątów odwracamy — test objętości ze znakiem pilnuje obiegu.
- „Pokaż do” ukrywa meble kondygnacji wyższych od wybranej. `idMeblaTrafienia(userData, faceIndex)` — id mebla z
  `userData.zakresyMebli` (wyszukiwanie binarne; trójkąty bez indeksów, więc `faceIndex` = numer trójkąta).
- `Meble3D.tsx`: węzeł `meble:<domId>` (`userData.idDomuMebli`, **nie** `idObiektu` — hak `klatki[].obiekty` i `kondygnacje.siatki`
  liczą tylko modele obiektów) = +1 wywołanie rysowania i +1 w przebiegu cieni na dom z meblami; wzorce bez mebli bez zmian.
  Klik w meble zaznacza dom (osobne zaznaczanie mebli — E15-02). Katalog ładuje `katalogSceny.ts` (`import('@dane/meble/katalog.json')`
  w kawałku sceny, dopiero gdy dom ma meble; do czasu wczytania mebli nie rysujemy; błąd → prostopadłościany).
- **Siatka domu nie zależy od mebli:** `Modele` podaje modelowi i `wykonczeniaDomu` dom zastąpiony przez `domBezZmianMebli` (poprzednia
  referencja, jeśli zmieniły się wyłącznie tablice `furniture`), więc przesunięcie mebla (operacja `setFurniture`) przebudowuje tylko siatkę mebli.
- Wyłączniki: `MEBLE_WLACZONE` (stała) i `PoziomJakosci.meble` (poziomy 0–3 tak, 4 nie — bez siatki i bez pobierania katalogu).
- Eksport glTF: dom ma dzieci `<domId>/meble/<mebelId>` z `extras.catalogId` i `kondygnacja` (zawsze wszystkie kondygnacje).
- Hak: `__scena.meble = { domId → { liczba, trojkaty, obwiednie: { mebelId → {min, max} } } }` (metry sceny, z wierzchołków siatki).
  Testy: `tests/jednostkowe/scena3d/meble3d.test.ts`, `tests/e2e/meble-3d.spec.ts`, wzorzec `meble-3d` z ręcznymi obwiedniami.

## Budowa w czasie (E16-03b, ADR-041)

- `budowa3d.ts` (czysty): scena dostaje `widokBudowy: WidokBudowy | null` (prop `Scena3D`, z `src/budowa`) i przebudowuje
  siatkę budynku w `siatkaObiektu(..., { budowa })`: filtr części (`filtrujCzesci`; części spoza modelu budowy, np. słupy, zostają),
  mury do kondygnacji `kondygnacjeMurow` (piwnice się nie liczą; wierzch murów = wierzch stropu, gdy strop położony), stropy nad
  `kondygnacjeStropow` kondygnacjami, nowa część `fundamenty` (ława: obrys + odsadzka minus linia wewnętrzna − odsadzka, 0 … wysokość
  nad terenem; poza obwiednią obiektu w haku), kolor „surowy” ścian (`scianaSurowa` na lico zewnętrzne do elewacji `gotowa`,
  `scianaWnetrzaSurowa` we wnętrzu do `tynk`). Obiekty spoza budynków — wg `widok.obiekty`; meble — gdy `meble` w widoku.
- Pamięć siatek per obiekt × klucz widoku (`kluczBudowy`, `Modele.tsx`) — powrót do dnia nie przebudowuje domu. Wyłącznik:
  `PoziomJakosci.budowa`. Spacer i eksport glTF zawsze bez filtra. `null` → siatki identyczne jak przed etapem 16.
- Hak `__scena.budowa` (części i trójkąty per dom, echo widoku) i, tylko w e2e, `__scena.ustawDzienBudowy(dzień)` (suwak „na dzień” to E16-03c).

## Wydajność (E3-05, ADR-025)

Kryterium (≥ 30 kl./s na średnim telefonie z Androidem) sprawdza **właściciel na urządzeniu**
według procedury z ADR-025; do tego czasu zadanie ma status 🟡.

- **Instancje zieleni** (`instancje.ts`, `Instancje.tsx`): cztery rodzaje (`pien`,
  `korona-lisciasta`, `korona-iglasta`, `krzew`), każdy to jeden `InstancedMesh` z siatki
  jednostkowej (r = 1, wysokość 0…1 albo −1…1; zamiana osi bez jednostek) i macierzy
  „przesunięcie + skala osi”, bez obrotu instancji: `rot` drzewa nie zmienia skali, ale (jak dla każdego obiektu) obraca środek korony wokół `pos` — wierzchołki zgodne z `siatkaObiektu` (0,005 mm).
  `czyInstancjonowany`: `tree`, `shrub`, poza iglastym z `height` < 3 mm (zwykły model).
  Pojemność = potęga 2 (`pojemnoscInstancji`), `count`, `computeBoundingSphere()`,
  `userData.idObiektow[instanceId]` → id obiektu (zaznaczanie w E3-06). Puste rodzaje nie są
  montowane. Słupki ogrodzeń i słupy wiat zostają w siatce obiektu.
- **Cienie statyczne** (`Swiatla.tsx`): `autoUpdate = false`, `needsUpdate` po montażu, zmianie
  `projekt.objects` / `site` i poziomu (po utracie kontekstu powstaje nowy `Canvas`); `PCFShadowMap`
  (`shadows="percentage"`), `shadow.radius` z `promienCieniPoziomu` (poziomy 0–2 co najmniej 3, 3–4 z
  profilu: komputer 3, telefon 1; patrz „Cienie kaskadowe”). Zmiana rozmiaru
  mapy: `map.dispose()`, `map = null`. Na poziomie 4 bez cieni (`castShadow` światła wył.,
  `needsUpdate` nie jest ustawiane, `shadow.map` zwolniona); `cienieWKlatce` (`cienie.ts`) wymaga
  światła z `castShadow`.
- **Poziomy jakości** (`jakosc.ts`): 0–4 (DPR maks., mapa cieni, kto rzuca cień); start 0 na
  komputerze, 1 na telefonie (`(pointer: coarse)`). DPR przekazuje `Scena3D` do `Canvas`
  (`dprPoziomu`, nie mniej niż 1; wewnętrznie R3F wywołuje `setDpr`) — jedno źródło prawdy, bez
  własnego `setDpr`, który `Canvas` cofnąłby przy najbliższym renderze. `AdaptacjaJakosci` (priorytet `useFrame` 0) co 250 ms woła
  `nastepnyPoziom` na własnym `PomiarKlatek`; progi w `PROGI_ADAPTACJI`. Blokada powrotu na
  poziom, z którego zeszliśmy: 60 s, 120 s, potem do końca spaceru (`HistoriaZejsc`) — bez
  oscylacji poziomów.
- **Pomiar** (`pomiar.ts`): `PomiarKlatek` (bufor 4800 (40 s przy 120 Hz), p50/p95 najbliższej rangi, kl./s =
  1000 / średnia); próbki dodaje tylko `PetlaSpaceru` w klatkach ciągłego ruchu. Bez `StatsGl`
  (druga kopia three) — w paczce nie ma `stats-gl`.
- **Tryb diagnostyczny**: `?diagnostyka=1` (`czyDiagnostyka`, odczyt raz przy montażu) pokazuje
  panel `Diagnostyka.tsx` (`data-testid="diagnostyka-3d"`), zwinięty do jednej linii
  (kl./s, p95, poziom) w prawym górnym rogu sceny pod przyciskami (prawa połowa; lewa — komunikat
  spaceru); „Szczegóły” (`aria-expanded`) rozwija go (max-h, przewijanie, nie zachodzi na
  przyciski, komunikat ani joystick; od 360 px): p50,
  próbki, rysowania, trójkąty, cienie w klatce, DPR i bufor, poziom, GPU; „Zeruj pomiar”,
  „Kopiuj wynik” (bez `navigator.clipboard` — zaznaczone pole tekstowe), „Adaptacja jakości”. Odświeżanie co 500 ms, bez `invalidate()`; niczego nie
  zapisuje. Bez parametru nie montuje się (`SondaRenderera` też nie).
- **Teren**: `modelSceny(site)` w `useMemo` po `projekt.site`, `Teren` w `memo` po referencji,
  `ShapeGeometry` w `useMemo` ze zwalnianiem.

## Utrata kontekstu grafiki (poprawki po recenzji etapu 9)

- `ObslugaKontekstu` (`Scena3D.tsx`) podpina `gl.onDeviceLost` (oryginał zostaje wywołany) → komunikat „Utracono kontekst
  grafiki” z przyciskiem „Odśwież widok 3D”. Działa na obu backendach: WebGL2 woła `onDeviceLost` po `webglcontextlost`,
  a WebGPU nie wysyła zdarzenia na płótnie, tylko `device.lost`.
- `WebGPURenderer` po utracie urządzenia nie wraca do pracy (three ustawia `_isDeviceLost` na stałe, `render` i
  `compileAsync` nic nie robią), więc `webglcontextrestored` **nie** odświeża starego renderera: buduje nowy `Canvas`
  (`proba + 1`), tak jak przycisk. Nowy `Canvas` = nowy renderer, światła, cienie i hak (numeracja klatek od 1);
  poziom jakości zostaje, spacer się kończy.
- `Canvas` i napis „Przygotowuję scenę…” mają **różne** klucze (`canvas-n`, `przygotowanie-n`). Wcześniej oba miały `key={proba}`:
  zdublowany klucz rodzeństwa sprawiał, że React nie usuwał starego `Canvas` po `proba + 1` — w DOM zostawało drugie
  `<canvas>` (na telefonie przesłaniało przyciski panelu), a stary renderer nie był zwalniany. E2E sprawdza jedno `<canvas>`.
- Utrata przy **ręcznie wybranym Ultra** (poziom 0, `trybPoUtracieKontekstu`): po odtworzeniu tryb i poziom schodzą o jeden
  (Wysoka), nowy `Canvas` dostaje renderer tego poziomu z tabeli (WebGL2 zamiast WebGPU — urządzenie WebGPU właśnie
  padło) i widać jednozdaniową informację (10 s). To zmiana na tę sesję — nie ma `zapiszTryb`, więc w `localStorage`
  zostaje wybór użytkownika. Auto i niższe poziomy bez zmian (adaptacja / lżejszy poziom).
- Test: `tests/e2e/wydajnosc.spec.ts` (nowy hak po przywróceniu i faktyczne rysowania, `rysowania > 0`).

## Spacer (E3-04, ADR-024)

Spacer **nigdy nie wysyła operacji** i niczego nie zapisuje: pozycja, kierunek i tryb to stan
sceny (`SterowanieSpaceru`), nie projektu, historii ani `localStorage`.

- **Przeszkody** (`przeszkody.ts`, `przeszkodySpaceru(projekt) → Przeszkoda[]` w mm, układ
  działki): z tych samych funkcji co modele — `scianyModelu` / `otworyPrzelotowe`
  (`budynki.ts`), `slupyZadaszenia` + `rogiSlupaZadaszenia`, `elementyOgrodzenia` + `rogiSlupka` i
  `plyta`, `obrysSamochodu` (`samochod.ts`), `pienDrzewa`, `wysokoscNawierzchni`. Ściana to
  czworokąty [zewn. s0…s1] × [wewn. t0…t1] pocięte **między drzwiami przechodnimi** (`door`,
  dół ≤ 200 mm, góra ≥ 1750 mm, szczelina `bi − ai` > 500 mm = 2 × promień). Okno — nigdy.
  Drzwi pominięte w 3D (narożny klin) i wąskie skrzydło (bryła pełna) to ściana pełna. Wnętrze
  budynku jest wolne. Dalej: słupy wiat i altan (dach nad głową nie koliduje), słupki, przęsła
  i zamknięte skrzydła bram, pnie, auto (miejsce postojowe, wiata z `parking`), taras o wierzchu
  wyższym niż 200 mm, ogrodzenie wyższe niż 200 mm, studnia, boki granicy jako odcinki. Nie:
  krzew, korona, szambo, podjazd, płyta miejsca postojowego. Reguła: przeszkoda, gdy wierzch
  modelu jest wyżej niż `PROG_STOPNIA` (200 mm).
- **Pieszy** (`spacer.ts`): koło `PROMIEN_PIESZEGO` 250 mm, oczy `WYSOKOSC_OCZU` 1650 mm.
  `krokPieszego(stan, wejscie, indeks, dt)` — chód 1400 / bieg (Shift) 3000 mm/s, obrót
  strzałkami 90°/s (`obrot` > 0 — w lewo), ruch po skosie normalizowany, ślizg przez
  `przesunKolo` (`src/geometria/kolizje.ts`). `akumulujCzas` — stały krok 1/60 s, czas klatki
  ≤ 0,1 s, ≤ 6 kroków. `obrocWidok` (mysz 0,0025, dotyk 0,005 rad/px; ruch w prawo obraca
  w prawo, pochylenie ± 80°), `kameraPieszego` (cel 1 m przed oczami, metry przez `uklad.ts`).
- **Start** `startPieszego(projekt, indeks)`: bok drogi (bez drogi: normalna zewnętrzna
  najbliższa lokalnemu −y), środek boku odsunięty o 1500 mm do wnętrza, patrzy do wnętrza.
  Zajęte → odsunięcia 1500, 3000, 6000, 10 000 mm (pętla zewnętrzna) × położenia t = 0,5; 0,4;
  0,6; … (wewnętrzna), potem siatka 500 mm najbliższa środka boku; brak miejsca → `Wynik` z błędem.
  Punkt wewnątrz obrysu domu, garażu lub budynku gospodarczego (`obrysyBudynkow`) odpada.
  `wyprowadzZPrzeszkody` — po zmianie projektu: najbliższy wolny punkt poza budynkami w pierścieniach 250 mm
  do 5 m, inaczej start, inaczej wyjście ze spaceru z komunikatem.
- **Tryby** (`Scena3D.tsx`): przycisk „Spacer” → „Zakończ spacer”;
  „Dopasuj widok” ukryty w spacerze. Wejście zapamiętuje pozę orbity (`Kamera` → `rejestruj`),
  odmontowuje `OrbitControls`, ustawia `role="application"` i fokus na kontenerze; wyjście
  odtwarza pozę (nie dopasowanie). `widoczny=false`, nowy plik (`kluczDopasowania`) i brak
  miejsca po zmianie projektu kończą spacer. Komunikat `role="status"` pojawia się razem z treścią.
- **Sterowanie** (`Spacer.tsx`): klawisze po `e.code` na kontenerze (W A S D, strzałki, Shift);
  **każdy** keydown w spacerze kończy na kontenerze (`stopPropagation`), więc skróty edytora
  z `App` (Delete, Ctrl+Z, Esc) nie działają. Esc bez Pointer Lock kończy spacer; z blokadą
  zwalnia kursor (komunikat „Kliknij scenę…”). Przeciąganie myszą rozgląda zawsze, krótkie
  kliknięcie prosi o Pointer Lock. Utrata fokusu i ukrycie karty zerują klawisze. Telefon
  (`(pointer: coarse)`): `JoystickWirtualny` + prawa połowa sceny do rozglądania (osobny
  `pointerId`). `frameloop="demand"`: `invalidate()` tylko, gdy jest wejście; pierwsza klatka
  po przerwie to jeden krok symulacji.

## Zaznaczanie w 3D (E3-06, ADR-026)

- `zaznaczanie.ts` (czysty): `idTrafienia(userData, instanceId)`, `RozpoznawanieKlikniecia`
  (przycisk główny, jeden wskaźnik, ≤ 6 px mysz/pióro, < 8 px dotyk; liczy się największe oddalenie
  od startu — `ruch` z `pointermove` w capture, więc obrót tam i z powrotem nie zaznacza, E20-06). `Scena3D` dostaje
  `zaznaczone` i `naZaznacz(id | null, shift)`; scena nic nie zapisuje, decyduje `App`.
- Jeden `onClick` na grupie `modele` (`stopPropagation` → wybór tylko najbliższego trafienia);
  klik w pustkę → `onPointerMissed` → `naZaznacz(null, shift)`. Ocena „klik czy przeciągnięcie”
  przy `pointerup` (capture na kontenerze), przed `click` R3F. W spacerze oraz bez `naZaznacz`
  nic nie jest podpinane; bez `onPointerOver/Move` na modelach (brak raycastingu przy ruchu).
- R3F 9.8.2: `onPointerMissed` działa tylko, gdy `click` nie trafił w nic **i** przesunięcie od
  `pointerdown` ≤ 2 px (`offsetX/Y`, na sztywno w `events`); `onClick` obiektów nie ma progu (dostaje
  `e.delta`). Nasz próg 6/10 px stosuje się więc do trafień, a dla pustego miejsca obowiązuje
  ostrzejsze 2 px — skutek: rzadsze odznaczanie, nigdy fałszywe.
- Podświetlenie: węzeł obiektu dostaje `MATERIAL_ZAZNACZONY` (emisja `#c026d3`, 0,35; siatki i
  obwiednie bez zmian). Instancje: `instanceColor` biały od montażu (bez rekompilacji shadera),
  zaznaczone mnożone przez `KOLOR_ZAZNACZENIA_INSTANCJI`; `useLayoutEffect` + `invalidate()`.
- Hak: `klatki[].zaznaczone` (id narysowanych jako zaznaczone, posortowane) i
  `punktEkranu(id)` (środek górnej ściany w px strony albo `null`).

Granice warstw wymusza ESLint (`eslint.config.js`, ADR-003).

## Materiały PBR i tekstury proceduralne (E9-01)

- `grafika/powierzchnie.ts` (czysty): rodzaje powierzchni (tynk, cegła, drewno, dachówka, blacha,
  kostka, beton, trawa, szkło, metal; 0 = neutralna) z roughness, metalness, skalą kafelka w m i
  siłą normalnej; `POWIERZCHNIA_KOLORU` mapuje każdą nazwę z `KOLORY` na rodzaj.
- `BudowniczySiatki` wpisuje w wierzchołek atrybut `powierzchnia` (indeks rodzaju) na podstawie
  koloru — bez UV, bez zmian w budowniczych modeli.
- `grafika/tekstury.ts` (czysty, deterministyczny): jedna `DataArrayTexture` 256×256×rodzaje,
  RGBA = szczegół, szorstkość, gradient normalnej (x, y). Bez plików, więc bez licencji.
- `grafika/materialPowierzchni.ts`: węzły TSL (E9-08; `onBeforeCompile` usunięty) na
  `MeshStandardNodeMaterial` — mapowanie trójpłaszczyznowe po współrzędnych świata (m ÷ skala
  rodzaju); kolor wierzchołka zostaje barwą. Zmiana trybu szczegółu (0/1/2) przebudowuje węzły
  zarejestrowanych materiałów (jedna rekompilacja); 0 = dawny wygląd, bez próbkowania tekstury.
  Materiały modułowe: `zastosujPowierzchnie` (`dispose` wyrejestrowuje); materiały komponentów (`Teren`):
  `zarejestrujPowierzchnie` w **efekcie** z wyrejestrowaniem w sprzątaniu — StrictMode odtwarza efekty bez
  ponownego `useMemo`, więc rejestracja w `useMemo` zostawiałaby materiał w użyciu poza rejestrem (teren bez tekstur).
- Jakość: `PoziomJakosci.szczegol` (2,2,1,1,0). Teksturę tworzy `grafika/Powierzchnie.tsx` dopiero
  w chunku `Scena3D` przy pierwszym szczególe > 0 (JS startowy 2D bez zmian) i zwalnia przy wyjściu.
- Brak `src/wspolne/flagi.ts` w repozytorium — wyłączenie = poziom `szczegol: 0`.

## Renderer WebGPU z rezerwą WebGL2 (E9-08, ADR-038)

- `grafika/renderer.ts`: `fabrykaRenderera(wymusWebGL)` → `gl` dla `Canvas` (`WebGPURenderer`,
  `await init()`); bez `navigator.gpu` sam schodzi na backend WebGL2. Wybór wg
  `PoziomJakosci.renderer` poziomu **startowego** (adaptacja w trakcie nie przełącza backendu).
  `three/webgpu` jest tylko w chunku `Scena3D`.
- Cienie: `WebGPURenderer` nie ma `shadowMap.autoUpdate/needsUpdate` — steruje `light.shadow`
  (`Swiatla.tsx`, `stanCieni` w `cienie.ts`).
- `info`: pętla animacji renderera zerowałaby licznik co klatkę, więc `autoReset = false` i własne
  zerowanie na początku `render()`; `wywolaniaRysowania` nie liczy przebiegu „Output Color Transform”.
- Linie: `drei <Line>` (ShaderMaterial) zastąpione `grafika/Linia.tsx` (`Line2NodeMaterial`).
  Nie używać w scenie `ShaderMaterial`/`onBeforeCompile` — tylko materiały węzłowe.

## Niebo, słońce i oświetlenie obrazem (E9-02)

- `grafika/polozenieSlonca.ts` (czysty): algorytm NOAA — azymut (° od północy) i wysokość słońca
  dla daty ISO i godziny zegarowej w Warszawie (z czasem letnim) oraz położenia WGS84.
  `polozenieDzialki(site)`: z `origin2180` (PL-1992 → WGS84, `stopnie1992` w `geometria/uklad1992.ts`)
  albo środek Polski 52°N 19°E.
- `oswietlenie.ts`: `slonce(north, obwiednia, azymut, wysokosc)`; `grafika/niebo.ts` (czysty):
  kolor i natężenie słońca, półkuli i środowiska wg wysokości słońca; noc = słaby niebieski
  „księżyc” bez ostrych cieni (`cien` = wysokość ≥ 3°), światło nie niżej niż 5° nad horyzontem.
- `grafika/Niebo.tsx`: `SkyMesh` (TSL) renderowany `CubeCamera` do mapy sześciennej 256 px →
  `scene.background` (jedno próbkowanie na piksel) oraz do drugiej, 64 px (E9-12), z której powstaje
  PMREM (`fromCubemap`) → oświetlenie obrazem
  (bez pobierania HDRI). Środowisko dostają tylko materiały modeli (`envNode`, `ustawSrodowisko`
  w `materialPowierzchni.ts`), nie teren: PBR z mapą środowiska to ok. +50% czasu klatki na
  programowym GL, a teren to większość pikseli (ambient daje mu światło półkuli). Tło z PMREM
  (cubeUV) kosztowało +34%, PMREM 512 px bywał kilka razy wolniejszy. Zasoby wspólne, zmienia się
  tylko `sunPosition`; przeliczane przy zmianie kierunku słońca (nie co klatkę).
  `PoziomJakosci.niebo = false` (najniższy) — płaskie tło, bez środowiska.
- `PanelSlonca.tsx`: nakładka (data + suwak godziny co 15 min, klawiatura i dotyk), widoczna w orbicie.
  Scena dostaje czas z 250 ms zwłoki (`ZWLOKA_SLONCA_MS`). Domyślnie dziś 12:00; w buildzie `e2e`
  stała data 2026-06-21. Hak e2e: `window.__scena.slonce = { azymut, wysokosc, deklinacja }`.
- Chmur w `SkyMesh` nie używamy (zależą od czasu — psułyby powtarzalność zrzutów).

## Efekty obrazu (E9-03, część a)

- **Tone mapping AgX + ekspozycja** (`grafika/Efekty.tsx`, `Tonowanie`, `EKSPOZYCJA` 1,2): na każdym
  poziomie, także bez łańcucha (renderer stosuje go w przebiegu wyjściowym) — zmiana poziomu nie
  zmienia kolorów. R3F ustawia ACES przy konfiguracji; nadpisujemy po niej. Zrzuty `scena3d-zrzuty`
  (poziom 2, bez łańcucha) zmieniły się tylko przez AgX.
- **Łańcuch** (`grafika/lancuch.ts`, `RenderPipeline` z `three/webgpu` — w 0.186 `PostProcessing` jest
  przestarzałe): `pass(scena)` (bez MSAA, jedno rysowanie sceny) → GTAO (`GTAONode`, normalne z głębi,
  bez MRT) z rozmyciem `depthAwareBlur` (poziomo + pionowo) → bloom → SMAA albo FXAA → tone mapping.
  Podpięty do R3F przez `useFrame(…, 1)`: dodatni priorytet zabiera R3F rysowanie, a `frameloop="demand"`
  zostaje (klatka tylko po `invalidate()`); subskrypcje o priorytecie 0 (adaptacja, hak, spacer)
  wykonują się wcześniej. Moduł `lancuch` ładuje się dynamicznie (osobny kawałek ~69 kB, ok. 41 kB gzip) dopiero przy
  pierwszym poziomie z łańcuchem — telefon go nie pobiera, JS startowy 2D bez zmian.
- **Tabela** (`PoziomJakosci.ao | bloom | aa`; SSR i SSGI poziomu 0 — część d, niżej): 0 — AO pełne + bloom + SMAA; 1 — AO w połowie rozdzielczości
  - FXAA; 2–4 — bez łańcucha (rysowanie wprost z MSAA). `efektyPoziomu(poziom, ograniczone)` zwraca to, co
    faktycznie działa: **telefon i tablet (`(pointer: coarse)`) oraz renderowanie programowe**
    (`czyRendererProgramowy`: SwiftShader, llvmpipe… z `UNMASKED_RENDERER_WEBGL`, `opisGpu`) nie dostają
    łańcucha. Powód: charakter ADR-025 („telefon bez SSAO”; poziom startowy telefonu to 1, który w tabeli ma
    AO) i koszt — na SwiftShader (e2e) klatka na poziomie 0 rośnie z ok. 235 do ok. 650 ms (×2,8).
    `?efekty=1` wymusza łańcuch według tabeli (diagnostyka, testy), `?efekty=0` go wyłącza. Poziom wybrany
    ręcznie w przełączniku jakości (E9-03b) znosi to ograniczenie — patrz niżej (`?efekty=` zostaje ważniejsze).
- **Wyłączanie:** każdy efekt = pole w tabeli poziomów (`ao: 'brak'`, `bloom: false`, `aa: 'msaa'`);
  całość — `?efekty=0`. Flagi `src/wspolne/flagi.ts` w repozytorium nadal nie ma.
- **SMAA a rysowanie na żądanie:** `SMAANode` wczytuje tekstury szukania i powierzchni asynchronicznie (`Image.onload`),
  a nic nie zamawia wtedy klatki — statyczny obraz zostałby bez AA do ruchu kamery. `obrazy.ts`
  (`poWczytaniuObrazow`) czeka na `load` obu obrazów (pola prywatne węzła; brak pola → bez czekania) i woła
  `invalidate()` przekazane do `zbudujLancuch`; od razu, jeśli obrazy już są (zdarzenie `load` bywa wtedy jeszcze w
  kolejce, więc klatka zamawiana jest ponownie).
- **TRAA pominięty:** potrzebuje kolejnych klatek z drganiem kamery i wektorów ruchu; przy rysowaniu na
  żądanie po ruchu kamery powstaje jedna klatka z niezbieżnym drganiem krawędzi.
- **Bloom:** próg 1,5 (liniowo, przed tone mappingiem), niebo (głębia 1) wyłączone z bloomu. Ściany w
  słońcu mają ok. 1,0–1,4: próg 1,0 dawał welon na całej ścianie. W dziennych widokach wzorców bloom
  jest więc praktycznie nieaktywny (0 pikseli różnicy) i zareaguje na odblaski oraz mocne światła (E9-10).
- **Liczniki:** `wywolaniaRysowania` i `trojkatyKlatki` nie liczą `QuadMesh` (przebieg wyjściowy, GTAO,
  rozmycie, bloom, SMAA) ani tła nieba — sama scena rysuje się raz, więc liczby są takie same z łańcuchem
  i bez (sprawdzone: 11/11 rysowań wzorca `modele-3d` na poziomie 0, 6/6 w spacerze).
- **„GPU stall due to ReadPixels”:** to artefakt Chrome w trybie programowym (SwiftShader, headless) —
  pojawia się też w pustej stronie z jednym `getContext('webgl2')` i nie pochodzi z kodu aplikacji
  (nikt nie woła `readPixels`; sprawdzone przechwyceniem `readPixels`). Nic do naprawienia.

## Przełącznik jakości (E9-03b)

- **Nakładka** `PrzelacznikJakosci.tsx`: przycisk „Jakość: Auto” jako pierwszy w prawym górnym rzędzie sceny
  (przed „Dopasuj widok” i „Spacer”; rząd zawija się, a na telefonie przyciski mają `px-2`, więc z najdłuższą
  etykietą „Jakość: Oszczędna” mieszczą się w jednej linii od 360 px). Otwiera listę: Auto, Ultra, Wysoka, Średnia,
  Niska, Oszczędna (= `auto`, poziomy 0–4) z jednoliniowym opisem pod nazwą (`OPCJE_JAKOSCI` w `trybJakosci.ts`).
  W spacerze nakładki nie ma (jak panelu słońca). Lista jest pod rzędem, równo z jego prawą krawędzią; jej wysokość i
  szerokość mieszczą się w scenie (przewijanie), więc na niskiej scenie telefonu widać kilka opcji naraz.
- **ARIA i klawiatura:** przycisk ma `aria-haspopup="listbox"`, `aria-expanded`, `aria-controls`; lista `role="listbox"`
  z `aria-activedescendant`, opcje `role="option"` + `aria-selected` (nazwa z `aria-labelledby`, opis z
  `aria-describedby`). ↓ / ↑ na przycisku otwiera, na liście ↑ ↓ Home End poruszają się bez zawijania, Enter / spacja
  zatwierdza, Esc zamyka i oddaje fokus przyciskowi, Tab zamyka. Obsłużone klawisze mają `stopPropagation`, więc Esc
  nie odznacza obiektu (skróty edytora słuchają `window`). Klik i dotyk w opcję; klik poza listą i utrata fokusu ją
  zamykają. Bez `role="status"` i `<output>` (testy szukają jednego `status` w `main`).
- **Stan** (`Scena3D.tsx`): `wybor: TrybJakosci` (`'auto' | 0…4`). Auto = poziom startowy profilu + adaptacja
  (`AdaptacjaJakosci`); stały poziom = adaptacja wyłączona i ten poziom. Powrót do Auto po wyborze ręcznym ustawia
  poziom startowy (w orbicie adaptacja nie ma próbek, więc inaczej poziom zostałby ręczny); „Auto” przy Auto nie
  cofa poziomu wybranego przez adaptację. Przełącznik „Adaptacja jakości” w panelu diagnostycznym dzieli ten stan:
  `aktywna = adaptacja && wybor === 'auto'`; wyłączenie w panelu jest tymczasowe i niczego nie zapisuje (jak dotąd),
  włączenie to wybór „Auto”.
- **Zapis:** `localStorage`, klucz `planer-dzialki-jakosc-3d` (`auto` albo `0`…`4`), odczyt przy montażu sceny,
  zapis przy wyborze (`wczytajTryb` / `zapiszTryb`; brak dostępu, wyjątek, zła wartość → Auto). To ustawienie
  widoku — nie ma go w pliku projektu, historii ani operacjach.
- **Łańcuch efektów a wybór ręczny:** `urzadzenieOgraniczone` (`jakosc.ts`): `?efekty=` > wybór ręczny > urządzenie.
  Ultra i Wysoka wybrane ręcznie włączają łańcuch także na telefonie i renderze programowym (świadoma decyzja;
  na SwiftShader klatka kosztuje wtedy ok. ×2,8). Średnia, Niska i Oszczędna nie mają łańcucha w tabeli.
- **Renderer:** backend (WebGPU / WebGL2) wybierany jest raz przy montażu wg poziomu na starcie (zapamiętany wybór
  albo profil); późniejszy wybór poziomu go nie przełącza (wymagałby nowego `Canvas`);
  wyjątek: odtworzenie sceny po utracie kontekstu przy Ultra (patrz „Utrata kontekstu grafiki”). Poziom 0 nadal może pracować
  na WebGL2 po wyborze z poziomu 1+ — łańcuch efektów działa na obu backendach.
- **Hak e2e:** `window.__scena.jakosc = { tryb, poziom }` (`tryb`: `'auto'` albo 0–4); `ustawPoziom` bez zmian
  (nie zmienia trybu, więc nie włącza łańcucha). Test: `tests/e2e/jakosc.spec.ts`.
- **Zrzuty** `scena3d-zrzuty` (telefon: `demo-orbita`, `modele-3d-orbita`) odświeżone po obejrzeniu: różnica to wyłącznie
  nowy przycisk w górnym rzędzie i węższe wypełnienie przycisków na telefonie.

## Cienie kaskadowe i miękkie krawędzie (E9-03, część c)

Cel: ostre cienie blisko kamery (spacer), szersze daleko — bez regresu orbity i bez pętli klatek.

- **Tabela** (`PoziomJakosci.kaskady | miekkie`): 0 — 3 kaskady, 1 — 2, 2–4 — jedna mapa działki (4 bez
  cieni); krawędzie miękkie na 0–2 (`promienCieniPoziomu`: promień PCF ≥ `PROMIEN_MIEKKI` = 3 także na telefonie,
  na 3–4 z profilu jak dotąd). `kaskadyPoziomu(poziom, ograniczone)` zwraca liczbę faktycznie używaną (0 — bez
  cieni). **Ograniczone** (`cienieOgraniczone`): renderowanie programowe w trybie Auto (SwiftShader — e2e) dostaje
  jedną mapę, jak łańcuch efektów; ręczny wybór poziomu w przełączniku jakości (E9-03b) znosi to. Telefon z GPU
  kaskady dostaje (poziom startowy 1 = 2 kaskady); koszt pilnuje adaptacja (spadek na 2 = jedna mapa).
- **Kaskada daleka** = dotychczasowa statyczna mapa całej działki (`light.shadow`, odświeżana jak dotąd).
  **Kaskady bliskie** (`kaskady.ts` czysty, `grafika/kaskady.ts` węzeł TSL `WezelKaskad`): do dwóch mniejszych
  okien ortograficznych wokół ogniska widoku (pieszy w spacerze, cel w orbicie), każde z własną mapą tego samego
  boku — okno ma połowę boku 0,4R/0,15R (3 kaskady; z ograniczeniem 10–30 m i 4–9 m) albo 0,3R (2 kaskady; 6–14 m),
  R = promień mapy dalekiej, a okno szersze niż 0,8R jest pomijane. Przy działce 20 × 48 m (R ≈ 36 m): teksel
  mapy dalekiej 3,5 cm, pośredniej 1,4 cm, bliskiej 0,5 cm (poziom 0). Bias i `normalBias` skalują się z oknem.
- **Węzeł** (`WezelKaskad extends ShadowBaseNode`, ustawiany jako `light.shadow.shadowNode`): wynik = cień daleki
  zmieszany (`mix`) z bliskimi wg współrzędnych w oknie (pas 12% przy krawędzi okna → płynne przejście);
  okna wyłączone mają wagę 0 i `If` je pomija. Zmiana trybu kaskadowe ↔ jedna mapa zmienia `key` światła
  (shader materiałów zależy od id światła — przebudowa raz); 0 ↔ 1 (3 ↔ 2 kaskady) bez przebudowy.
- **Przeliczanie** (`Swiatla.tsx`, `useFrame` z priorytetem −0,5 — po `OrbitControls`, przed resztą; ujemny
  priorytet nie zabiera rysowania R3F): okno ma środek przyciągnięty do siatki tekseli (treść mapy nie „pływa”) i
  zamawia przebieg (`shadow.needsUpdate`) tylko gdy ognisko odsunie się o ¼ połowy boku okna, przy włączeniu okna,
  zmianie słońca / projektu / poziomu / rozmiaru mapy. Okna nie zależą od kierunku patrzenia, więc obrót kamery
  niczego nie przelicza. Pętli klatek nie ma: przeliczenie dzieje się w klatce, która i tak powstała (ruch).
  W orbicie okno działa dopiero przy zbliżeniu (odległość kamery od celu ≤ 2,5 połowy boku, wyłączenie > 3 —
  histereza); w spacerze zawsze. Pomiar na SwiftShader (poziom 0 ręcznie): marsz 4 s z Shiftem = 21 klatek, z czego tylko 3 po starcie miały przebieg cieni.
- **Dlaczego nie `CSMShadowNode`:** działa na WebGL2 i z rysowaniem na żądanie, ale dopasowuje kaskady do
  ostrosłupa widzenia. Zmierzone w orbicie na demo 20 × 48 m (kamera 75 m od celu, 3 kaskady, `maxFar` 400):
  okna 166–1018 m, teksel 8–50 cm wobec 3,5 cm dotychczasowej mapy całej działki — regres na zwartej działce;
  dodatkowo `light.shadow.camera.far` trzeba mieć rzędu `maxFar`, a każdą zmianę kamery / proporcji ekranu
  trzeba zgłaszać `updateFrustums()`. Przy ruchu kamery stały przebieg wszystkich kaskad w każdej klatce
  łamałby też ADR-025 (spacer: tylko przebieg główny).
- **Odczyt:** `opisCieni(scena)` (`cienie.ts`) czyta tryb ze światła; `stanCieni` liczy przebieg działającego okna
  jako cienie w klatce (`wydajnosc.cienieWKlatce`). Hak e2e: `window.__scena.cienie = { tryb: 'kaskadowe' |
'pojedyncza' | 'brak', kaskady, aktywne }`. Test: `tests/e2e/cienie.spec.ts`. Licznik `wywolaniaRysowania`
  jak dotąd liczy rysowania z przebiegów cieni (budżet 2(U+R)+4 w `wydajnosc.spec.ts`; klatka z przebiegiem
  okna bliskiego dokłada ok. 7–12 wywołań).
- **Nie sprawdzone:** backend WebGPU (w środowisku jest tylko WebGL2/SwiftShader); `If` wokół próbkowania
  cieni działa tak jak w `CSMShadowNode` z dodatków three, ale na GPU właściciel powinien obejrzeć spacer na
  poziomach 0–1 (granice okien, pływanie krawędzi) i sprawdzić ≥ 60 kl./s (komputer) / ≥ 30 kl./s (telefon).

## SSR i SSGI — odbicia w szybach i światło odbite (E9-03, część d)

ADR-038: oba efekty tylko na poziomie Ultra (`PoziomJakosci.ssr | ssgi`; `efektyPoziomu` zwraca je obok `ao`, a
`lancuch` = AO, bloom, SSR albo SSGI). Telefon i renderowanie programowe w trybie Auto ich nie dostają (jak całego łańcucha);
ręczny wybór Ultra znosi to ograniczenie, `?efekty=0` je wyłącza. Kod: `grafika/odbicia.ts` (osobny kawałek JS
`odbicia-*.js`, ok. 37 kB / 12,5 kB gzip, doczytywany z `lancuch.ts` dopiero na poziomie z SSR / SSGI — `lancuch-*.js`
i JS startowy bez zmian; poziom 1 go nie pobiera) oraz `lancuch.ts`, `Efekty.tsx`.

- **MRT w przebiegu sceny:** `pass` dostaje `mrt({ output, normal, material })` — nadal jedno rysowanie obiektów, ale trzy
  bufory: kolor (HDR), `normal` = normalna widoku (RGB, 8 bit) + szorstkość (A), `material` = kolor bazowy (RGB, `DiffuseColor`)
  - „odbijalność” (A). Bufory MRT bez filtrowania (`NearestFilter`: SSR/SSGI próbkują głębię między pikselami). Bez SSR/SSGI
    przebieg jest jak dotąd (bez MRT, filtrowanie domyślne).
- **SSGI:** `SSGINode` bez filtra czasowego (`useTemporalFiltering = false`) + przestrzenny `DenoiseNode` osobno dla GI i AO —
  jedna klatka jest zbieżna, nic się nie akumuluje. Obliczany w **połowie rozdzielczości** (biblioteka nie ma
  `resolutionScale`, więc `zmniejszSsgi` podmienia `setSize` instancji; głębia i normalne zostają pełne): 2 warstwy × 6 kroków,
  zasięg 3 m, grubość 0,8 m, siła GI 3 (domyślne 10 zalewałoby jasną scenę). Wynik: `kolor · AO + kolorBazowy · GI`. SSGI daje
  też okluzję, więc **zastępuje GTAO** (nie liczymy AO podwójnie); pole `ao` nadal włącza okluzję (`ao: 'brak'` — tylko GI).
  Bez SSGI na poziomie z MRT GTAO bierze normalne z bufora `normal` zamiast z głębi. Efekt: kolorowe „przecieki” przy ścianach
  (zielony na dole tynku od trawy, jasne podbicie trawy przy ścianie) i nieco mocniejsza okluzja niż GTAO (flat: −2…4% jasności).
- **SSR:** `SSRNode` w trybie nie-stochastycznym (jeden promień zwierciadlany, rozmycie mipami wg szorstkości; w połowie
  rozdzielczości, `reflectNonMetals = false`). Odbija się to, co jest na ekranie; promień, który nie trafi (niebo, poza kadrem),
  nie dodaje nic — niebo odbijają modele przez `envNode` (E9-02). „Odbijalność” (`material.a`) =
  `max(metalness, 0,6 · (1 − smoothstep(0,15; 0,4; roughness)))`: szyba (0,1) odbija w 60%, blacha i metal wg metaliczności,
  a trawa, tynk, kostka i beton (szorstkość ≥ 0,65) wcale — SSR odrzuca takie piksele na początku shadera (tanio) i dodatkowo
  maskujemy wynik w pełnej rozdzielczości (bez „wylewania” odbicia na krawędzie ram okien). Zasięg 12 m od płaszczyzny odbijającej,
  grubość trafienia 0,5 m, jakość marszu 0,35. Nie zmieniamy materiałów; **mokra kostka nie jest zrobiona** — kostka ma
  szorstkość 0,8, więc nie odbija (wymagałaby materiału z niższą szorstkością przy deszczu).
- **Bez klatek „na zbieżność”:** nic nie jest czasowe, więc rysowanie na żądanie zostaje: pomiar na SwiftShader (Ultra ręcznie)
  — jeden krok kółka myszy = 1 klatka, „Dopasuj widok” = 1 klatka, potem spokój (test `efekty.spec.ts`, limit ≤ 12).
- **Koszt (SwiftShader, scena 650 × 720, Ultra ręcznie, mediana czasu klatki w marszu):** łańcuch bez SSR/SSGI 750 ms;
  - SSR 883 ms; + SSGI w połowie rozdzielczości 1133 ms; oba 1267 ms (SSGI w pełnej rozdzielczości: 1350 / 1550 ms). Na GPU koszt
    jest o rząd mniejszy (liczy go CPU); gdy Ultra nie utrzyma 30 kl./s, adaptacja (ADR-025) zejdzie na poziom 1, który ich nie ma.
- **Gdy się nie uda:** WebGPU bez formatu `rg11b10ufloat-renderable` → `ssgiDostepne` pomija SSGI (zostaje SSR i GTAO). Błąd
  rysowania łańcucha z SSR / SSGI → `Efekty.tsx` buduje łańcuch od nowa bez tych dwóch efektów (`bezOdbic`, do końca sesji
  sceny), a nie traci AO, bloomu i antyaliasingu. WebGL2 (rezerwa) działa — sprawdzone na SwiftShader.
- **Znaczniki:** `performance.mark('scena3d:efekty-ssr' | 'scena3d:efekty-ssgi')` po zbudowaniu łańcucha (faktycznie użyte
  efekty). Test: `tests/e2e/efekty.spec.ts` (Ultra z przełącznika: kawałek `odbicia-*.js`, oba znaczniki, klatki po ruchu kamery,
  brak błędów konsoli).
- **Nie sprawdzone:** backend WebGPU i wydajność na prawdziwym GPU (≥ 60 kl./s komputer); wygląd odbić w szybach jest
  subtelny (odbijają jasną trawę przed ścianą przy widoku z góry) — właściciel powinien ocenić siłę (`PARAMETRY_SSR.sila`,
  `silaSzkla`) i GI (`PARAMETRY_SSGI.gi`) na własnym sprzęcie.

## Szybsze wejście w 3D (E9-12)

Pomiar: `tests/e2e/wejscie3d.spec.ts` (3 powtórzenia, każde w nowym kontekście; raport `wejscie-3d.json` w
załączniku testu; rzetelne liczby przy `--workers=1`). Czas od kliknięcia „3D” do pierwszej klatki na
SwiftShader (mediana z 3): **desktop 3665 → 2147 ms (−41%), telefon 3418 → 1993 ms (−42%)**; widoczny
`scena-3d` 320/400 → 190 ms. Znaczniki `performance.mark('scena3d:…')` (import, renderer, niebo, tekstury,
kompilacja, pierwsza-klatka) trafiają do raportu, a w Chrome do panelu Performance.

- **Gdzie szedł czas (przed):** ok. 300 ms czekania Reacta (`Suspense` odsłania wczytaną treść najwcześniej
  300 ms po fallbacku), 110 ms parsowania kawałka, ok. 300 ms montażu sceny, 220 ms tekstur (JS), a potem
  ok. 2,4 s w procesie GPU: **filtrowanie PMREM nieba ok. 1,6 s** (GGX; koszt ∝ bok²), reszta to pierwsze
  rysowanie i kompilacja potoków. Główny wątek stoi wtedy w `ReadPixels` kompozytora (artefakt trybu
  programowego), więc test „widzi” klatkę dopiero po zakończeniu pracy GPU. Wyłączenie nieba skracało
  pierwszą klatkę o ok. 2 s, cieni i szczegółu po ok. 0,3 s.
- **PMREM z mapy 64 px** (wcześniej 256): tło zostaje 256 px (osobna, tania mapa). Zmierzone (desktop):
  256 px → 3,9 s, 128 px → 2,7 s, 64 px → 2,35 s, 32 px → 2,3 s (bez PMREM 1,85 s). Niebo bez tarczy słońca
  i chmur jest gładkie, więc odbiciom wystarcza 64 px; zrzuty `scena3d-zrzuty` bez zmian wzorców.
- **`Widok3D` bez `Suspense`:** kawałek wczytuje stan komponentu (`useEffect` → `import()`), więc scena
  pojawia się zaraz po imporcie, bez 300 ms zwłoki. Błąd wczytania nadal trafia do `GranicaBledu` (komunikat
  `widok-3d-blad` i „Spróbuj ponownie” z `?proba=n`).
- **Wstępne doczytanie:** przyciski „3D” i „2D + 3D” w `App.tsx` wołają `przedladujScene3D()`
  (`pointerenter`, `pointerdown`, `focus`) i zaczynają ten sam `import()` (jedno pobranie, wspólne z montażem).
  NIE przy starcie: budżet JS 2D i test `scena3d.spec.ts:138` bez zmian. Nieudane pobranie przy najechaniu
  jest ciche; widoczny błąd (z ponowieniem) daje dopiero montaż.
- **`compileAsync` przed pierwszą klatką** (`grafika/Przygotowanie.tsx`): `Canvas` startuje z
  `frameloop="never"`; po `renderer.compileAsync(scene, camera)` komponent przełącza pętlę na `demand`
  (`setFrameloop`) i woła `invalidate()`. Napis „Przygotowuję scenę…” (`aria-live`, bez `role="status"`)
  znika po pierwszej klatce (bez stanu Reacta: ponowne renderowanie sceny w trakcie startu rodziło trzy
  dodatkowe klatki i psuło testy „pierwsza klatka po zmianie”). Zabezpieczenie: po 20 s scena rysuje się
  mimo niedokończonej kompilacji. Na SwiftShader zysk jest niewielki (potoki powstają przy pierwszym
  rysowaniu w procesie GPU, `compileAsync` kończy się po ok. 150 ms); na sprzęcie z równoległą kompilacją
  i na WebGPU chroni wątek strony przed zamrożeniem na czas łączenia shaderów.
- **Nie zrobione:** podział kawałka (`three.tsl` 1,07 MB i `Scena3D` 0,64 MB ładują się równolegle w ok.
  60 ms z lokalnego serwera — pobranie nie jest tu wąskim gardłem), generowanie tekstur po pierwszej klatce
  (ok. 220 ms JS nakłada się z pracą GPU nad PMREM, więc nie leży na ścieżce krytycznej; odroczenie wymagałoby
  rekompilacji lub podmiany danych tekstury po pierwszej klatce i zmieniłoby wygląd pierwszej klatki).

## Roślinność i teren (E9-04)

Bez modeli CC0 (domeny zablokowane) — wszystko proceduralnie, więc bez plików i licencji. Każdy efekt to pole
`PoziomJakosci.roslinnosc` (`jakosc.ts`): `bogate`, `lodProg`, `wiatr`, `trawaPromienM`, `trawaKomorkaM`, `makro`,
`obrzeze`; poziom 4 (Oszczędna) = wygląd sprzed E9-04 (jedna elipsoida / stożek, linia granicy, płaski kolor trawy),
poziom 3 (Niska, cel telefonu ≥ 30 kl./s) ma tylko obrzeże. Tabela: 0 — bryły bogate, LOD od 0,02, wiatr, trawa 15 m
(komórka 0,55 m), makro, obrzeże; 1 — LOD 0,035, trawa 10 m (0,7 m); 2 — LOD 0,06, bez trawy; 3 — tylko obrzeże; 4 — nic.

- **Bryły i LOD w jednym wywołaniu rysowania** (`grafika/roslinnosc.ts`, `materialRoslin.ts`, `Instancje.tsx`): siatka
  bazowa korony (`instancje.ts`: elipsoida 12 × 6, stożek 12-kątny, krzew) zostaje **daleką bryłą LOD** i jedynym źródłem
  obwiedni (3D = 2D, test „obwiednie 1 mm” bez zmian). Bogata siatka dokłada do niej płaty — kule 8 × 3 (liściaste: 5 wokół
  i 2 u góry, krzew: 4 + 1) albo cztery piętra stożków (iglaste) — wszystkie w obwiedni bazowej (test sprawdza rogi
  zakresu parametrów). Atrybuty wierzchołka: `plat` (0 = rdzeń) i `srodekPlata`; atrybuty instancji: `instSkalaLod`
  (skala osi + LOD) i `instLosowe` (ziarna a, b, faza wiatru, odcień — z `losoweZId(id)`: FNV-1a + mulberry32, bez
  `Math.random`). `positionNode` (TSL): LOD blisko = rdzeń zmniejszony + płaty o skali i przesunięciu zależnych od ziarna
  (każde drzewo ma inny kształt), daleko = płaty zwinięte do punktu (trójkąty zerowe), rdzeń 1:1. Rdzeń leży w siatce na
  końcu — płaty rysują się pierwsze. **Liczba wywołań rysowania się nie zmienia** (4 `InstancedMesh` jak dotąd; budżet
  `wydajnosc.spec.ts` bez zmian). Koszt: wierzchołki zwiniętych płatów są nadal cieniowane (na GPU pomijalne; na SwiftShader
  ok. +15% względem dawnych brył). LOD liczy `Instancje.tsx` w `useFrame` (rysowanie na żądanie: tylko w klatkach, które i
  tak powstają): pełna bryła, gdy średnica korony / odległość od kamery ≥ `lodProg` (histereza 0,85), zapis atrybutu tylko
  przy zmianie. Cień (`castShadowPositionNode`) ma ten sam kształt, ale bez wiatru — statyczna mapa nie zapamięta wychylenia.
  Odcień drzewa: mnożnik koloru (`mnoznik` w `zarejestrujPowierzchnie`) z `instLosowe.w`, niezależny od zaznaczenia
  (`instanceColor`).
- **Wiatr** (`grafika/Wiatr.tsx`): uniformy `WIATR.czas` i `WIATR.sila` (1 tylko w spacerze na poziomach z `wiatr`; poza
  spacerem 0 → orbita deterministyczna, zrzuty bez zmian). Przesunięcie koron rośnie z kwadratem wysokości w koronie (pień
  nieruchomy), amplituda 3,5% półwysokości korony; kępki trawy kołyszą się tak samo. **Wybór:** wiatr NIE zamawia klatek
  (`frameloop="demand"`) — porusza się tylko tyle, ile klatek powstaje przy ruchu pieszego; w bezruchu scena stoi (test:
  numer klatki się nie zmienia, orbita po zoomie się uspokaja). Opcja „stałe klatki przy wietrze” świadomie pominięta
  (kosztowałaby baterię telefonu i łamałaby „scena spokojna”). Sprawdzone zrzutami przy 10-krotnej amplitudzie.
- **Trawa** (`grafika/trawa.ts` czysty, `Trawa.tsx`, tylko w spacerze na poziomach 0–1): `RozmieszczenieTrawy` — komórki o
  boku `trawaKomorkaM` zakotwiczone w układzie działki, jedna kępka na komórkę w położeniu z numeru komórki (bez losowości
  czasu; ruch pieszego nie zmienia istniejących kępek), pamięć komórek. Wykluczenia: poza działką i 220 mm od granicy,
  rzuty obiektów (`rzutObiektu`, odsunięte o 150 mm — jak w 2D), pień drzewa, krzew, studnia, szambo, 150 mm od linii
  ogrodzeń i ścian działowych. Zestaw w promieniu + 2 m buduje się, gdy pieszy odejdzie o 1,5 m (w `useFrame`); jeden
  `InstancedMesh` (kępka = 6 źdźbeł po 1 trójkącie, 18 wierzchołków — na SwiftShader koszt rośnie z liczbą wierzchołków),
  materiał Lambert (dwustronny, normalna w górę, kolor wierzchołka × makro szum terenu), `receiveShadow`, bez cienia i
  raycastu. Zanikanie z odległością w shaderze (kępki kurczą się do ziemi — bez „wyskakiwania” przy wymianie zestawu).
  Daleko zostaje tekstura trawy terenu (E9-01). +1 wywołanie rysowania tylko w spacerze na poziomach 0–1.
  **Ograniczenie jak przy łańcuchu efektów i kaskadach:** renderowanie programowe (SwiftShader — e2e) w trybie Auto trawy
  nie rysuje (`promienTrawy` w `jakosc.ts`; tysiące kępek to tam ok. +25% czasu klatki spaceru, więc zmieniłyby budżety
  istniejących testów); ręczny wybór poziomu w przełączniku jakości je znosi, `?trawa=1` wymusza trawę (diagnostyka,
  testy), `?trawa=0` ją wyłącza. Telefon z GPU trawę w Auto dostaje (poziom startowy 1: 10 m).
- **Teren** (`grafika/obrzeze.ts`, `Teren.tsx`, `nawierzchnie.ts`): obrzeże działki to pas (60 mm na zewnątrz, 90 mm do
  wnętrza granicy; opaska 30 mm, krawężnik przy drodze 120 mm, stopnie na styku, ścianki dzielone na wysokościach sąsiadów
  — siatka szczelna) **zamiast** linii granicy: to samo jedno wywołanie rysowania; linia boku drogi leży na wierzchu
  krawężnika. Makro szum koloru trawy działki: `mnoznik` = `wariacjaTrawy` (4 × `sin`, ±10%, tylko poziomy 0–2). Nawierzchnie
  (podjazd, miejsce postojowe, taras) mają krawędź: boki płyty w kolorze `krawedz`, wierzch w kolorze nawierzchni (ta sama
  bryła i liczba trójkątów).
- **Pomiary na SwiftShader** (orbita 640 × 720, `roslinnosc.spec.ts`): 50 drzew (liściaste i iglaste, wszystkie w pełnej bryle,
  poziom 0) = czas klatki +33…+50% względem sceny bez drzew (6 pomiarów, desktop i telefon), +21% z dawnymi bryłami;
  wywołania rysowania 15 → 18 (pień + 2 rodzaje koron). Próg testu +75% (ok. 1,5 × najgorszy pomiar). Spacer poziom 0:
  mediana czasu klatki ok. +25% względem sprzed E9-04 (głównie trawa). Kryterium planu (≥ 30 kl./s przy 50 drzewach)
  na urządzeniu mierzy właściciel (ADR-025).
- **Nie sprawdzone:** backend WebGPU (tylko WebGL2/SwiftShader); wygląd i wydajność na prawdziwym GPU i telefonie
  (właściciel: spacer na poziomach 0–1 — gęstość i wysokość trawy, siła wiatru `AMPLITUDA_WIATRU`, skoki LOD, próg
  `lodProg`).

## Szczegóły architektury (E9-10)

Wszystko wynika z istniejących danych (otwory, dach, wysokości, id budynku) — bez zmiany schematu projektu.
Elementy powstają **w siatce budynku** (nowa część `szczegoly`, `BudowniczySiatki`), więc nie ma nowych
węzłów ani wywołań rysowania (budżet `2 × (obiekty + 4)` bez zmian; sprawdza go też `szczegoly-3d.spec.ts` nocą).

- **Tabela** (`PoziomJakosci.architektura`, `jakosc.ts`): `okna`, `rynny`, `komin`, `cokol`, `swiatloNocne` — każde pole
  wyłącza osobny element. Poziomy 0–3 = `ARCHITEKTURA_PELNA` (jedna referencja, więc zmiana poziomu 0 ↔ 3 nie przelicza
  siatek), poziom 4 = `ARCHITEKTURA_BRAK` = dawny wygląd (gołe ściany, dach, jasna szyba). `siatkaObiektu(o, srodek,
architektura)`; domyślnie bez szczegółów (testy modeli bez zmian). `Modele.tsx` przelicza siatkę tylko przy zmianie tej
  referencji. Flagi `src/wspolne/flagi.ts` w repozytorium nie ma — wyłączenie = pole w tabeli.
- **Okna i drzwi** (`szczegolyOkna.ts`): rama okna to cztery pręty (60 × 70 mm) w płaszczyźnie szyby — w połowie grubości
  ściany, więc szyba jest cofnięta o 200 mm w ościeże (tak było od E3-02); rysowane przód, tył i krawędź od strony szyby
  (reszta leży w ościeżu), 24 trójkąty na okno. Parapet zewnętrzny: klin z blachy, wysunięty o 40 mm przed lico, spadek 8 mm,
  zwis 30 mm po bokach (przycięty do ściany), 10 trójkątów; tylko okno z dolną krawędzią ≥ 300 mm (balkonowe go nie ma).
  Drzwi: ościeżnica (dwa słupki, nadproże) z progiem 25 mm — **bez skrzydła**: drzwi są przechodnie w spacerze (ADR-024),
  skrzydło wchodziłoby w kamerę. Szprosów nie ma. Szkło: kolor `szybaCiemna` (rodzaj `szklo`, szorstkość 0,1 — SSR z E9-03d
  odbija je jak dotąd), tak samo szyby okien dachowych; przezroczystość **nie** (jeden materiał, nieprzezroczysty).
- **Dach** (`szczegolyDach.ts`, tylko spadzisty; płaski nie ma rynien): rynna półokrągła ø 110 mm (łuk 4 × 45°, powierzchnia
  zewnętrzna i wewnętrzna + denka, 24 trójkąty) na całym okapie połaci, odsunięta o 12 mm od czoła i zawieszona 15 mm pod
  krawędzią pokrycia; rynny niżej niż 600 mm nad ziemią pomijane. Rura spustowa (sześciokąt ø 90 mm) przy końcu ściany
  (przy początku, gdy tam jest otwór; bez miejsca — brak rury): pion spod rynny poniżej podbitki, kolanko 45° do ściany
  i pion do ziemi (kolanko niżej niż 300 mm nad ziemią → brak rury). Pas podokapowy: blacha na czole i 100 mm na pokryciu
  (przy dachu czterospadowym przycięta na narożach). Gąsiory: trójkątny pas (± 110 mm, 70 mm nad pokryciem) na każdej
  krawędzi wspólnej dwóch połaci — kalenica i naroża (dolny koniec skośnego naroża odsunięty od okapu). Komin — tylko `house`
  z dachem spadzistym (dwu-, cztero-, jednospadowy): trzon z cegły 500 × 500 mm wpuszczony 60 mm w pokrycie, 700 mm nad
  najwyższym punktem pokrycia, czapka z betonu 600 × 600 × 70 mm z ciemnym otworem. Położenie deterministyczne z id
  (`skrot` — FNV-1a; 25–75% długości kalenicy, dalej próby co 10%), przekrój musi mieścić się w obrysie okapu i nie dotykać
  okien dachowych (+ 200 mm); inaczej brak komina. Jednospadowy: 800 mm poniżej górnej krawędzi.
- **Faktura dachówki**: bez zmian względem E9-01 (rodzaj `dachowka`: rzędy w teksturze i normalna 1,2, mapowanie
  trójpłaszczyznowe po współrzędnych świata). Rzędy nie biegną wzdłuż okapu, tylko wzdłuż osi świata — świadomie: UV
  połaci wymagałyby atrybutu poza `powierzchnia`, a rzędy w geometrii (piłokształt co 35 cm) komplikują wycięcia okien dachowych.
- **Cokół** (`szczegolyCokol.ts`): pas 300 mm wysunięty o 20 mm przed lico (obrys odsunięty z ostrymi narożami, półka na
  górze), rodzaj `beton`; przerwany w otworach sięgających poniżej 300 mm (drzwi) z czołami w przerwie. Wszystkie budynki.
- **Noc** (`swiatloNocne`; słońce < 0° z E9-02): rodzaje powierzchni `szklo-swiatlo` (okno świecące) i `lampa` mają pole
  `emisja` w `RODZAJE`; `MATERIAL_MODELI` i `MATERIAL_ZAZNACZONY` (`swiecenie: true`) dostają `emissiveNode` = własna emisja
  materiału (fiolet zaznaczenia) + `BARWA_SWIATLA_NOCNEGO` × `emisja[powierzchnia]` × uniform `SWIATLO_NOCNE` (0 dzień /
  1 noc, ustawia `grafika/SwiatloNocne.tsx` i zamawia klatkę). Bez świateł punktowych i bez nowych materiałów. Dwa pierwsze
  okna budynku świecą zawsze, dalej co trzecie jest ciemne (`oknoSwieci`, z id). Lampa (korpus `lampa` + daszek z ramy) przy
  pierwszych drzwiach **domu**, po prawej stronie otworu (gdy brak miejsca — po lewej). Moc: okno 2,7, lampa 4,2 (ciepła
  barwa ≈ luminancja 1,6 / 2,6) — powyżej progu bloomu 1,5 z E9-03, więc na Ultra świecą poświatą (test pilnuje progu).
- **Obwiednia**: szczegóły wystają poza rzut (rynny, parapety, cokół) i ponad pokrycie (komin, gąsior), więc **nie należą do
  obwiedni obiektu** (ADR-023: obwiednia 3D = rzut 2D). Pełna `geometry.boundingBox` i `boundingSphere` (obcinanie, trafienia)
  obejmują je, a `geometriaZSiatki` zapisuje `userData.obwiednia` (= `obwiedniaBryly(siatka)`, bez części `szczegoly`) i
  `userData.szczegoly` (liczby). Hak testowy liczy prostopadłościan budynku z `userData.obwiednia`; test „obwiednie 1 mm”
  (`scena3d-modele.spec.ts`) bez zmian.
- **Hak e2e**: `__scena.szczegoly = { budynki: { id → { okna, drzwi, parapety, rynny, rury, obrobki, gasiory, kominy, cokol,
lampy, oknaSwiecace } }, emisjaSzyb, emisjaLampy }` — liczby z geometrii węzłów (poziom 4: `budynki` puste), emisja = uniform
  nocy × `emisja` rodzaju (0 w dzień i na poziomie bez światła nocnego). Test: `tests/e2e/szczegoly-3d.spec.ts`.
- **Koszt**: przyrost trójkątów na budynek ok. 130–350 (dom z oknami, rynnami i kominem ≈ 400 zamiast 130); ≤ 700 na budynek
  (test). Wzorzec `modele-3d`: 4 budynki 285 → 1095 trójkątów, 0 dodatkowych wywołań rysowania.
- **Nie zrobione**: LOD (drobne elementy są scalone w siatkę budynku — zniknięcie daleko wymagałoby osobnego węzła, czyli
  dodatkowych wywołań rysowania, albo atrybutu wierzchołka i zwijania w shaderze); skrzydła drzwi, szprosy, przezroczystość
  szyb; rzędy dachówek wzdłuż okapu; zaokrąglone narożniki rynien (narożniki dachu czterospadowego mają szczelinę po przekątnej);
  światło wpadające z okien na teren. Backend WebGPU i wygląd na prawdziwym GPU nie były sprawdzane (tylko WebGL2 / SwiftShader).

## Tryb prezentacji (E9-05)

Przyciski „Zdjęcie” i „Przelot” w górnym rzędzie sceny (po „Jakość”, przed „Dopasuj widok”); w spacerze ich nie ma.
Czysta logika: `prezentacja.ts` (rozdzielczości, kadr, nazwa pliku, efekty zdjęcia, tor przelotu; próg pokrycia na plik);
UI: `PrzyciskiPrezentacji` i `ZdjecieSceny` / `PrzelotKamery` (`Prezentacja.tsx`), menu `MenuZdjecia.tsx`; render:
`grafika/zdjecie.ts` i `grafika/glebia.ts` — **osobne kawałki JS** ładowane dopiero przy pierwszym zdjęciu
(`index` 306 kB bez zmian, `lancuch-*.js` ok. 71 kB bez zmian; `glebia-*.js` ok. 9 kB, `zdjecie-*.js` kilka kB).

- **Rząd przycisków:** z „Zdjęcie” i „Przelot” (5 przycisków) zawija się na telefonie do dwóch linii (od E9-03b mieścił
  się w jednej). Panel diagnostyczny (`?diagnostyka=1`) leży pod rzędem, więc dostaje jego wysokość z `ResizeObserver`
  (`Diagnostyka` — prop `gora`, px; domyślnie 56) zamiast stałego `top-14`; bez tego zasłaniałby drugą linię.
  Zrzuty `scena3d-zrzuty` (demo i `modele-3d`, desktop i telefon) odświeżone po obejrzeniu: różnica to wyłącznie nowe
  przyciski i położenie zamaskowanego panelu diagnostycznego.
- **Wyłączniki bez wdrożenia:** `PREZENTACJA_WLACZONA` (całość: znikają przyciski, moduły nigdy się nie pobierają),
  `GLEBIA_WLACZONA` (tylko „Rozmycie tła”), poziom jakości (rozmycie tylko na Ultra i Wysokiej,
  `GLEBIA_NAJNIZSZY_POZIOM`), a efekty zdjęcia to pola `ao`, `bloom`, `aa`, `ssr`, `ssgi` **poziomu 0** w `POZIOMY_JAKOSCI`.
  Bez `src/wspolne/flagi.ts`.
- **Zdjęcie** (menu „Ekran”, „Full HD (1920×1080)”, „4K (3840×2160)”, pole „Rozmycie tła” — domyślnie wyłączone;
  `role="menu"`, `menuitem`, `menuitemcheckbox`, `aria-activedescendant`, Esc / strzałki / Home / End / Enter):
  renderer (ten sam, więc shadery i mapy cieni są wspólne) na czas **jednego synchronicznego fragmentu** dostaje rozmiar
  zdjęcia (`setPixelRatio(1)` + `setSize(W, H, false)`), rysuje kopię kamery sceny (`aspect` = W/H, pole widzenia z
  `kadrZdjecia`: kadr z ekranu mieści się w całości, nic nie jest rozciągnięte), kopiuje płótno do płótna 2D (`drawImage`,
  biel pod spodem) i wraca do poprzedniego rozmiaru; potem `toBlob('image/png')` i pobranie przez `<a download>`
  `planer-dzialka-RRRR-MM-DD-GGMM.png` (czas lokalny). Bez nakładek UI (to DOM), a podświetlenie zaznaczenia jest na czas
  zdjęcia i przelotu wyłączone (`Scena3D` podaje pustą listę zaznaczonych, `naWybor` nie jest podpięte).
  Nakładka „Przygotowuję zdjęcie…” (`aria-live="polite"`, bez `role="status"`, `data-testid="zdjecie-przygotowanie"`)
  zasłania scenę i blokuje gesty; schodzi po klatce w pierwotnym rozmiarze (`invalidate()` zaraz po przywróceniu rozmiaru).
- **Efekty zdjęcia** (`efektyZdjecia`): urządzenie nieograniczone (jak w `Efekty.tsx`: bez dotyku i renderowania programowego
  albo z ręcznie wybranym poziomem / `?efekty=1`) → łańcuch **Ultra** (AO, bloom, SMAA, SSR, SSGI) zbudowany osobno na to
  zdjęcie (`zbudujLancuch` + `dispose` po zdjęciu, więc cele renderowania o rozmiarze zdjęcia nie zostają); telefon i
  SwiftShader w Auto → poziom bieżący (zwykle rysowanie wprost, MSAA). Gdy łańcuch się nie uda (np. brak pamięci): ponowna
  próba bez SSR / SSGI, potem wprost (ostrzeżenie w konsoli, nie błąd). Limity: 4K wyłączone na telefonie i tablecie
  (`(pointer: coarse)`, opis „za mało pamięci na tym urządzeniu”), żadna rozdzielczość nie przekracza `MAX_TEXTURE_SIZE`
  (WebGL2) / `maxTextureDimension2D` (WebGPU) — `limitTekstury`. Pozycje niedostępne są `aria-disabled` z opisem powodu.
- **Głębia ostrości** (`grafika/glebia.ts`, `three/addons/tsl/display/DepthOfFieldNode.js`): tylko w zdjęciu, po bloomie
  i przed SMAA; ostrość na celu orbity (odległość kamera → cel), pełne rozmycie w połowie tej odległości, plamka 10 px przy
  1080 (rośnie z wysokością obrazu, 4K wygląda jak Full HD). Poziom bieżący Ultra / Wysoka (albo urządzenie nieograniczone)
  bez łańcucha dostaje łańcuch z samą głębią i SMAA (`aa: 'smaa'`). **Pułapka:** węzły „co klatkę” (`NodeUpdateType.FRAME`)
  odświeżają się raz na `nodeFrame.frameId`, a ten rośnie tylko w pętli animacji renderera (rAF) — dwa `render()` w jednym
  zadaniu to dla nich jedna klatka, więc DoF (rozmiar buforów z wejścia poprzedniej klatki) dawał jednolity kolor. Zdjęcie z
  głębią rysuje dwa przebiegi, między nimi `renderer._nodes.nodeFrame.update()` (pole prywatne three, wersja zablokowana w
  `package.json`; brak → zdjęcie z głębią się nie uda i spada do prostszego). Wejście głębi (`convertToTexture(kolor)`)
  budujemy w `lancuch.ts` sami i zwalniamy, bo `DepthOfFieldNode.dispose()` nie zwalnia bufora swojego wejścia (każde
  zdjęcie zostawiało 1 cel renderowania i 2 tekstury; `__scena.prezentacja.pamiec` po kilku zdjęciach jest stała).
- **Przelot** (`PrzelotKamery`): orbita jednego okrążenia w 20 s (`OKRES_PRZELOTU_S`) wokół środka obwiedni działki, odległość
  jak w kamerze początkowej, nachylenie 30°; start od azymutu bieżącej kamery z płynnym wejściem (1,5 s, smoothstep) —
  bez skoku. `OrbitControls` zostaje zgodny z kamerą (`target`, `update()` w `useFrame`). Na czas przelotu `setFrameloop('always')`,
  po nim (koniec okrążenia, odmontowanie) z powrotem `'demand'` — brak pętli klatek po zatrzymaniu (test). Kończą go: Esc
  (nasłuch `keydown` w fazie przechwytywania na `window`, nie dociera do skrótów edytora), kliknięcie płótna (to samo zdarzenie
  idzie do `OrbitControls`, więc gest zaczyna zwykłe obracanie; klik nie jest wyborem obiektu), „Zatrzymaj”, „Dopasuj widok”,
  „Spacer”, zdjęcie, ukrycie widoku i nowy plik. `PrzygotowanieSceny` zachowuje pętlę ciągłą, gdyby przelot ruszył przed końcem
  kompilacji.
- **`prefers-reduced-motion: reduce`:** zamiast ruchu cztery ujęcia statyczne z narożników (azymuty 45°, 135°, 225°, 315°),
  przycisk „Dalej” (ostatnie kończy) i „Zatrzymaj”; kamera przeskakuje, pętla klatek nie powstaje; opis „Ujęcie k z 4” w
  strefie komunikatów.
- **Hak e2e** `__scena.prezentacja`: `{ stan: 'brak' | 'przelot' | 'zdjecie', tryb: 'ruch' | 'ujecia' | null, ujecie,
zdjecie: { szerokosc, wysokosc, bajty, lancuch, glebia } | null, pamiec: { tekstury, celeRenderowania } }` (`info.memory`).
  Test: `tests/e2e/prezentacja.spec.ts` (nagłówek PNG IHDR pobranego pliku, 4K na komputerze — 3840×2160 w ~12 s na SwiftShader
  w trybie bez łańcucha, na telefonie pozycja wyłączona; przelot, Esc, klik, reduced-motion, rozmycie tła porównane ostrością).
- **Nie sprawdzone:** backend WebGPU (tylko WebGL2 / SwiftShader); wygląd i czas zdjęcia Ultra 4K na prawdziwym GPU i zużycie
  pamięci (SSGI + SSR + MRT w pełnym rozmiarze) — właściciel powinien zrobić zdjęcie 4K na własnym sprzęcie; `drawImage`
  płótna WebGPU w tym samym zadaniu co rysowanie. Linie (`Linia.tsx`) mają szerokość w pikselach, więc na 4K są względnie cieńsze.
- **Poza zakresem (propozycja):** porównanie wariantów — patrz raport (wymaga wariantów projektu).

## Zdjęcie fotorealistyczne (E9-07)

Menu „Zdjęcie” → „Fotorealistyczne (wolne)” otwiera `PanelFotorealizmu` (Ekran / Full HD, „Rozpocznij”, pasek próbek z
podglądem, „Zatrzymaj i zapisz”, „Anuluj”, Esc; po osiągnięciu celu 256 próbek zapis sam). Czysta logika: `fotorealizm.ts`
(próg pokrycia na plik); render: `grafika/pathtracing.ts` + `three-gpu-pathtracer` 0.0.27 (jedyna wersja zgodna z three 0.186:
0.0.28 wymaga ≥ 0.187) i `three-mesh-bvh` 0.9.17 (peer; `@react-three/drei` dostaje własną 0.8.3 w `node_modules`) — kawałki
`pathtracing-*.js` 166 kB (48 kB gz), `MeshBVH-*.js` 46 kB, worker BVH 166 kB; `index` 306,05 kB bez zmian, `Scena3D` + wspólny
kawałek `three` 693 kB wobec 685 kB przed zadaniem (+ UI menu i panelu). Wyłącznik: `FOTOREALIZM_WLACZONA`.

- **Renderer:** osobny, tymczasowy `WebGLRenderer` z niewidocznym płótnem (główny to `WebGPURenderer`); po zdjęciu zwalniane są
  tekstury i struktury BVH w uniformach, cele, kontekst (`forceContextLoss`) i worker. Hak `__scena.fotorealizm`:
  `{ faza, probki, cel, szerokosc, wysokosc, pamiec (w trakcie), po: { pamiec, zwolniony } }`.
- **Kopia sceny:** trójkąty (z macierzami świata i instancji) dzielone wg atrybutu `powierzchnia`, jeden `MeshPhysicalMaterial` na
  rodzaj (szorstkość, metaliczność; szyba przezroczysta 0,3, bez załamania), kolor z wierzchołków. **Bez tekstur i normalnych**
  (wzory E9-01 to węzły TSL), bez emisji nocnej, linii i podkładów. Słońce i niebo z `DirectionalLight` / `HemisphereLight` sceny
  (gradient `GradientEquirectTexture`), ton jak w scenie (AgX).
- **Pętla:** `requestAnimationFrame`, kafelki obrazu (`kafelki`), liczba kafelków na klatkę dopasowuje się do odstępu klatek.
  BVH w workerze (`three-mesh-bvh/worker`), kopia sceny na głównym wątku.
- **Telefon / tablet** (`(pointer: coarse)`): pozycja `aria-disabled` z opisem „tylko na komputerze”. Test: `?fotorealizm=SZERxWYSxPROBKI`
  (np. `320x180x4`) obniża obraz i cel próbek (SwiftShader); `tests/e2e/fotorealizm.spec.ts`.
- **Nie sprawdzone:** czas Full HD 256 próbek i wygląd na prawdziwym GPU; ostrzeżenie o wycofaniu `WebGLPathTracer` jest wyciszane.

## Eksport 3D do `.glb` (E9-06)

- Menu „Zdjęcie” → „Eksport 3D (.glb) — Unreal, Twinmotion, Blender” → `planer-dzialka-RRRR-MM-DD.glb`; komunikat
  „Przygotowuję plik…” w strefie `aria-live` sceny (bez `role="status"`), po zapisie podpowiedź „W Unreal: Import → plik .glb, skala 1.”.
  Działa też na telefonie (model z danych projektu, bez rysowania i tekstur).
- Wyłącznik bez wdrożenia: `EKSPORT_GLTF_WLACZONY` (`eksportGltf.ts`, czysty: flaga, nazwa pliku, `extras`).
- `grafika/eksportGltf.ts` (leniwy, razem z `GLTFExporter` z `three/addons`) buduje scenę **z projektu** (`siatkaObiektu` ze
  szczegółami + `modelSceny`), nie z żywej sceny (materiały TSL, niebo, pomocniki, instancje): zieleń rozwinięta do siatek,
  materiały `MeshStandardMaterial` nazwane rodzajem powierzchni, kolory wierzchołków → `COLOR_0`, słońce → `KHR_lights_punctual`.
  Węzły: `teren` (`teren/dzialka`, `teren/obrzeze`), obiekty = id (`dom-1`), części jako dzieci (`dom-1/sciany`); `extras`: typ i wymiary w mm.
  Metry, Y w górę. Otoczenie (±100 km) pominięte.
- Test: `eksport-gltf.test.ts` (Node, polyfill `FileReader`, walidator `gltf-validator`), e2e `eksport-gltf.spec.ts`.

## Teren z NMT, posadowienie i spacer po terenie (E11-03b)

- **Źródło:** prop `nmt` sceny (`SiatkaWysokosci` z `src/gis`, poza projektem). Brak (offline, brak danych, działka bez
  `origin2180`, siatka bez węzłów z danymi) — scena płaska jak dotąd, bez błędów. W buildzie e2e dane może wstrzyknąć
  test (`window.__nmtTestowy`, blok jak w odpowiedzi `api/gis`). Wyłącznik: `PoziomJakosci.terenNmt` (0).
- **`terenNmt.ts` (czysty):** wysokości w mm względem `bazaMm` (teren w środku sceny = `y = 0`); braki danych wypełniane
  średnią sąsiadów; poza siatką — wysokość krawędzi. Podłoża: budynki, zadaszenia i nawierzchnie dostają poziom =
  posadowienie (`gis/spadki`, najwyższy teren pod obrysem), przejście 1 m liniowo do NMT; budynek wygrywa z nawierzchnią.
  Dane NMT i projekt bez zmian.
- **Siatka:** węzły NMT co `krok` (decymacja wg budżetu trójkątów poziomu), komórki przy podłożach dzielone co ≤ 250 mm
  (najwyżej pół budżetu), sąsiednie komórki bez T-złączy (wachlarz od środka), otoczenie do 100 m od działki na wysokości
  krawędzi siatki. Dwa węzły sceny jak dotąd (`dzialka`, `otoczenie`) — bez dodatkowych wywołań rysowania; granica
  i bok przy drodze to linie prowadzone po terenie (obrzeże-pas tylko w scenie płaskiej).
- **Obiekty:** budynki, nawierzchnie, meble — przesunięcie węzła o poziom obiektu; drzewa i krzewy — instancje na terenie
  w swoim punkcie; ogrodzenie i ściana działowa — wysokość w każdym wierzchołku (`OpcjeModelu.wysokoscTerenu`).
  Kępki trawy w spacerze (`grafika/Trawa`) są wyłączone na terenie z NMT do czasu dopasowania ich do wysokości.
- **Spacer i kamera:** oko = teren + `WYSOKOSC_OCZU` (`kameraPieszego(stan, srodek, teren)`), kolizje w rzucie 2D bez zmian;
  kamera orbity nie schodzi pod teren (zapas 0,3 m).
- **Hak:** `__scena.terenNmt` (nie `teren` — to wierzchołki działki): `aktywny`, `bazaMm`, `trojkaty`, `podloza`, `wysokosc(x, y)`.

### Zdjęcie jako tekstura terenu i teren w glTF (E11-03c)

- Prop `Scena3D.ortofoto` (`OrtofotoSceny`: układ mozaiki z `planMozaiki`, adres obrazu, tekst atrybucji) — poza projektem.
  Wyłącznik: `PoziomJakosci.teksturaOrto` (dłuższy bok tekstury w px; 4096/2048/2048/1024/0; 0 = trawa jak dotąd, nic
  nie jest wczytywane). Telefon ≤ 2048 px ≈ 22 MB < `LIMIT_PAMIECI_ORTO_B`. Bez dodatkowych wywołań rysowania.
- `grafika/ortofoto.ts` (czyste): UV z mm lokalnych (u: zachód→wschód, v: południe→północ, zgodnie z `pikselMozaiki`),
  rozmiar/pamięć tekstury, przejście 5 m na krawędzi. `teksturaOrto.ts` (tekstura sRGB + mipmapy, licznik żywych),
  `useTeksturaOrto.ts` (leniwe wczytanie, zwolnienie), `materialOrto.ts` (nakładka TSL, waga gładko do 0 na krawędzi —
  poza mozaiką trawa), `AtrybucjaGeoportalu.tsx` (nakładka z tekstem z danych).
- Zdjęcie działa na terenie płaskim i z NMT. Hak: `__scena.terenNmt.tekstura` (`zywych`, `szerokoscPx`, `wysokoscPx`);
  e2e: `window.__ortofotoTestowe` (jak `__nmtTestowy`).
- glTF: `eksportujGlb(projekt, { nmt, ortofoto })` — teren `teren/dzialka` + `teren/otoczenie` z siatki NMT (≤ 16 000
  trójkątów), budynki podniesione o posadowienie, ogrodzenia po terenie; zdjęcie (≤ 2048 px) jako materiał `ortofoto`;
  `asset.copyright` = atrybucja z danych. Trawa 3D (kępki) nadal tylko na terenie płaskim.

## Kadr „Obejrzyj w 3D” od strony drogi (E23-02b, E23-21)

`ustawKadrOdDrogi(projekt, fov, proporcja)` w `kamera.ts`: kamera na wysokości oczu (1,6 m) na prostej przez środek
obwiedni domów, prostopadłej do boku drogi, po stronie drogi; odległość — najmniejsza (krok 0,25 m), przy której cała
bryła (obrys, okap, wierzchołki połaci) mieści się w 90 % połowy pola widzenia w poziomie i pionie
(`czyMiesciSieWKadrze`); najwyżej granica od drogi + 30 m. Cel na ziemi (limit `OrbitControls` 85° od pionu), więc
dom leży w górnej części kadru z niebem nad nim. Bez budynku — 2 m za bokiem drogi. `Kamera` woła funkcję z prawdziwym
FOV i proporcją płótna (`KadrNaZadanie`).

### Przelot do kadru (E23-16)

`przelotKadru.ts` (czysty): `czyPrzelotKadru(poziom, ruchOgraniczony)` — przelot tylko przy jakości od „Średnia” wzwyż
(poziom ≤ 2) i bez `prefers-reduced-motion`; `pozycjaPrzelotu` — łuk 2,5 s z boku (azymut +70°) i z góry (30° nad celem)
do kadru od drogi, stały promień poziomy od celu, smoothstep, koniec dokładnie w pozie z `ustawKadrOdDrogi`.
`Kamera` liczy pozycję z zegara (`performance.now()`, nie z liczby klatek) w `useFrame` (priorytet −3, przed
`OrbitControls`) i prosi o kolejną klatkę (`invalidate`) tylko w trakcie przelotu; dotyk, mysz i „Dopasuj widok”
przerywają przelot w miejscu. Hak testowy: `__scena.przelotKadru` = `{ rozpoczete, zakonczone }`.
