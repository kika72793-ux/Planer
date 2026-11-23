# Planer Działki v2 — „od działki do mebli”

Wizja właściciela (2026-11-01): najprostszy dla laika program do planowania budowy na własnej
działce — od konta i działki z geoportalu, przez asystenta, kreator domu z wnętrzem i meblami,
harmonogram budowy od fundamentów do odbioru, po kosztorys, ceny materiałów, wydatki
i poradniki z plusami i minusami każdego kroku. Grafika 3D „na maksa”, ale płynna
w przeglądarce, potem na telefonie i tablecie.

Ten plan **rozszerza** `docs/PLAN.md` (etapy 0–8 — fundamenty, które już są) o etapy 9–19.
Zasady z `CLAUDE.md` obowiązują bez zmian (mm, operacje, warstwy, migracje, testy).

## Co już jest (punkt startu)

Rzut 2D z wymiarami w mm, obiekty (dom z obrysem „L”, ściany, otwory, dachy, garaż, wiata,
ogrodzenie, zieleń, szambo, studnia…), ściany działowe, podkład obrazu rzutu, scena 3D
z modelami i spacerem z kolizjami, import z ULDK (do sprawdzenia na żywo), silnik reguł
napędzany danymi (bez prawdziwych przepisów), MPZP/WZ i wskaźniki, kreator procedury, eksport
PDF z raportem, PWA offline, strona produktu. ~500 testów e2e, ~1700 jednostkowych.

## Mapa etapów v2

| Etap | Nazwa                       | Wynik dla użytkownika                                           | Zależy od                      |
| ---- | --------------------------- | --------------------------------------------------------------- | ------------------------------ |
| 9    | Grafika 3D „premium”        | dom i działka wyglądają jak wizualizacja, płynnie               | —                              |
| 10   | Konta i pulpit projektów    | logowanie, lista projektów, synchronizacja między urządzeniami  | hosting + backend              |
| 11   | Działka z geoportalu        | ortofotomapa, granice, ukształtowanie terenu (NMT), warstwice   | 10 (opcjonalnie), dostęp sieci |
| 12   | Asystent prowadzący         | rozmowa krok po kroku: działka → dom → budowa                   | 11, 13, 14 (AI — E12-02: 10)   |
| 13   | Kondygnacje i pomieszczenia | piętra, pokoje, schody, stropy, podłogi, sufity                 | —                              |
| 14   | Kreator domu i gotowce      | wybór gotowego projektu i dopasowanie, generowanie bryły        | 13                             |
| 15   | Wnętrza i meble             | katalog mebli 3D, ustawianie, kolizje, style                    | 13                             |
| 16   | Plan budowy A–Z             | harmonogram etapów od formalności po meble, checklisty          | 13                             |
| 17   | Kosztorys i budżet          | przedmiar z modelu, ceny, budżet vs wydatki, oszczędności       | 16                             |
| 18   | Ceny i porównywarka         | ceny materiałów z wielu źródeł, historia cen                    | 17 (E18-03: 10, umowy)         |
| 19   | Wiedza i społeczność        | poradniki per etap, plusy/minusy, sprawdzone źródła             | 16                             |
| 20   | Telefon i tablet            | PWA, dotyk, aparat, udostępnianie; potem Capacitor, tryb budowy | 18 (E20-02: 10, konta sklepów) |
| 21   | Listy kontrolne i funkcje   | listy do odhaczenia na każdym etapie, funkcje do włączania      | 16, 17, 19, 20                 |
| 22   | Budowa dla profesjonalisty  | przerwy technologiczne, transze, protokoły, U przegród, raporty | 21                             |
| 23   | Dopracowanie i 1. wrażenie  | jasny start, puste stany, dostępność, trwałość danych, CSP, PDF | 20 (wykonywany przed 21)       |

Kolejność realizacji (najwięcej wartości najszybciej, najmniej zależności z zewnątrz):
**9 → 13 → 15 → 16 → 17 → 14 → 19 → 11 → 10 → 12 → 18 → 20.**
Etapy 10, 11, 12, 18 wymagają rzeczy spoza kodu (hosting, klucze, dostęp do usług) — patrz
„Decyzje właściciela”. Aktualizacja 2026-11-13: etap 10 czeka na decyzje właściciela, więc po 11
realizujemy 12 (bez E12-02, które zależy od etapu 10). Aktualizacja 2026-11-17 (decyzja właściciela):
**etap 10 (konta i logowanie) przesunięty na sam koniec** — po wszystkich pozostałych pracach; razem z nim
zadania od niego zależne (E10-06, E10-07, E12-02, E18-03, E19-03, E20-02).
Aktualizacja 2026-11-18 (decyzja właściciela): **etap 21 (listy kontrolne budowy i funkcje do włączania,
ADR-049) po bramce etapu 20, przed etapem 10**; funkcje „dla profesjonalisty” wymagające nowej logiki —
**etap 22** (szkic, rozpisanie po bramce 21) — kolejność: **… → 18 → 20 → 21 → 22 → 10.**
Aktualizacja 2026-11-18 (przegląd jakości i UX, ADR-050): **etap 23 (dopracowanie i pierwsze wrażenie)
wykonujemy przed etapem 21** — w całości, nie przeplatany: zadania są krótkie, poprawiają to, co
użytkownik widzi pierwsze, a E23-00 odzyskuje budżet startu potrzebny etapowi 21 (zastępuje E21-00).
Wewnątrz etapu 23 najpierw szybkie zwycięstwa (nagłówki i mapy źródeł, teksty asystenta, odmiana
liczebników, puste stany, karta „Zacznij tutaj”). Wyjątki: zielony przebieg CI (E23-08) i przegląd
polityki przez prawnika to pozycje 🟡 dla właściciela — nie wstrzymują etapu 21. Kolejność:
**… → 18 → 20 → 23 → 21 → 22 → 10.**

---

## Etap 9 — Grafika 3D „maksimum w przeglądarce” (agent: `grafik-3d`, ADR-038)

Kolejność zadań: E9-01 → E9-08 → E9-02 → E9-09 → E9-03 → E9-12 → E9-11 → E9-04 → E9-10 → E9-05 → E9-07 → E9-06.

- **E9-01 Materiały PBR i tekstury proceduralne** — rodzaje powierzchni z parametrami PBR,
  generator tekstur, mapowanie trójpłaszczyznowe. _Gotowe, gdy:_ każdy typ obiektu ma materiał PBR;
  JS startowy 2D bez zmian (tekstury leniwie).
- **E9-08 Renderer WebGPU z rezerwą WebGL2** — `WebGPURenderer`, materiały węzłowe TSL (przeniesienie
  E9-01), przełącznik renderera w poziomach jakości. _Gotowe, gdy:_ wszystkie e2e zielone na ścieżce
  WebGL2; scena wygląda jak przed zmianą (zrzut porównawczy); budżet startowy bez zmian.
- **E9-02 Niebo, słońce i oświetlenie obrazem** — niebo fizyczne, słońce wg daty, godziny i położenia
  działki, HDRI CC0 + PMREM (odbicia w szybach i metalu), suwak godziny. _Gotowe, gdy:_ azymut i wysokość
  słońca zgodne z obliczeniem astronomicznym ±1°; cień o 9:00/12:00/17:00 na wzorcu.
- **E9-09 Tekstury zdjęciowe PBR (KTX2)** — tynk, cegła, drewno, dachówka, blacha, kostka, beton, trawa,
  kora: albedo/normalna/szorstkość/AO CC0, 1K/2K, cache SW, licencje w `public/tekstury/LICENCJE.md`.
  _Gotowe, gdy:_ wszystkie powierzchnie z E9-01 mają tekstury zdjęciowe; offline działa (zapas proceduralny).
- **E9-03 Efekty: GTAO, SSGI, SSR, TRAA, bloom, AgX, cienie kaskadowe** — poziomy Ultra/Wysoka/Średnia/Niska
  z automatycznym doborem. _Gotowe, gdy:_ desktop ≥ 60 kl./s na „Wysoka”, telefon ≥ 30 kl./s na „Niska”
  (pomiar właściciela); przełącznik jakości w interfejsie.
- **E9-04 Roślinność i teren** — modele drzew i krzewów CC0 z LOD i impostorami, ruch na wietrze, trawa
  źdźbłami blisko kamery, ścieżki i obrzeża. _Gotowe, gdy:_ 50 drzew bez spadku poniżej progu kl./s.
- **E9-10 Szczegóły architektury** — szyby z odbiciem i przezroczystością, parapety, rynny, kominy, obróbki,
  faktura dachówki w geometrii (normalna), światła we wnętrzu wieczorem. _Gotowe, gdy:_ dom ze wzorca ma
  wszystkie elementy; liczba wywołań rysowania w budżecie (test).
- **E9-11b Wygląd cz. 2 i odchudzenie startu** — leniwe doczytywanie rzadko używanych paneli i dialogów
  (Historia wersji, Skróty, Eksport PDF, kreatory), aż JS startowy ≤ 490 kB; rzut 2D i nakładki sceny 3D
  na tokenach (tryb ciemny bez „jasnych arkuszy”); ikony palety obiektów. _Gotowe, gdy:_ budżet ≤ 490 kB
  (test e2e bez zmiany progu 520 kB, zapas w dzienniku); kontrast AA rzutu w obu motywach; e2e zielone.
- **E9-12 Szybsze wejście w 3D** — podział kawałka `Scena3D` (1,7 MB: renderer, niebo, efekty, linie
  osobno), kompilacja shaderów asynchroniczna (`compileAsync`) z czytelnym stanem „Przygotowuję scenę…”,
  wstępne doczytanie przy najechaniu/dotknięciu przycisku „3D” (nie przy starcie — budżet 2D).
  _Gotowe, gdy:_ czas od kliknięcia „3D” do pierwszej klatki mierzony w e2e (raport w załączniku) spada
  o ≥ 30% względem E9-03a; testy z „scena-3d widoczna” przestają być niestabilne na SwiftShader.
- **E9-11 Odświeżenie wyglądu interfejsu** — system wyglądu (tokeny kolorów, odstępów, promieni, cieni
  w Tailwind 4 `@theme`), krój Inter (lokalnie, `@fontsource-variable`, tylko latin + latin-ext), ikony
  (lucide, importy pojedyncze) przy przyciskach paska i palety, karty paneli, tryb ciemny wg systemu
  z przełącznikiem, spójne stany fokus/hover/aktywny. Tylko wygląd: nazwy i role kontrolek bez zmian
  (testy e2e wyszukują po rolach). _Gotowe, gdy:_ wszystkie e2e zielone bez zmian testów; kontrast
  WCAG AA w obu motywach (test jednostkowy tokenów); JS startowy ≤ 520 kB; zrzuty przed/po w dzienniku.
- **E9-05 Tryb prezentacji** — przelot kamery, głębia ostrości, PNG 4K, porównanie wariantów.
  _Gotowe, gdy:_ eksport PNG 4K z widoku 3D.
- **E9-05b Porównanie wariantów** — warianty projektu (schemat + operacje kopiuj/przełącz, ADR + migracja),
  dzielony widok 3D z suwakiem i wspólną kamerą, eksport PNG z podziałem kadru. _Gotowe, gdy:_ dwa warianty
  tego samego projektu obok siebie w 3D, przełączanie bez utraty historii; migracja i wzorzec starego formatu.
- **E9-07 Zdjęcie fotorealistyczne (path tracing)** — kadr z bieżącej kamery, próbki narastające, zapis
  PNG; leniwie, poza budżetem startowym. _Gotowe, gdy:_ render 1920×1080 na wzorcu kończy się na desktopie;
  telefon dostaje komunikat zamiast zawieszenia.
- **E9-06 Eksport do Unreal Engine 5 / Twinmotion / Blendera** — glTF 2.0 (`.glb`, metry, Y w górę,
  materiały PBR, nazwy = ID z projektu), opcjonalnie USD. _Gotowe, gdy:_ glTF Validator bez błędów;
  wymiary w Blenderze zgodne z projektem ±1 mm.

Na później (poza planem, po monetyzacji): Pixel Streaming UE5 jako płatny tryb premium —
koszt GPU w chmurze na użytkownika, bez offline; decyzja właściciela.

## Etap 10 — Konta i pulpit (agenci: `inzynier-backendu`, `inzynier-interfejsu`)

- **E10-01 Decyzja o backendzie (ADR)** — rekomendacja: **Supabase** (logowanie e-mail/Google,
  Postgres z RLS, przechowywanie plików; darmowy plan na start; region UE). Alternatywa:
  Netlify Identity + własna baza. _Gotowe, gdy:_ ADR + koszt miesięczny + plan wyjścia.
- **E10-02 Logowanie i rejestracja** — e-mail z linkiem, Google; ekran powitalny; tryb gościa
  (lokalnie, jak dziś) z możliwością przeniesienia do konta. _Gotowe, gdy:_ nowy użytkownik
  zakłada konto w < 1 min; gość nie traci projektów po założeniu konta.
- **E10-03 Pulpit projektów** — lista projektów z miniaturą 3D, nowy / duplikuj / usuń (z koszem
  na 30 dni), ostatnio otwierane. _Gotowe, gdy:_ e2e: utwórz → otwórz → zduplikuj → usuń → przywróć.
- **E10-04 Synchronizacja offline-first** — projekt lokalnie (IndexedDB), synchronizacja z chmurą,
  konflikty rozwiązywane na poziomie operacji (historia operacji już istnieje — ADR-005).
  _Gotowe, gdy:_ edycja offline na telefonie i komputerze → scalenie bez utraty zmian.
- **E10-05 RODO i bezpieczeństwo** — eksport i usunięcie konta, polityka prywatności z danymi
  dostawcy, kopie zapasowe. _Gotowe, gdy:_ „usuń konto” usuwa dane w 30 dni; recenzja bezpieczeństwa.
- **E10-06 Plik bez danych osobowych w historii** (z recenzji etapu 16, W2) — opcja „Zapisz plik
  do udostępnienia”: historia operacji bez kontaktów wykonawców i tekstów usuniętych wpisów
  notatnika (anonimizacja `setContractor.contact`, `setJournalEntry`), eksport zdjęć (ZIP) razem
  z synchronizacją. _Gotowe, gdy:_ po usunięciu wykonawcy plik „do udostępnienia” nie zawiera jego
  kontaktu w żadnym polu (test na wzorcu); cofnij/ponów w bieżącej sesji działa jak dotąd.
- **E10-07 Pamięć siatek budowy na telefonie** (recenzja etapu 16, drobne 4) — pojemność pamięci
  podręcznej siatek „na dzień” zależna od poziomu jakości; pomiar na urządzeniu.

## Etap 11 — Działka z geoportalu (agenci: `inzynier-gis`, `inzynier-widoku-2d`, `inzynier-3d`, `grafik-3d`, `inzynier-interfejsu`)

Źródła publiczne GUGiK (bezpłatne): **ULDK** (granice), **ortofotomapa** (WMTS), **NMT**
(numeryczny model terenu, siatka 1 m), **KIMPZP** (plany miejscowe, WMS). Wymagają odblokowania
domen w środowisku i proxy po stronie serwera (CORS).

Decyzje: **ADR-045** (usługi i formaty: ortofotomapa WMTS `StandardResolution` w EPSG:2180 (JPEG),
NMT przez `GetHByPointList` (tekst), KIMPZP WMS 1.3.0 `GetMap` (PNG) i `GetFeatureInfo`, ULDK bez
zmian; NMPT, WCS GeoTIFF, BDOT, GESUT — poza etapem; **wszystko przez nasze `api/gis`** — stałe hosty,
zwalidowane parametry, limity na IP, pamięć CDN, HTML i dane spoza białej listy odcinane po stronie
serwera, bez sekretów; kontrakt JSON i kodów błędów jak ADR-027; lokalny układ działki = przesunięcie
EPSG:2180 o `origin2180` w mm bez obrotu (ADR-028), dane w mm całkowitych z zaokrągleniem raz
(wysokości — w proxy, z tekstu dziesiętnego bez liczb zmiennoprzecinkowych); **schemat bez zmian
(v16)** — zdjęcie, teren i odczyt planu poza plikiem projektu (jak podkłady E8-02), w IndexedDB
`planer-gis` z limitem 50 MB i LRU; ustalenia planu wchodzą do projektu tylko istniejącą operacją
`setLocalPlan` po migawce; atrybucja GUGiK widoczna w 2D, 3D, PDF i glTF; bez danych osobowych;
**zero bajtów netto w starcie**; wyłącznik `GEOPORTAL_WLACZONY`, w produkcji wyłączony do E11-08).
Uzupełnia ADR-027, ADR-028, ADR-034, ADR-035, ADR-038, ADR-039 (posadowienie wyliczane, nie pole
domu). Etap rusza po bramce etapu 19 (spełniona
2026-11-12; kolejność 19 → 11).

**Środowisko:** usługi GUGiK są niedostępne z sieci kontenera. Całość E11-00a…E11-07 i E11-09 powstaje
i jest testowana na **fiksturach formatu** (`tests/fikstury/gis/`, opis „PRZYKŁADOWE — nie pobrane
z GUGiK”, jak `tests/fikstury/uldk/`): WMTS capabilities, kafle syntetyczne ze znacznikami w znanych
współrzędnych, odpowiedzi NMT dla powierzchni analitycznych, odpowiedzi KIMPZP w kilku wariantach —
tylko format, żadnych prawdziwych danych osób. CI nigdy nie łączy się z usługą (test e2e: przeglądarka
nie wysyła żadnego żądania do `*.gov.pl`). **E11-08 (próba z prawdziwą usługą) jest poza bramką** —
zależy od decyzji właściciela o dostępie sieciowym i hostingu z funkcjami `api/`. Bramka etapu 11 może
zostać spełniona „na fiksturach (z zastrzeżeniem E11-08)” — wtedy funkcja zostaje wyłączona
w produkcji do czasu E11-08.

Numeracja: dawne E11-01…E11-04 (zdjęcie, NMT, plan, pomiar) to teraz E11-02…E11-05 — zakres bez
zmian, rozpisany na podzadania; „schemat: wysokości w mm” z dawnego E11-02 zastępuje decyzja ADR-045
(wysokości w mm całkowitych w modelu `src/gis`, poza plikiem projektu).

Poza etapem: wyszukiwanie działki po adresie (geokodowanie), wybór działki kliknięciem na mapie
w małej skali (asystent, etap 12), NMPT i budynki sąsiednie (cień), BDOT10k, uzbrojenie terenu
(GESUT), plan ogólny gminy, zapis terenu w pliku projektu i ręczna rzędna ±0,00 (wymagałyby schematu
17 — ADR-045 „odrzucone teraz”), teren poza pasem 20 m wokół działki z NMT, reguły zależne od terenu
(wysokość budynku od poziomu terenu przy wejściu), przeniesienie `api/` na Netlify Functions.

Kolejność: **E11-00a ‖ E11-01a ‖ E11-07 → E11-01b ‖ E11-01c → E11-02a ‖ E11-04a → E11-02b ‖ E11-03a →
E11-02c ‖ E11-06a → E11-03b ‖ E11-05a → E11-03c ‖ E11-04b → E11-05b → E11-06b → E11-09.** E11-08 —
osobno, gdy właściciel odblokuje hosty (po E11-02c i E11-04a; najpóźniej przed włączeniem
w produkcji). Równolegle (‖) tylko rozłączne katalogi, najwyżej jedno zadanie z e2e w parze: 00a
(`src/app`, e2e przeniesionych sekcji) ‖ 01a (`src/gis`, `dane/gis`) ‖ 07 (`reguly/propozycje`, bez
kodu); 01b (`api/_gis`, `tests/fikstury/gis`) ‖ 01c (`src/gis`) — bez e2e, oba według kontraktu
z ADR-045; 02a (`src/gis`) ‖ 04a (`api/_gis`) — bez e2e; 02b (`src/widok2d`) ‖ 03a (`src/gis`) — bez
e2e; 02c (`src/app`, e2e) ‖ 06a (`src/widok2d`, tylko jednostkowe); 03b (`src/scena3d` bez `grafika/`,
e2e) ‖ 05a (`src/widok2d`, jednostkowe); 03c (`src/scena3d/grafika`, jednostkowe — obraz sprawdza
e2e E11-09) ‖ 04b (`src/app`, e2e). Zadania `src/app` (00a, 02c, 04b, 05b, 06b) idą po kolei; zadania
`src/gis` (01a, 01c, 02a, 03a) po kolei; `api/_gis` (01b, 04a) po kolei. Każdy wykonawca uruchamia
tylko swoje spec; pełne `weryfikuj` + `e2e` raz na paczkę zadań interfejsu (po 02c, po 04b + 05b + 06b
i w 09), przy spokojnej maszynie.

Warunki wstępne (prowadzący, przed E11-01a): bramka etapu 19 w dzienniku (jest); warstwa
`gis: ['wspolne', 'geometria', 'projekt']` w `eslint.config.js`, `gis` w `CZYSTE`, importują ją tylko
`widok2d`, `scena3d` i `app` (dopisać `gis` do ich list; `ui` bez `gis`); test
`tests/jednostkowe/architektura/warstwy.test.ts` obejmuje `gis`; `api/_gis/` importuje wyłącznie
`src/wspolne/wynik.ts` ścieżką względną (jak `api/_uldk`, test źródeł) i nigdy nie jest importowane
przez `src/`; progi pokrycia per plik `src/gis/**` i `api/_gis/**` w `vitest.config.ts` (jak
`src/wiedza/**`); katalogi `tests/jednostkowe/gis/`, `tests/fikstury/gis/` (README: „PRZYKŁADOWE —
format wg dokumentacji GUGiK, nie pobrane z usługi; bez danych osób”), `src/gis/README.md`,
`dane/gis/`; lista katalogów `inzynier-gis` (`.claude/agents/inzynier-gis.md`): `src/gis/`, `api/_gis/`,
`api/gis.ts`, `dane/gis/`, `tests/fikstury/gis/`; test budżetu (`start.test.ts`): zakaz statycznego
importu `@/gis/*`, `@dane/gis/*`, `src/app/*Geoportal*.tsx`, `src/app/magazynGis.ts`,
`src/widok2d/WarstwaGeoportalu.tsx`, `src/widok2d/pomiar*.ts` z `index`; reguła SW `/api/*` → sieć
bez zmian (istniejący test `decyzja` obejmuje `/api/gis`). Tabela „Decyzje właściciela”: hosty do
odblokowania i hosting z `api/` (niżej).

- **E11-00 Przygotowanie** — zapas startu.
  - **E11-00a Zapas budżetu startowego** (`inzynier-interfejsu`; zależy od: —) — przeniesienie do
    leniwych kawałków kolejnych rzadkich fragmentów startu (kandydaci wskazani pomiarem kawałków po
    `npm run build`, nie z góry; bez dodawania przycisków do nagłówka). _Gotowe, gdy:_ JS startowy
    ≤ 486 771 B (odzysk ≥ 500 B względem 487 271 B; próg testu 520 kB bez zmian, wartość w dzienniku);
    e2e przeniesionych sekcji zielone bez zmian testów; czas startu 2D nie gorszy (`start-2d.spec.ts`);
    nagłówek na 1280 px w jednej linii (wysokość jak przed zmianą — asercja `boundingBox`).
- **E11-01 Podstawy: układ, proxy, klient i pamięć**
  - **E11-01a Układ współrzędnych i siatka kafli** (`inzynier-gis`; zależy od: warunki wstępne) —
    `src/gis/uklad.ts` (`Punkt2180Mm`, `naLokalny(p, site)` / `na2180(p, site)` — odejmowanie /
    dodawanie `origin2180` w mm całkowitych; `mmZTekstu('637928.125')` — liczba dziesiętna z tekstu
    na mm bez liczb zmiennoprzecinkowych, > 3 miejsca → zaokrąglenie połówek od zera, raz;
    `obszarPobrania(site, margines = 20 000)` — obwiednia granicy w EPSG:2180 z marginesem,
    wyrównana do wielokrotności kroku; `Wynik` z błędem dla działki bez `origin2180` — „Zaimportuj
    granicę z ULDK…”), `src/gis/kafle.ts` (`kafleObszaru(obszar, poziom)`, `polozenieKafla` w mm
    lokalnych jako liczby widoku, `poziomDlaRozdzielczosci(maksMmNaPx)`), `dane/gis/uslugi.json`
    (macierz kafli EPSG:2180 z capabilities: `TopLeftCorner` w kolejności **północ, wschód**,
    `ScaleDenominator`, rozmiar kafla, `MatrixWidth/Height`; warstwa, format; `zweryfikowane: false`)
    ze schematem Zod, `dane/gis/zrodla.json` (teksty atrybucji i zastrzeżeń z ADR-045, `url`
    warunków, `dostep`). Klucze z danych przez `Map` albo `wartoscRekordu`. _Gotowe, gdy:_ testy
    właściwości (fast-check): `naLokalny(na2180(p)) = p` dla całkowitych |x|, |y| ≤ 10 km i `origin2180`
    w zakresie PL-1992; `mmZTekstu(formatM(n)) = n` dla całkowitych n w zakresie wysokości i
    współrzędnych; spis kafli i położenia dla 6 obszarów (w tym na granicy kafla, w narożniku macierzy,
    na skraju zakresu) = wzorzec `tests/wzorcowe/gis.kafle.json` ze skryptu `kafle-licz.py` (bez kodu
    aplikacji, liczy z fikstury capabilities) — położenie ±0,5 px; test pułapki osi (`TopLeftCorner`
    zamieniony miejscami daje inny, odrzucony wynik); `uslugi.json` zgodny z fiksturą capabilities
    (skrypt); klucze `constructor`, `__proto__`, `toString` → brak; `index` bez zmian.
  - **E11-01b Proxy `api/gis` — ortofotomapa i NMT** (`inzynier-gis`; zależy od: 01a) — `api/gis.ts`
    (`export default { fetch }`), `api/_gis/walidacja.ts`, `klient.ts`, `obsluga.ts` wg ADR-045:
    `usluga=orto` (poziom, wiersz, kolumna w zakresie macierzy i Polski → JPEG bez zmian),
    `usluga=nmt` (siatka ≤ 2 500 węzłów → partie ≤ 500 punktów do usługi, ≤ 3 równolegle; odpowiedź
    JSON z wysokościami w mm całkowitych — zamiana tekstu dziesiętnego po stronie serwera własną
    kopią reguły `mmZTekstu` (test zgodności z `src/gis/uklad.ts` na tych samych przypadkach), `null`
    dla braku danych;
    jawna kolejność osi usługi `x` = północ, `y` = wschód); stałe hosty, `redirect: 'manual'` (inne
    hosty → 503), limit czasu 8 s, limity rozmiaru i typów treści, limity zapytań na IP, nagłówki CDN,
    `X-Content-Type-Options: nosniff`, CORS jak ADR-027, bez logowania parametrów; fikstury surowych
    odpowiedzi w `tests/fikstury/gis/` (capabilities, 3 kafle syntetyczne PNG/JPEG ze skryptu
    generującego bez kodu aplikacji, NMT: płaszczyzna, stożek, braki danych, zły format).
    _Gotowe, gdy:_ testy obsługi na fiksturach (wstrzykiwany `fetch`): poprawne zapytanie → adres
    usługi równy oczekiwanemu znak w znak; 400 dla poziomu/wiersza/kolumny poza zakresem, NaN,
    `1e3`, ujemnych, > 2 500 węzłów, współrzędnych poza Polską, `%0d%0a` i `&` w parametrach; 503 dla
    5xx, przekroczenia czasu, przekierowania, złego typu treści, odpowiedzi ponad limit, złego formatu
    NMT; 429 z `Retry-After`; błędy `no-store`, sukces z `s-maxage` wg ADR-045; brak `Set-Cookie`;
    wysokości „105.37” → 105 370, „105.3755” → 105 376, „-0.0004” → 0; kolejność osi sprawdzona na
    fiksturze z niesymetrycznym punktem; pokrycie `api/_gis/**` w progach.
  - **E11-01c Klient i pamięć danych geoportalu** (`inzynier-gis`; zależy od: 01a; kontrakt z ADR-045,
    równolegle z 01b) — `src/gis/klient.ts` (`pobierzKafel`, `pobierzSiatke`, `pobierzPlan` →
    `Wynik` z kodami ADR-027 + `offline` + `przerwano`; Zod na odpowiedzi JSON; wstrzykiwany
    `pobierz`; limit czasu 10 s; przerwanie z zewnątrz; ≤ 6 równoległych kafli), `src/gis/pamiec.ts`
    (interfejs `MagazynGis` i czysta polityka: klucze, TTL per rodzaj, LRU do 50 MB, tryb „bez
    zapisu” po przekroczeniu kwoty; magazyn w pamięci do testów). _Gotowe, gdy:_ testy (magazyn
    w pamięci, zegar wstrzykiwany): trafienie w pamięci nie wysyła zapytania; offline z wpisem →
    dane z `pobrano`; po TTL i offline → dane z oznaczeniem „nieaktualne”; po TTL i online →
    pobranie i nadpisanie; offline bez wpisu → `offline`; 503 bez wpisu → `usluga-niedostepna`
    z komunikatem z ADR-045; zapis ponad 50 MB usuwa najdawniej używane, aż się zmieści; błąd kwoty →
    jedno ponowienie po usunięciu, potem „bez zapisu” (dane i tak pokazane); kolejność usuwania =
    wzorzec ręczny w teście; odpowiedź niezgodna z kontraktem → `usluga-niedostepna`; klucze
    `constructor` / `__proto__` bezpieczne; `index` bez zmian.
- **E11-02 Ortofotomapa pod działką** — kafelki WMTS w EPSG:2180 jako podkład 2D i tekstura terenu
  3D, z atrybucją.
  - **E11-02a Mozaika zdjęcia** (`inzynier-gis`; zależy od: 01a, 01c) — `src/gis/ortofoto.ts`
    (`planMozaiki(site, cel)` — poziom ≤ 250 mm/px dla obszaru działki + 20 m i poziom przeglądowy
    ≈ 1 m/px dla obszaru + 100 m; lista kafli, prostokąt mozaiki w mm lokalnych, brakujące kafle
    jako luki; `zlozMozaike` przez wstrzyknięte płótno — bez DOM w warstwie). _Gotowe, gdy:_ na
    kaflach syntetycznych znaczniki w znanych punktach EPSG:2180 trafiają w mozaice w miejsce
    `naLokalny(punkt)` z błędem ≤ 1 px (≤ 250 mm — kryterium „≤ 0,5 m” po naszej stronie; na prawdziwym
    zdjęciu — E11-08); plan mozaiki dla 4 działek (prostokąt, trapez, „L”, działka na styku 4 kafli) =
    wzorzec `gis.mozaika.json` ze skryptu `mozaika-licz.py`; brak kafla → luka w planie, nie błąd
    całości; rozmiar mozaiki ≤ 4096 px na bok (większa działka → poziom niżej z ostrzeżeniem); `index`
    bez zmian.
  - **E11-02b Warstwa geoportalu w rzucie** (`inzynier-widoku-2d`; zależy od: 02a) —
    `src/widok2d/WarstwaGeoportalu.tsx` (leniwa w `Rzut.tsx` — jedyny dodatek do startu, ≤ 0,3 kB):
    obraz mozaiki pod granicą i obiektami (`pointer-events: none`), przezroczystość, luki jako
    szare pole z napisem, warstwice z typu `Warstwica` z ADR-045 (kontrakt z E11-03a,
    w teście dane ręczne) i plan miejscowy (E11-04b); **atrybucja**
    z `dane/gis/zrodla.json` w rogu rzutu, zawsze gdy warstwa widoczna, nad warstwą, ≥ 12 px, kontrast
    AA w obu motywach. _Gotowe, gdy:_ test jednostkowy (jsdom): obraz w prostokącie mozaiki
    w układzie rzutu (macierz jak `macierzObrazu`), atrybucja obecna przy każdej widocznej warstwie
    i nieobecna bez niej, luka z napisem; test kontrastu atrybucji na tle jasnym i ciemnym; `Rzut.tsx`
    importuje warstwę wyłącznie przez `lazy` (test grafu startu).
  - **E11-02c Panel „Zdjęcie i teren z geoportalu”** (`inzynier-interfejsu`; zależy od: 02b, 03a, 00a) —
    sekcja w leniwym `PanelPodkladu` (bez nowych przycisków w nagłówku): przełączniki „Ortofotomapa”,
    „Warstwice”, przezroczystość, „Pobierz” / „Odśwież”, „Wyczyść dane geoportalu” (z potwierdzeniem
    przez `useOknoModalne`), stan pełnym tekstem (pobrano dnia…, offline — pokazuję zapisane
    z dnia…, usługa niedostępna — komunikat z ADR-045, działka bez `origin2180` — „Zaimportuj granicę
    z ULDK…” z odnośnikiem do wyszukiwania); dane terenu: różnica wysokości w działce, spadek
    średni i największy (%, kierunek wg `site.north`), rzędna posadowienia domu „≈ … m n.p.m.
    (PL-EVRF2007-NH), orientacyjnie”, ostrzeżenie bez liczb prawnych przy dużym spadku pod domem;
    po imporcie z ULDK w `SzukanieDzialki` przycisk „Pobierz zdjęcie i teren”; `src/app/magazynGis.ts`
    (IndexedDB `planer-gis` wg `MagazynGis`); `src/app/geoportalFlaga.ts` (`GEOPORTAL_WLACZONY`,
    nadpisanie z `window` jak `gotowceFlaga.ts`, parametr `?geoportal=1`). _Gotowe, gdy:_ e2e
    (desktop + telefon, `page.route('**/api/gis**')` z fikstur): import z ULDK → „Pobierz zdjęcie
    i teren” → zdjęcie pod granicą, atrybucja widoczna (`toHaveText` = tekst z danych), warstwice
    włączane i wyłączane, liczby terenu = wzorzec 03a; **offline** (kontekst bez sieci, po
    wcześniejszym pobraniu) → zdjęcie i teren z pamięci z napisem „offline — pokazuję zapisane z dnia…”;
    503 i 429 → komunikat i „Spróbuj ponownie”, rysowanie i edycja działają; częściowa awaria (2 kafle 503) → luki i komunikat; działka ręczna → komunikat o imporcie; `GEOPORTAL_WLACZONY = false` →
    brak sekcji i przycisku; **przeglądarka nie wysyła żadnego żądania do `*.gov.pl`** (nasłuch
    `request`); brak operacji w historii po pobraniu, przełączaniu i czyszczeniu; plik projektu bajt
    w bajt bez zmian po pobraniu danych; cele ≥ 44 px (`boundingBox` na telefonie), fokus przed
    `fill`; kontrast AA; nagłówek na 1280 px w jednej linii; JS startowy ≤ 487 271 B.
- **E11-03 Ukształtowanie terenu (NMT)** — siatka wysokości w obrębie działki + 20 m, teren 3D,
  warstwice w 2D, spadek i różnica wysokości; wysokości w mm całkowitych (w modelu `src/gis`, nie
  w pliku projektu — ADR-045).
  - **E11-03a Siatka, warstwice, spadki** (`inzynier-gis`; zależy od: 01c) — `src/gis/nmt.ts`
    (`SiatkaWysokosci`: węzły wyrównane do wielokrotności kroku w EPSG:2180, krok 1 m — do 10 000
    węzłów, inaczej 2 m — do 10 000, inaczej odmowa „działka za duża dla terenu”; `Int32Array` mm
    n.p.m.; braki danych; `planZapytan` w blokach ≤ 2 500 węzłów; `wysokoscW(siatka, p)` —
    dwuliniowo, zaokrąglenie raz; `null` przy braku w sąsiedztwie), `src/gis/warstwice.ts`
    (marching squares z rozstrzyganiem siodeł średnią z komórki; cięcie na poziomie dokładnie
    w węźle — reguła „≥ poziom” bez podwójnych odcinków; interwał wg ADR-045, co piąta pogrubiona;
    łamane w mm lokalnych całkowitych), `src/gis/spadki.ts` (różnica wysokości w granicy działki,
    spadek średni i największy w setnych procenta, kierunek spadku w setnych stopnia względem
    północy siatki i `site.north`, `posadowienie(siatka, rzut)` = najwyższy teren pod obrysem —
    wierzchołki i węzły wewnątrz). _Gotowe, gdy:_ na powierzchniach analitycznych (płaszczyzna 5 %
    w 3 kierunkach, stożek, siodło, plateau na wysokości warstwicy, wyspa braku danych) poziomy,
    liczba i długości warstwic, spadki, różnica i posadowienie = wzorzec `gis.teren.json` ze
    skryptu `teren-licz.py` (bez kodu aplikacji); właściwości: warstwice płaszczyzny są prostymi
    równoległymi w odstępie interwał/spadek ±1 mm, każdy punkt warstwicy ma wysokość poziomu
    ±1 mm (interpolacja), posadowienie ≥ każdej wysokości pod obrysem; czas warstwic dla 10 000
    węzłów — próg ≥ 2× pomiaru pod pokryciem (rozgrzewka 3, najlepszy z 15, budowa siatki poza
    pomiarem; wartość w dzienniku); `index` bez zmian.
  - **E11-03b Teren 3D, posadowienie i spacer** (`inzynier-3d`; zależy od: 03a) — `src/scena3d`
    (bez `grafika/`): siatka terenu z `SiatkaWysokosci` w układzie sceny (poza pasem NMT — otoczenie
    na wysokości krawędzi siatki), wyrównanie terenu pod budynkami i nawierzchniami do poziomu
    obiektu z przejściem 1 m (tylko w scenie), budynki na rzędnej posadowienia, drzewa, krzewy,
    słupki ogrodzenia, samochód — na terenie w swoim punkcie; spacer: oko = teren + wysokość oka,
    kolizje 2D bez zmian; kamera orbitalna nie schodzi pod teren; eksport glTF z terenem;
    pole `terenNmt` w poziomach jakości (`jakosc.ts`), hak `__scena.teren`. Bez NMT — scena jak
    dziś. _Gotowe, gdy:_ testy jednostkowe: wysokości wierzchołków = siatka ±0,5 mm, pod domem =
    posadowienie, przejście 1 m monotoniczne, otoczenie bez szczelin; e2e (desktop + telefon, fikstury):
    teren z NMT widoczny (hak), dom na rzędnej z 03a ±1 mm, spacer w górę stoku podnosi oko zgodnie
    z `wysokoscW` ±10 mm w 3 punktach, kamera nad terenem; **zrzuty `scena3d-zrzuty` bez NMT bez zmian**
    (bez odświeżania wzorców); liczba wywołań rysowania w budżecie (+1); czas budowy siatki 10 000
    węzłów — próg ≥ 2× pomiaru (rozgrzewka 3, najlepszy z 15).
  - **E11-03c Ortofotomapa jako tekstura terenu** (`grafik-3d`; zależy od: 03b, 02a) —
    `src/scena3d/grafika/`: materiał terenu z mozaiką jako albedo w prostokącie mozaiki (UV z mm
    lokalnych), poza nim dotychczasowa trawa, przejście na krawędzi; sRGB, mipmapy, zwolnienie
    tekstury przy zmianie działki; atrybucja w nakładce sceny (`grafika/AtrybucjaGeoportalu.tsx`)
    i w `asset.copyright` glTF; pole `teksturaOrto` w poziomach jakości. _Gotowe, gdy:_ testy
    jednostkowe: UV narożników mozaiki = 0/1 ±1e-6, znacznik z kafla syntetycznego w UV punktu
    `naLokalny` ±1 px, tekstura zwalniana (licznik), bez mozaiki materiał jak dziś; nakładka
    z atrybucją przy włączonej teksturze; `asset.copyright` z tekstem z danych; obraz sprawdza e2e
    E11-09 (hak `__scena.teren.tekstura`).
- **E11-04 Plan miejscowy z mapy** — warstwa KIMPZP, odczyt symbolu przeznaczenia; podpowiedź do
  formularza MPZP (E4-08).
  - **E11-04a Proxy KIMPZP** (`inzynier-gis`; zależy od: 01b) — `usluga=mpzp-mapa` (WMS 1.3.0
    `GetMap` PNG, BBOX w kolejności **północ, wschód**, bok ≤ 500 m, ≤ 1024 px) i `usluga=mpzp-info`
    (`GetFeatureInfo` w punkcie): parser wariantów odpowiedzi do białej listy pól (`jest`, `symbol`
    ≤ 20, `przeznaczenie` ≤ 200, `uchwala.numer` ≤ 100, `uchwala.data`, `uchwala.url` — tylko https,
    host nie IP, bez danych logowania; `gmina` ≤ 100), tekst bez znaczników, przycięty, pola spoza
    listy odrzucane (`Map`, nie obiekt); odpowiedź > 64 kB → 503; fikstury: tabela HTML, `text/plain`,
    XML, „brak planu”, gmina bez usługi, HTML ze `<script>` i `javascript:` w odnośniku, dwa plany
    w punkcie. _Gotowe, gdy:_ każdy wariant fikstury → oczekiwany JSON (wzorzec ręczny z opisem
    w fiksturze); `<script>`, `on…=`, `javascript:` i `http:` nie przechodzą; dwa plany → oba z
    oznaczeniem „kilka planów — sprawdź w gminie”; klucze `constructor` / `__proto__` w odpowiedzi
    nie wywracają parsera; BBOX w adresie w kolejności północ, wschód (test z niesymetrycznym
    prostokątem); limity i kody jak 01b; pokrycie w progach.
  - **E11-04b Odczyt planu w panelu „Plan miejscowy / WZ”** (`inzynier-interfejsu`; zależy od: 04a,
    02c) — w leniwym `PanelPlanuMiejscowego`: „Odczytaj z mapy planów” (punkt = środek ciężkości
    działki), wynik: symbol, przeznaczenie, uchwała z odnośnikiem (nowa karta,
    `rel="noopener noreferrer"`, opis „odnośnik z danych gminy”), pełne zastrzeżenie z
    `dane/gis/zrodla.json` („informacyjnie — obowiązuje tekst uchwały i wypis z planu”); „Wstaw do
    formularza” → potwierdzenie (`Potwierdzenie` / `useOknoModalne`) → `utworzMigawke('przed-planem-
z-mapy')` → jedna operacja `setLocalPlan` (`kind: 'MPZP'`, `reference` = „Uchwała … — teren …”
    ≤ 200 zn., `date` gdy odczytana; wskaźników nie wypełnia — „wpisz z wypisu”); przełącznik
    „Plan miejscowy na mapie” (warstwa `mpzp-mapa` w `WarstwaGeoportalu`) z atrybucją gminy/KIMPZP.
    _Gotowe, gdy:_ e2e (desktop + telefon, fikstury): dla działki z planem pokazuje symbol i odnośnik
    do uchwały z `href` z danych; „brak planu” → „W tym miejscu nie ma planu miejscowego w krajowej
    integracji — zapytaj w gminie o WZ”; wstawienie = jedna operacja i jedno Cofnij, migawka
    z etykietą w Historii wersji, istniejące wskaźniki zostają; HTML z fikstury nigdy nie trafia do
    DOM jako znaczniki; offline / 503 → komunikat, formularz działa ręcznie; Tab nie wychodzi
    z potwierdzenia, Esc zamyka, fokus wraca; cele ≥ 44 px; JS startowy ≤ 487 271 B.
- **E11-05 Pomiar działki** — narzędzie „zmierz” na ortofotomapie (odcinek, pole), porównanie
  z ewidencją.
  - **E11-05a Logika i warstwa pomiaru** (`inzynier-widoku-2d`; zależy od: 02b) —
    `src/widok2d/pomiar.ts` (czyste: łamana i wielokąt w mm lokalnych całkowitych, długość, pole,
    przyciąganie do wierzchołków granicy — wyłączalne, najbliższy bok granicy i różnica % względem
    jego długości z ULDK, Esc kończy, Backspace cofa punkt), `src/widok2d/WarstwaPomiaru.tsx`
    (leniwa, w tym samym kawałku co `WarstwaGeoportalu`; klawiatura jak w narzędziu rysowania).
    Pomiar nie zmienia projektu. _Gotowe, gdy:_ testy: długość i pole dla 5 kształtów = wzorzec
    ręczny; wielokąt samoprzecinający się → komunikat zamiast pola; przyciąganie daje dokładnie
    wierzchołek; różnica % = (pomiar − bok) / bok w setnych procenta; wyniki w m z 2 miejscami
    i opisem „długość w układzie PL-1992, jak w ewidencji”.
  - **E11-05b Pomiar w interfejsie** (`inzynier-interfejsu`; zależy od: 05a, 04b) — przycisk
    „Zmierz na zdjęciu” w leniwym `PanelWymiarow` (tylko przy widocznej ortofotomapie), wynik
    w regionie `aria-live`, „Zapisz jako wymiar” (odcinek) istniejącą operacją wymiaru.
    _Gotowe, gdy:_ e2e (desktop — mysz, telefon — dotyk): pomiar boku działki z fikstury przez
    kliknięcie przy narożnikach bez przyciągania zgodny z bokiem z ULDK ±1 %, z przyciąganiem — równy;
    pole działki przez obejście narożników ±1 %; „Zapisz jako wymiar” = jedna operacja i jedno
    Cofnij; samo mierzenie nie dodaje operacji; Esc kończy; cele ≥ 44 px; JS startowy ≤ 487 271 B.
- **E11-06 Geoportal w PDF** — zdjęcie i warstwice w eksporcie z atrybucją.
  - **E11-06a Prymitywy PDF** (`inzynier-widoku-2d`; zależy od: 02a, 03a) — `opisRysunku` dostaje
    opcjonalny obraz mozaiki (prostokąt w mm papieru, przycięty do ramki rysunku) i warstwice
    (wektorowo, opis poziomów co 5.), pas atrybucji z datą pobrania pod rysunkiem, w tabelce
    zastrzeżenie „Rysunek poglądowy — nie jest projektem zagospodarowania działki ani mapą do celów
    projektowych” i przy `source = 'uldk'` „granica z ewidencji — dokładność punktów wg EGiB”;
    `pdf.ts` osadza JPEG (`embedJpg`). _Gotowe, gdy:_ PDF odczytany ponownie: znacznik z kafla
    syntetycznego w miejscu `naLokalny` ±0,5 mm papieru przy 1:200; odcinki granicy 10 m nadal
    100 mm ± 0,1 mm przy 1:100; tekst atrybucji i obu zastrzeżeń obecny; wymiary boków z dokładnością
    0,01 m (`formatujM` 2 miejsca); bez opcji — PDF jak dziś (porównanie prymitywów na wzorcu).
  - **E11-06b Opcja w eksporcie** (`inzynier-interfejsu`; zależy od: 06a, 05b) — w leniwym
    `EksportPdf`: „Dołącz ortofotomapę i warstwice” (domyślnie wyłączona; nieaktywna z opisem, gdy
    danych nie ma w pamięci). _Gotowe, gdy:_ e2e: PDF z opcją zawiera atrybucję i zastrzeżenie
    (odczyt tekstu PDF), bez opcji — bez obrazu; offline z danymi w pamięci eksport działa; JS
    startowy ≤ 487 271 B.
- **E11-07 Licencja GUGiK i wymóg dokładności PZT** (`straznik-przepisow`; zależy od: —) — sprawdzenie
  na stronach dostępnych w środowisku (`www.gov.pl/web/gugik`, `isap.sejm.gov.pl`) warunków
  bezpłatnego udostępniania i oznaczania źródła danych GUGiK oraz tekstu nowego rozporządzenia
  o projekcie budowlanym (zgłoszenie z recenzji etapu 19: dokładność 0,01 m na PZT) — notatka
  `reguly/propozycje/E11-07-geoportal-pzt.md` z cytatem, adresem aktu (tekst jednolity z Dziennika
  Ustaw), datą obowiązywania i oceną. _Gotowe, gdy:_ notatka ma cytaty ze źródeł z datą dostępu albo
  wprost „nie zweryfikowano — brak dostępu”; ocena PZT: czy wymóg dotyczy dokumentów projektanta
  (wtedy reguły bez zmian, w PDF zastrzeżenie z E11-06a) czy czegoś, co aplikacja sprawdza (wtedy
  osobne zadanie w etapie reguł z propozycją danych); prowadzący przenosi teksty atrybucji do
  `dane/gis/zrodla.json` (`inzynier-gis`, drobna poprawka, `zweryfikowane: true` tylko z cytatem).
- **E11-08 Próba z prawdziwą usługą** (`inzynier-gis`, `tester`; zależy od: decyzja właściciela —
  hosty dopuszczone w środowisku „Planer”; 01b, 02c, 04a) — **poza bramką etapu 11**. Nagranie
  prawdziwych odpowiedzi (capabilities, 3 kafle, NMT dla siatki 10 × 10 i 3 punktów `GetHByXY`,
  KIMPZP w 3 miejscach z planem i 1 bez, ULDK 10 działek na gruntach publicznych — bez danych osób)
  do `tests/fikstury/gis/prawdziwe/` (≤ 300 kB, z datą i adresem), porównanie z fiksturami formatu,
  poprawki adapterów osobnym commitem (`E11-08`). Domyka otwarte sprawy ADR-027/028: format ULDK,
  kolejność osi WKT, pole 10 działek. _Gotowe, gdy:_ wszystkie testy 01b/04a przechodzą także na
  nagraniach; macierz kafli w `uslugi.json` = prawdziwe capabilities (`zweryfikowane: true`); granica
  z ULDK na zdjęciu z dokładnością ≤ 0,5 m na 3 działkach (pomiar 2 punktów charakterystycznych przez
  E11-05, zrzuty w dzienniku, ocena właściciela); NMT z listy = `GetHByXY` ±1 mm w 3 punktach; limity
  usług (rozmiar partii, czas) wpisane w ADR-045. Po zielonym E11-08 i hostingu z `api/` —
  włączenie `GEOPORTAL_WLACZONY` w produkcji (decyzja właściciela).
- **E11-09 Test akceptacyjny etapu** (`tester`; zależy od: 00a…07, bez 08) — wzorzec
  `geoportal-dzialka` (działka „z ULDK” z `origin2180` na fiksturach: kafle ze znacznikami, NMT
  — stok 6 % z garbem, KIMPZP z planem; dom, taras, drzewa, ogrodzenie) i oczekiwane ze skryptu
  `geoportal-licz.py` (bez kodu aplikacji): spis kafli, położenie znaczników, warstwice (poziomy
  i liczba), spadki, posadowienie, odczyt planu, pomiar boku. _Gotowe (etap), gdy:_ test jednostkowy
  na wzorcu = oczekiwane; e2e desktop + telefon: import → zdjęcie i atrybucja → warstwice → 3D teren
  z teksturą i dom na rzędnej (hak, zrzut porównawczy nowego widoku z tolerancją jak `scena3d-zrzuty`)
  → spacer w górę stoku → plan z mapy → wstaw → Cofnij → pomiar → PDF ze zdjęciem → zapis i odczyt
  pliku (schemat 16, plik bez danych geoportalu) → offline (wszystko z pamięci z napisem) → 503
  (komunikaty, edycja działa) → wyłącznik; żadnego żądania do `*.gov.pl` z przeglądarki; JS startowy
  ≤ 487 271 B; pełne `weryfikuj` + `e2e` zielone przy spokojnej maszynie; recenzja etapu
  (+ `recenzent` bezpieczeństwa proxy: SSRF, wstrzyknięcia, nagłówki, limity, HTML).

Ryzyka etapu: formaty usług niezweryfikowane na żywo (adaptery w jednym miejscu — `api/_gis`, E11-08
poprawia); pułapki kolejności osi (WMTS i WMS 1.3.0 w EPSG:2180 — północ, wschód; usługa NMT — `x` =
północ; WKT — wschód, północ); hosting: funkcje `api/` działają na Vercelu, a nie na obecnym Netlify —
bez tego funkcja niedostępna w produkcji (komunikaty, reszta działa); limity i dostępność GUGiK
(partie NMT, czas funkcji serverless ~10 s); transfer kafli przez proxy (koszt hostingu — CDN
`s-maxage` 30 dni); niejednorodne odpowiedzi KIMPZP z gmin i reforma planowania (plan ogólny gminy
w innym rejestrze); rozmiar danych w IndexedDB na telefonie (limit 50 MB, LRU, tryb „bez zapisu”);
płynność 3D z teksturą i siatką 10 000 węzłów na telefonie (pole jakości, pomiar właściciela);
zapas startu 6 B bez E11-00a; teren tylko w scenie — dwie osoby z różnym stanem pamięci mogą chwilowo
zobaczyć różny teren (dane z tej samej usługi, data pobrania widoczna); fałszywe poczucie dokładności
(zdjęcie ~0,25 m, EGiB 0,1–0,3 m, NMT — dziesiąte części metra) — zastrzeżenia w UI i PDF. Decyzje
właściciela (rekomendacje jako decyzje tymczasowe prowadzącego w ADR-045): odblokowanie hostów
GUGiK w środowisku „Planer” (rekomendacja: tak — lista w ADR-045); hosting z `api/` (rekomendacja:
Vercel; alternatywa — przeniesienie `api/` na Netlify Functions osobnym zadaniem `inzynier-serwera`);
geoportal w produkcji dopiero po E11-08 (rekomendacja: tak); schemat bez zmian — teren i zdjęcie poza
plikiem (rekomendacja: tak; ręczna rzędna ±0,00 i teren w pliku — później, schemat 17); limit pamięci
50 MB (rekomendacja: tak); PDF ze zdjęciem domyślnie bez (rekomendacja: tak); wypełnienie formularza
MPZP tylko numerem uchwały i symbolem, bez wskaźników (rekomendacja: tak).

## Etap 12 — Asystent prowadzący (agenci: `projektant-ux`, `inzynier-interfejsu`, `inzynier-serwera`)

Decyzje: **ADR-046** (asystent jako **scenariusz danych** `dane/scenariusze/asystent.json` z zamkniętą
listą rodzajów kroków, akcji i warunków — dane nie niosą operacji, operacje buduje kod z deklaratywnej
akcji; nowa czysta warstwa `src/asystent` importowana tylko przez `app`; **schemat bez zmian (v16)** —
stan rozmowy jest stanem widoku, a wznowienie wynika z projektu (`krokStartowy(projekt)`); **jeden krok
zmieniający projekt = jedna operacja = jedno Cofnij** (kilka zmian → `batch`), pytania o preferencje bez
operacji; migawka `przed-asystentem` przed pierwszą zmianą w sesji, istniejące ścieżki (import ULDK,
wstawienie gotowca) z własnymi migawkami bez zmian; przykładowy projekt (demo) usuwany razem
z ustawieniem działki; ponowna odpowiedź na krok = nowa operacja zastępująca (bez automatycznego
cofania); ponowne użycie ścieżek etapów 4, 11, 14 i 19 (wyszukiwanie działki, kreator domu, karta
układu, propozycje ustawienia i podgląd na rzucie, wstawienie gotowca, `Pojecie`); **panel niemodalny**
w kolumnie paneli zamiast okna (rzut widoczny przy ustawianiu domu); pomoc panelu i „co dalej?” jako
dane z warunkami z zamkniętej listy; wspólny kontrakt **propozycji operacji** (walidacja Zod, próba na
kopii projektu, opis zmian) — dziś dla kroków scenariusza, po etapie 10 dla AI; teksty bez cyfr, kwot
i twierdzeń prawnych — przepisy tylko odwołaniem do `reguly/`; **zero bajtów netto w starcie**;
wyłącznik `ASYSTENT_WLACZONY`). Uzupełnia ADR-005, ADR-006 (nowy powód migawki poza plikiem),
ADR-028, ADR-030, ADR-043, ADR-044, ADR-045.

Etap rusza po bramce etapu 11 (spełniona 2026-11-13 na fiksturach). Etap 10 (konta, chmura) czeka na
decyzje właściciela (dostawca backendu, klucze, hosting z `api/`), więc kolejność to **11 → 12**,
a etap 10 — gdy zapadną decyzje. **E12-02 (asystent AI) jest poza bramką etapu 12** — wymaga etapu 10
(konta: limit kosztu na użytkownika, uwierzytelnienie zapytań; E10-06: usuwanie danych osobowych
z projektu przed wysłaniem), klucza API, hostingu z `api/` i — dla odpowiedzi prawnych — doradcy
z cytatami (E6-03). Bez AI asystent działa w całości (offline także, poza wyszukiwaniem w ewidencji).

**Środowisko:** ULDK i geoportal nie działają dziś w produkcji (Netlify bez `api/`,
`GEOPORTAL_WLACZONY = false`). Asystent nie może od nich zależeć: krok działki ma zawsze drogę „podaję
wymiary działki”, a błąd usługi (503, 404, offline) prowadzi do niej z komunikatem. Testy e2e używają
fikstur ULDK (`page.route('**/api/uldk**')`), żadnego żądania poza naszą domeną.

Ścieżka „od zera” (projekt przykładowy po pierwszym uruchomieniu, numer działki z ewidencji):
**działka → droga → plan miejscowy / WZ → 5 pytań kreatora domu (z `kreator-domu.json`, budżet
można pominąć) → wybór jednego z ≤ 3 układów → miejsce na działce (≤ 4 propozycje, podgląd na rzucie)
→ podsumowanie i „co dalej?”** — 10 ekranów z pytaniem, 4 operacje (działka, droga, plan, dom). Kroki,
których warunek jest już spełniony w projekcie (np. plan miejscowy ustawiony, droga wskazana), są
pomijane.

Poza etapem: wybór działki kliknięciem na mapie w małej skali (nowe zapytanie ULDK po punkcie i mapa
przeglądowa — po E11-08 i hostingu z `api/`), asystent wnętrz i mebli, prowadzenie przez plan budowy
dzień po dniu, rozpoznawanie mowy, odpowiedzi swobodnym tekstem bez AI, zapamiętywanie rozmowy
między urządzeniami (etap 10), zdarzenia analityki z przebiegu rozmowy.

Kolejność: **E12-00a ‖ E12-01a → E12-01b ‖ E12-01c → E12-03a ‖ E12-01d → E12-03b → E12-03c →
E12-04.** E12-02 — osobno, po bramce etapu 10 i decyzjach właściciela (osobny ADR). Równolegle (‖)
tylko rozłączne katalogi, najwyżej jedno zadanie z e2e w parze: 00a (`src/app`, e2e przeniesionych
sekcji) ‖ 01a (`src/asystent`, jednostkowe); 01b (`src/asystent`) ‖ 01c (`dane/scenariusze`) — bez e2e,
oba według formatu z 01a; 03a (`src/asystent`, jednostkowe) ‖ 01d (`src/app`, e2e). Zadania
`src/app` (00a, 01d, 03c) idą po kolei; `src/asystent` (01a, 01b, 03a) po kolei; `dane/scenariusze`
(01c, 03b) po kolei. Każdy wykonawca uruchamia tylko swoje spec; pełne `weryfikuj` + `e2e` raz na
paczkę zadań interfejsu (po 01d i w 04 po 03c), przy spokojnej maszynie. **Jedno `lazy` w `Rzut.tsx`
(`NakladkiRzutu`) zostaje jedyne** — asystent nie dodaje warstw rzutu (podgląd domu przez istniejącą
`WarstwaGotowca` i stan podglądu w `App`).

Warunki wstępne (prowadzący, przed E12-01a): bramka etapu 11 w dzienniku (jest); warstwa
`asystent: ['wspolne', 'geometria', 'projekt', 'reguly']` w `eslint.config.js`, `asystent` w `CZYSTE`,
importuje ją tylko `app` (bez `ui`, `widok2d`, `scena3d`); test
`tests/jednostkowe/architektura/warstwy.test.ts` obejmuje `asystent`; progi pokrycia per plik
`src/asystent/**` w `vitest.config.ts` (jak `src/wiedza/**`); katalogi `tests/jednostkowe/asystent/`,
`tests/wzorcowe/scenariusze-fikcyjne/`, `src/asystent/README.md`; `PowodMigawki` +=
`'przed-asystentem'` z etykietą „Przed asystentem” w Historii wersji (`src/zapis/autozapis.ts`,
`HistoriaWersji.tsx`, test etykiety — jak `przed-planem-z-mapy`); test budżetu (`start.test.ts`):
zakaz statycznego importu `@/asystent/*`, `@dane/scenariusze/*` (jest), `src/app/Asystent*.tsx`,
`src/app/asystentUi.ts`, `src/app/daneAsystenta.ts`, `src/app/PomocPanelu.tsx` z `index`;
w `.claude/agents/projektant-ux.md` zasady treści z ADR-046 (bez cyfr, kwot, twierdzeń prawnych,
pojęcia przez id słownika, przepisy przez `odwolania`).

- **E12-00 Przygotowanie** — zapas startu.
  - **E12-00a Zapas budżetu startowego** (`inzynier-interfejsu`; zależy od: —) — przeniesienie do
    leniwych kawałków kolejnych rzadkich fragmentów startu (kandydaci wskazani pomiarem kawałków po
    `npm run build`, nie z góry; bez dodawania i bez zmiany przycisków nagłówka). _Gotowe, gdy:_ JS
    startowy ≤ 486 471 B (odzysk ≥ 756 B względem 487 227 B, ≥ 800 B poniżej celu etapu 487 271 B;
    próg testu 520 kB bez zmian, wartość w dzienniku); e2e przeniesionych sekcji zielone bez zmian
    testów; czas startu 2D nie gorszy (`start-2d.spec.ts`); nagłówek na 1280 px w jednej linii
    (wysokość jak przed zmianą — asercja `boundingBox`); `scena3d-zrzuty` bez zmian wzorców.
- **E12-01 Kreator rozmowy bez AI** — panel z pytaniami i odpowiedziami do wyboru (scenariusz jako dane
  JSON): „masz numer działki?” → ULDK → „ile osób w domu?” → propozycja metrażu → … Każdy krok
  zmieniający projekt = jedna operacja (jedno „cofnij” na krok). Cel: od zera do domu na działce
  w ≤ 10 pytaniach (e2e).
  - **E12-01a Format scenariusza i sprawdzenie grafu** (`projektant-ux`; zależy od: warunki wstępne) —
    `src/asystent/scenariusz.ts` (schematy Zod wg ADR-046: `Scenariusz` — `id`, `wersja` (semver),
    `zweryfikowane: false`, `start`, `kroki: Krok[]` (**tablica**, nie rekord); `Krok` — `id`
    (`^[a-z0-9]+(-[a-z0-9]+)*$`), `rodzaj` ∈ `wybor` | `dzialka` | `droga` | `kreator-domu` | `uklad` |
    `ustawienie` | `koniec`, `tresc` ≤ 200 zn., `pomoc?` ≤ 400, `pojecia?` (≤ 5 id słownika),
    `odwolania?` (klucze `reguly/`), `poradnik?` (slug), `pomin?: Warunek[]`, `opcje?` (2–6:
    `id`, `etykieta` ≤ 80, `opis?` ≤ 200, `akcja?`, `nastepny?`), `nastepny?`; `Akcja` i `Warunek`
    — zamknięte wyliczenia z ADR-046), `src/asystent/warunki.ts` (`spelniony(warunek, projekt,
kontekst)` — czyste predykaty na projekcie: `jest-przykladem`, `ma-dzialke-z-ewidencji`,
    `ma-wlasna-granice`, `ma-droge`, `ma-plan-miejscowy`, `ma-dom`, `ma-pokoje`, `ma-plan-budowy`,
    `ma-kosztorys`, `ma-ostrzezenia-regul` (liczba z kontekstu, nie z wywołania silnika reguł)),
    `sprawdzScenariusz(s, { pytaniaKreatora }) → string[]` (reguły niewyrażalne w Zod: id unikalne,
    `start` i każde `nastepny` istnieją, brak cykli, każdy krok osiągalny ze `start`, z każdego kroku
    osiągalny `koniec`, `wybor` ma opcje, `kreator-domu` liczy się jako tyle pytań, ile ma kreator,
    **najdłuższa ścieżka ≤ 10 ekranów z pytaniem**); kroki i opcje przez `Map`, rekordy z danych przez
    `wartoscRekordu`; fikcyjne scenariusze `tests/wzorcowe/scenariusze-fikcyjne/` (poprawny
    i 12 błędnych). _Gotowe, gdy:_ poprawny przechodzi, każdy błędny odrzucony z oczekiwanym
    komunikatem: cykl, krok nieosiągalny, brak `koniec`, `nastepny` do nieistniejącego kroku, ścieżka
    11 pytań (także przez kreator z 6 pytaniami przy 5 pozostałych), `wybor` z 1 opcją, duplikat id,
    nieznana akcja, nieznany warunek, `tresc` 201 zn., id z wielką literą, krok `koniec` z opcjami;
    testy graniczne (`tresc` 200/201, `etykieta` 80/81, 6/7 opcji); długość najdłuższej ścieżki dla
    6 scenariuszy fikcyjnych = wzorzec `tests/wzorcowe/asystent.sciezki.json` ze skryptu
    `asystent-licz.py` (bez kodu aplikacji); predykaty na 8 projektach (demo, pusty, ULDK bez domu,
    dom bez planu, `kosztorys-dom`, `budowa-dom-pietrowy`, `geoportal-dzialka`, projekt
    z `constructor` jako id obiektu) = tabela ręczna w teście; id kroku `constructor`, `__proto__`,
    `toString` → brak kroku, nie wyjątek; pokrycie `src/asystent/**` w progach; `index` bez zmian.
  - **E12-01b Silnik rozmowy, akcje i propozycje operacji** (`projektant-ux`; zależy od: 01a) —
    `src/asystent/silnik.ts` (`krokStartowy(scenariusz, projekt)` — pierwszy krok ścieżki
    domyślnej, którego warunki `pomin` nie są spełnione; `nastepnyKrok(scenariusz, krokId, opcjaId,
projekt)` → id albo `koniec`, z pominięciem kroków spełnionych; `numerPytania` i `zostaloNajwyzej`
    dla napisu „Pytanie N — zostało najwyżej K”), `src/asystent/akcje.ts` (`operacjaAkcji(akcja,
projekt, parametry)` → `Wynik<Operacja | null>`: `dzialka-z-wymiarow` (szerokość × głębokość
    w mm całkowitych → `setBoundary` prostokąta z narożnikiem w 0,0; zakres wymiarów jako stała
    sprawdzająca dane wejściowe, nie próg prawny), `dzialka-z-ewidencji` (przekazany `setParcel`
    z wyszukiwania), przy `jest-przykladem` obie w `batch` z `removeObject` wszystkich obiektów
    przykładu (i `setLocalPlan(null)`, gdy przykład ma plan); `droga` → `setRoad(edge)`; `plan-mpzp` / `plan-wz` →
    `setLocalPlan({ kind, reference: '', buildingLines: [] })` tylko gdy planu nie ma; `bez-zmian`
    → `null`), `src/asystent/propozycja.ts` (`przygotujPropozycje(projekt, wejscie: unknown, { maks
= 200 })` → `Wynik<{ operacja, zmiany: OpisZmian }>`: parsowanie `OperacjaSchemat`, ≤ `maks`
    podoperacji, kilka → jeden `batch`, próba `zastosuj` na kopii, `OpisZmian` = dodane / usunięte /
    zmienione obiekty (id, typ), zmiana działki, drogi, planu — do pokazania „co się zmieni”).
    _Gotowe, gdy:_ ścieżki 6 scenariuszy fikcyjnych dla zadanych odpowiedzi i 8 projektów (01a) =
    wzorzec `asystent.sciezki.json` (te same przypadki, skrypt liczy przejścia i pominięcia);
    `dzialka-z-wymiarow` 20 800 × 48 100 → granica dokładnie `[[0,0],[20800,0],[20800,48100],
[0,48100]]`, wymiary niecałkowite, ujemne, `NaN` i poza zakresem → błąd `Wynik`; na demo jedna
    operacja `batch` usuwa wszystkie obiekty przykładu i po `zastosuj` projekt ma 0 obiektów;
    poza demo żadna akcja nie usuwa obiektów (właściwość na projektach wzorcowych); `plan-*` przy
    istniejącym planie → `null` (wskaźniki zostają); `przygotujPropozycje`: nieznany typ, 1,5 mm,
    `NaN`, nieistniejące id, `batch` ponad limit, klucze `__proto__` / `constructor` → błąd z opisem,
    projekt wejściowy nienaruszony (głęboko zamrożony w teście); test właściwości (fast-check):
    dla dowolnego JSON nigdy wyjątek, a sukces ⇔ `zastosuj` daje ten sam projekt; `OpisZmian` dla
    5 przypadków = wzorzec ręczny; `index` bez zmian.
  - **E12-01c Treść scenariusza** (`projektant-ux`; zależy od: 01a; równolegle z 01b) —
    `dane/scenariusze/asystent.json`: kroki `dzialka` (numer z ewidencji albo wymiary; przy
    przykładzie tekst „przykładowe obiekty zostaną usunięte — Cofnij je przywróci”), `droga`
    („z której strony jest droga lub wjazd?”, odpowiedzi z boków działki opisanych kierunkiem
    i długością, „nie wiem — pomiń”), `plan` (plan miejscowy / warunki zabudowy / nie wiem, pojęcia
    `mpzp`, `wz`, poradnik `dzialka-i-formalnosci`), `dom` (`kreator-domu`, pytania z
    `kreator-domu.json` — bez kopii), `uklad`, `ustawienie`, `koniec`; język prosty, każde pojęcie
    fachowe jako id słownika. _Gotowe, gdy:_ plik przechodzi schemat i `sprawdzScenariusz` z
    prawdziwym kreatorem; najdłuższa ścieżka ≤ 10 ekranów z pytaniem i ścieżka „od zera” = 10
    (wzorzec ze skryptu `asystent-licz.py` na prawdziwych plikach); **test treści**
    (`tests/jednostkowe/asystent/tresc.test.ts`): reguły treści z `src/wiedza` (`bledyOpisu` — bez
    „zł”, „§”, „art.”, „Dz. U.”, HTML, odnośników markdown, nazw firm) i dodatkowo **brak cyfr**
    w tekstach (wyjątki: „2D”, „3D”); `pojecia` ∈ `slownik.json`, `poradnik` ∈ indeks ze statusem
    widocznym, `odwolania` rozwiązywalne jak w E19-01b; plik ≤ 16 kB; recenzja: `straznik-przepisow`
    — brak twierdzeń prawnych i liczb z pamięci; `recenzent` — zrozumiałość dla laika (lista
    zastrzeżeń w raporcie).
  - **E12-01d Panel asystenta w interfejsie** (`inzynier-interfejsu`; zależy od: 01b, 01c, 00a,
    warunki wstępne) — `src/app/Asystent.tsx` (leniwy panel niemodalny na górze kolumny paneli:
    `section aria-label="Asystent"`, nagłówek pytania `h2` z `tabIndex=-1` i fokusem po każdym
    przejściu, „Pytanie N — zostało najwyżej K” w `aria-live`, „Wstecz”, „Zamknij”, „Co się zmieni”
    z `OpisZmian` przy krokach zmieniających projekt), `AsystentKrok*.tsx`, `src/app/asystentUi.ts`
    (stan rozmowy w widoku; wznowienie po zamknięciu z `krokStartowy`), `src/app/daneAsystenta.ts`
    (leniwe wczytanie, scenariusz wstrzykiwany w buildzie e2e jak cennik), `src/app/asystentFlaga.ts`
    (`ASYSTENT_WLACZONY`, nadpisanie z `window` jak `gotowceFlaga.ts`). Ponowne użycie bez kopii:
    wyszukiwanie działki (`ZnajdzDzialke` / `importujDzialke`), pytania kreatora (`kreatorUi.ts`,
    wspólny komponent pytania wydzielony z `Kreator.tsx` bez zmiany jego zachowania), `dobierzUklady`,
    `KartaUkladu` (pełny opis i „wymaga sprawdzenia przepisów”), `propozycjeUstawienia` z podglądem
    przez istniejący stan podglądu gotowca (`WarstwaGotowca`), `wstawGotowiec` (migawka
    `przed-gotowcem`, „Zastąp dom”, „Wstaw mimo kolizji” z potwierdzeniem), `Pojecie`, odnośnik do
    poradnika. Przed pierwszą zmianą w sesji `utworzMigawke('przed-asystentem')` (błąd migawki —
    pytanie jak w `importDzialki.ts`). Wejście: przycisk „Asystent — krok po kroku” w istniejącej
    karcie z „Gotowe układy” (sekcja widoczna, gdy włączony asystent albo gotowce; region „Na start”)
    — jedyny dodatek do startu, ≤ 0,3 kB; bez przycisku w nagłówku, bez otwierania samoczynnie.
    _Gotowe, gdy:_ e2e (desktop + telefon, fikstury ULDK, prawdziwy scenariusz): pierwsze
    uruchomienie → „Asystent” → numer działki → droga → plan → 5 pytań kreatora (budżet pominięty)
    → wybór układu → miejsce → „Wstaw” → podsumowanie: **≤ 10 ekranów z pytaniem** (licznik
    w teście = napis), dom wewnątrz działki z ewidencji, droga i plan ustawione, w historii dokładnie
    4 nowe operacje, 4 × Cofnij → projekt równy przykładowi (`toEqual`), migawka „Przed asystentem”
    w Historii wersji; ścieżka „podaję wymiary” (20 × 30 m) → granica 20 000 × 30 000 mm; ULDK 503
    i offline → komunikat i przejście do wymiarów, rysowanie i edycja działają; „Wstecz” nie zmienia
    projektu, ponowna odpowiedź = jedna nowa operacja (jedno Cofnij); zamknięcie i ponowne otwarcie
    → krok z `krokStartowy`; projekt z planem miejscowym → krok planu pominięty; działka za mała
    na każdy układ → komunikat „żaden układ nie mieści się na działce” z „Wstecz” i „Gotowe
    układy”; `ASYSTENT_WLACZONY = false` → brak wejścia; Tab po panelu w kolejności czytania,
    potwierdzenia przez `useOknoModalne` (Tab nie wychodzi, Esc zamyka, fokus wraca); cele ≥ 44 px
    (`boundingBox` na telefonie), fokus pola przed `fill`; kontrast AA w obu motywach; nagłówek na
    1280 px w jednej linii; `kreator-domu.spec.ts` i `gotowe-uklady.spec.ts` zielone bez zmian;
    `scena3d-zrzuty` bez zmian wzorców; JS startowy ≤ 487 271 B.
- **E12-02 Asystent AI (opcjonalnie)** — Claude przez nasz serwer (klucz tylko w env), odpowiada
  z kontekstem projektu, **proponuje operacje**, które użytkownik zatwierdza (AI nie zmienia projektu
  samo). Odpowiedzi prawne tylko z podstawą (etap 6). **Poza bramką etapu 12 — zależy od etapu 10**
  (`inzynier-serwera`, `inzynier-backendu`, `inzynier-interfejsu`; zależy od: bramka etapu 10, E10-06,
  decyzja właściciela — klucz API z limitem kosztów, hosting z `api/`; E12-01b). Rozpisanie po bramce
  etapu 10 osobnym ADR; ramy z ADR-046: `api/asystent` z kluczem w zmiennej środowiskowej, tylko dla
  zalogowanych, limit zapytań i kosztu na użytkownika i łączny (dzienny, miesięczny), projekt wysyłany
  po usunięciu danych osobowych (kontakty wykonawców, notatnik, zdjęcia — jak plik „do udostępnienia”
  z E10-06), treść projektu jako dane, nie polecenia; odpowiedź modelu = tekst + lista operacji
  przechodząca **`przygotujPropozycje`** z E12-01b, pokazana jako „Co się zmieni” i stosowana dopiero
  po „Zatwierdź” jedną operacją (jedno Cofnij, migawka); pytania prawne bez doradcy E6-03 — odmowa
  z odesłaniem do panelu „Zgodność z przepisami” i poradników. _Gotowe, gdy:_ propozycje przechodzą
  walidację schematu, a niepoprawne są odrzucane z komunikatem; żadna operacja bez zatwierdzenia
  (test); koszt rozmowy liczony i ograniczony (test limitu na użytkownika i łącznego); przegląd
  bezpieczeństwa (`recenzent`: klucz, wstrzyknięcia poleceń, dane osobowe, limity).
- **E12-03 Podpowiedzi kontekstowe** — „co dalej?” na każdym ekranie, wyjaśnienia pojęć (słownik
  budowlany — `Pojecie` z E19-02c). Cel: każdy panel ma pomoc w ≤ 1 kliknięciu.
  - **E12-03a Logika „co dalej?” i format pomocy** (`projektant-ux`; zależy od: 01b) —
    `src/asystent/pomoc.ts` (`PANELE` — zamknięta lista id paneli ustalona spisem regionów
    `aria-label` w `src/app` przy starcie zadania (≈ 18: działka, paleta, schowek, na start, wymiary,
    lista obiektów, plan miejscowy, podkład i geoportal, zgodność, procedury, kondygnacje,
    pomieszczenia, obiekt, plan budowy, notatnik, kosztorys, eksport PDF, historia wersji, widok 3D);
    schemat `PomocPaneli` — `{ panel, tytul ≤ 60, krotko ≤ 300, jak?: string[] ≤ 4 × 160, pojecia?,
poradnik?, odwolania? }[]`; `pomocPanelu(dane, id)` przez `Map`), `src/asystent/coDalej.ts`
    (schemat `WskazowkiCoDalej` — `{ id, gdy: Warunek[], niegdy?: Warunek[], tekst ≤ 160, cel:
{ rodzaj: 'panel', panel } | { rodzaj: 'poradnik', slug } | { rodzaj: 'asystent' }, priorytet }[]`;
    `coDalej(projekt, wskazowki, kontekst, limit = 3)` — warunki z `warunki.ts`, kolejność:
    priorytet, potem id; deterministyczne), fikcyjne dane testowe. _Gotowe, gdy:_ wskazówki dla
    8 projektów z 01a (z kontekstem ostrzeżeń 0 i > 0) = wzorzec `tests/wzorcowe/asystent.co-dalej.json`
    ze skryptu `co-dalej-licz.py` (bez kodu aplikacji, predykaty liczone na JSON projektu); wynik
    ≤ `limit`, bez powtórzeń; `pomocPanelu` i cel z panelem `constructor`, `__proto__`, `toString` →
    `null` / błąd schematu; panel spoza `PANELE` odrzucony; czas `coDalej` na projekcie
    z 1 000 obiektami — próg ≥ 2× pomiaru pod pokryciem (rozgrzewka 3, najlepszy z 15, budowa
    projektu poza pomiarem; wartość w dzienniku); `index` bez zmian.
  - **E12-03b Treść pomocy paneli i wskazówek** (`projektant-ux`; zależy od: 03a, 01c) —
    `dane/scenariusze/pomoc-paneli.json` (wpis dla każdego panelu z `PANELE`: co tu zrobisz, jak
    w ≤ 4 krokach, pojęcia, poradnik) i `dane/scenariusze/co-dalej.json` (≥ 12 wskazówek od „wskaż
    swoją działkę” po „sprawdź koszt w kosztorysie” i „przeczytaj poradnik etapu”). _Gotowe, gdy:_
    oba pliki przechodzą schemat; każdy panel z `PANELE` ma dokładnie jeden wpis, bez nadmiarowych;
    test treści jak 01c (reguły z `src/wiedza`, bez cyfr); `pojecia` ∈ słownik, `poradnik` ∈ indeks
    ze statusem widocznym, `odwolania` rozwiązywalne; każdy `cel.panel` ∈ `PANELE`; dla każdego
    z 8 projektów z 03a co najmniej jedna wskazówka (test); łącznie ≤ 24 kB; recenzja jak 01c.
  - **E12-03c Pomoc w panelach** (`inzynier-interfejsu`; zależy od: 03b, 01d) — `src/app/PomocPanelu.tsx`
    (leniwa treść: tytuł, „co tu zrobisz”, kroki, `Pojecie`, „Więcej w poradniku”, przepisy
    z `odwolania` jak w oknie poradników, sekcja „Co dalej?” z ≤ 3 wskazówkami z `coDalej` i
    przyciskami: panel — rozwinięcie i fokus nagłówka panelu, poradnik — okno poradników, asystent
    — panel asystenta) i mały statyczny przycisk „Pomoc: <tytuł>” (`aria-expanded`, `aria-controls`,
    region obok, Esc i drugi klik zamykają, fokus zostaje na przycisku — jak `Podpowiedz`)
    w nagłówku każdego panelu z `PANELE`; w panelach startowych (działka, paleta, schowek, na start)
    tylko przycisk z leniwą treścią — dodatek do startu ≤ 0,45 kB; w panelach leniwych bez bajtów
    startu. „Co dalej?” także na ekranie podsumowania asystenta. _Gotowe, gdy:_ test jednostkowy
    przycisku (jsdom: otwórz / zamknij klawiaturą i klikiem, role, Esc); e2e (desktop + telefon) na
    wzorcu z widocznymi wszystkimi panelami (`kosztorys-dom` z planem budowy): **każdy panel
    z `PANELE` widoczny na ekranie ma przycisk pomocy, a jedno kliknięcie pokazuje `krotko` z danych
    (`toHaveText`)**; „Co dalej?” pokazuje wskazówki = wzorzec 03a dla tego projektu, każda prowadzi
    do celu (fokus na nagłówku panelu / okno poradnika / asystent); Esc zamyka, fokus wraca; brak
    operacji w historii po otwieraniu pomocy; offline po instalacji SW pomoc działa; cele ≥ 44 px,
    kontrast AA; nagłówek na 1280 px w jednej linii; `POMOC_WLACZONA = false` (`asystentFlaga.ts`)
    → brak przycisków; JS startowy ≤ 487 271 B.
- **E12-04 Test akceptacyjny etapu** (`tester`; zależy od: 00a…03c, bez 02) — wzorzec `asystent-od-zera`
  (przykład po starcie + działka z fikstury ULDK + odpowiedzi) i oczekiwane ze skryptu
  `asystent-od-zera-licz.py` (bez kodu aplikacji): lista ekranów i ich liczba, operacje (rodzaj
  i kolejność), granica, bok drogi, rodzaj planu, układy spełniające kryteria z `katalog.json`
  (wybrany jest wśród nich i mieści się w działce), wskazówki „co dalej?” po zakończeniu.
  _Gotowe (etap), gdy:_ test jednostkowy przebiegu silnika na wzorcu = oczekiwane; e2e desktop +
  telefon: start → asystent ≤ 10 pytań → dom na działce → 4 × Cofnij i 4 × Ponów → podsumowanie →
  „Co dalej?” → plan budowy → pomoc panelu → poradnik → zapis i odczyt pliku (schemat 16, plik bez
  stanu rozmowy) → offline (asystent z wymiarami działki, pomoc) → ULDK 503 → wyłączniki; żadnego
  żądania poza naszą domeną; JS startowy ≤ 487 271 B; pełne `weryfikuj` + `e2e` zielone przy
  spokojnej maszynie; recenzja etapu na Opus (+ `straznik-przepisow`: brak liczb i twierdzeń
  prawnych w `dane/scenariusze`; `recenzent`: prostota języka, dostępność, jedno Cofnij na krok).
  Test z 2–3 osobami bez doświadczenia (czas i liczba pytań) — pozycja 🟡 dla właściciela.

Ryzyka etapu: ULDK i geoportal niedostępne w produkcji (Netlify bez `api/`) — ścieżka „wymiary
działki” zawsze dostępna; dwie drogi do tego samego (kreator w „Gotowych układach” i asystent) —
wspólny komponent pytania i te same dane, e2e kreatora bez zmian; liczba pytań rośnie po zmianie
`kreator-domu.json` — test grafu na prawdziwych danych pilnuje ≤ 10; usuwanie przykładu przy
przekształconym przez użytkownika projekcie demo — migawka, opis w kroku, jedno Cofnij; plan
miejscowy z pustym numerem uchwały w formularzu i PDF (sprawdzić w 01d, ewentualnie napis „do
uzupełnienia z wypisu”); zmiana projektu poza asystentem w trakcie rozmowy (Cofnij w nagłówku,
edycja) — kroki liczone od nowa z projektu, bez cofania za użytkownika; na telefonie panel
asystenta zasłania rzut przy ustawianiu domu — przycisk „Pokaż na rzucie”; budżet startu (zapas
44 B bez E12-00a; dwa dodatki: wejście i przyciski pomocy); pomoc w ~18 panelach to dużo tekstu
do utrzymania — dane z testem kompletności; język dla laika oceniany przez agentów — test
z ludźmi u właściciela; AI (E12-02) — koszty, wstrzyknięcia poleceń i dane osobowe, dlatego dopiero
po etapie 10. Decyzje właściciela (rekomendacje jako decyzje tymczasowe prowadzącego w ADR-046):
asystent jako panel niemodalny, a nie okno (rekomendacja: tak); wejście w karcie „Na start” obok
„Gotowe układy”, bez przycisku w nagłówku i bez samoczynnego otwierania (rekomendacja: tak);
przykład usuwany w kroku działki z jednym Cofnij (rekomendacja: tak); krok planu ustawia tylko
rodzaj (MPZP / WZ) bez numeru i wskaźników — „wpisz z wypisu” (rekomendacja: tak); stan rozmowy
niezapisywany, wznowienie z projektu (rekomendacja: tak); nazwa „Asystent — krok po kroku”
(rekomendacja: tak); E12-02 po etapie 10, kluczu API i z odmową odpowiedzi prawnych do czasu E6-03
(rekomendacja: tak).

## Etap 13 — Kondygnacje i pomieszczenia (agenci: `inzynier-geometrii`, `inzynier-wnetrz`)

Decyzje: **ADR-039** (schemat 13 jednym podbiciem, poziomy wyliczane, pomieszczenia pochodne
z nadpisaniami po punkcie `at`, schody w kondygnacji, 2h+s jako ergonomia — nie przepis).
Bramka etapu 9 zamknięta z pozycjami 🟡 (dziennik 2026-11-03).

Kolejność: **E13-01a → E13-01b → E13-02a → E13-02b → E13-01c → E13-01d → E13-02c → E13-03a →
E13-03b → E13-03c → E13-01e → E13-03d → E13-04a → E13-04b → E13-04c → E13-02d → E13-05.**
Równolegle wolno tylko zadania na rozłącznych katalogach i bez zależności (np. E13-02b ‖ E13-01c
po E13-02a; E13-04a ‖ E13-03c). E13-02e — po decyzji właściciela.

Warunki wstępne (prowadzący, przed E13-02a): warstwa `wnetrza` w `eslint.config.js`, alias
`@dane` → `dane/` (vite, vitest, tsconfig), `dane/wnetrza/` na liście `inzynier-wnetrz`.

- **E13-01 Kondygnacje** — parter, piętro, poddasze, piwnica; wysokości, strop; przełączanie
  piętra w 2D, przekrój w 3D. Schemat + migracja (dom bez kondygnacji = parter).
  - **E13-01a Schemat 13 i migracja** (`inzynier-geometrii`; zależy od: —) — wszystkie pola
    ADR-039 (`wallThickness`, `floors` z `rooms`/`stairs`, `opening.floor`/`hinge`/`swing`,
    `partition.floor`, `door.hinge`/`swing`) z walidacją (unikalne id kondygnacji w projekcie,
    jedna `ground`, kolejność rodzajów, schody nie na najwyższej, `split` < `risers`, otwór ≤
    `height` domu z poziomem, nachodzenie per kondygnacja, `partition.floor` istnieje); migracja
    12 → 13 z historią; wzorzec `stary-format-v12-dzialowe`. _Gotowe, gdy:_ wzorzec v12 migruje
    do ręcznie przeliczonego `.oczekiwane.json`; wszystkie wzorce przechodzą schemat 13; dom po
    migracji daje w 2D i 3D identyczny wynik (zrzuty e2e bez zmian); test właściwości: dowolny
    poprawny projekt v12 → poprawny v13; pokrycie `schemat.ts`, `migracje.ts` bez spadku.
  - **E13-01b Operacje i poziomy** (`inzynier-geometrii`; zależy od: 01a) — `setFloor`,
    `removeFloor` (kaskada), `setPartitionFloor`, `setStairs`, `removeStairs`, `setRoom`,
    `removeRoom`, zmiany `setOpening`/`setDoor`/`setAttributes`; `src/projekt/kondygnacje.ts`
    (`poziomKondygnacji`, `kondygnacjaSciany`, `zgodnoscWysokosci`); schowek z nowymi id
    kondygnacji; `setOutline` przenosi otwory z zachowaniem `floor`. _Gotowe, gdy:_ każda
    operacja ma test wykonania, odrzucenia i cofnięcia; poziomy wzorca 3-kondygnacyjnego
    (piwnica, parter, piętro) zgodne z ręcznym wyliczeniem co do mm; `removeFloor` + cofnij
    przywraca projekt identyczny (`toEqual`); wklejenie domu nie tworzy powtórzonych id.
  - **E13-01c Przełącznik kondygnacji w 2D** (`inzynier-widoku-2d`; zależy od: 01b) — aktywna
    kondygnacja w stanie widoku, filtr otworów / ścian działowych / schodów, kondygnacja niżej jako
    blady podkład, nowe elementy na aktywnej. _Gotowe, gdy:_ e2e (desktop + telefon): dodaj piętro
    → przełącz → narysuj ścianę działową → na parterze jej nie widać, po przełączeniu wraca;
    okno dodane na piętrze ma `floor` piętra (odczyt projektu w teście).
  - **E13-01d Panel kondygnacji** (`inzynier-interfejsu`; zależy od: 01b) — lista kondygnacji domu:
    dodaj (parter/piętro/poddasze/piwnica), nazwa, wysokość w świetle, strop, usuń z potwierdzeniem
    (liczba usuwanych elementów); dodanie piętra = `batch` z `setHeight`; ostrzeżenie zgodności
    wysokości z przyciskiem poprawki; stała `KONDYGNACJE_WLACZONE`. _Gotowe, gdy:_ e2e: dom
    parterowy → piętrowy jednym „Dodaj piętro”, jedno „cofnij” przywraca stan; ostrzeżenie pojawia
    się i znika po poprawce; panel osiągalny klawiaturą (role i etykiety).
  - **E13-01e Kondygnacje w 3D** (`inzynier-3d`; zależy od: 01b, 02a) — stropy (obrys
    wewnętrzny, grubość `slab`), ściany działowe i otwory na poziomie, „Pokaż do kondygnacji”
    (przebudowa ścian zewnętrznych, ukrycie dachu i wyższych), spacer na wybranej kondygnacji;
    `wallThickness` zamiast `GRUBOSC_SCIANY.house`; pole `kondygnacje` w `jakosc.ts`.
    _Gotowe, gdy:_ obwiednia stropu piętra na wzorcu zgodna ±1 mm z poziomem z `kondygnacje.ts`;
    e2e: „Pokaż do: Parter” ukrywa piętro i dach (licznik siatek w haku `__scena`); wywołania
    rysowania w budżecie (test); zrzut wzorca parterowego bez zmian.
- **E13-02 Pomieszczenia** — automatyczne wykrywanie pokoi ze ścian zewnętrznych i działowych,
  nazwy, metraż (powierzchnia użytkowa wg normy — do weryfikacji), funkcja pokoju.
  - **E13-02a Geometria wspólna** (`inzynier-geometrii`; zależy od: 01b) — w `src/geometria`:
    offset wielokąta do wnętrza i różnica wielokątów (Clipper, mm całkowite), przeniesienie
    `liniaWewnetrzna` ze sceny, przekształcenie działka ↔ układ lokalny domu z zaokrągleniem.
    _Gotowe, gdy:_ testy właściwości (fast-check): pole różnicy ≤ pole wejścia, wynik w mm
    całkowitych, obrys „L” i obrócony o 45° bez szczelin; scena 3D po przeniesieniu bez zmian.
  - **E13-02b Wykrywanie pomieszczeń** (`inzynier-wnetrz`; zależy od: 02a) —
    `src/wnetrza/pomieszczenia.ts`: `pomieszczeniaKondygnacji(projekt, domId, floorId)` → lista
    `{ klucz, wielokat, otwory, poleMm2, nadpisanie?, nazwa }` + osierocone nadpisania; pamięć
    podręczna per (dom, kondygnacja, wersja projektu). _Gotowe, gdy:_ 4 wzorce z metrażem
    policzonym ręcznie (prostokąt bez ścian; prostokąt z 3 pokojami; „L” z korytarzem; ściana
    pod kątem i pokój w pokoju) zgodne co do mm²; przesunięcie ściany o 100 mm zachowuje nazwy;
    nadpisanie w ścianie → osierocone; 50 ścian działowych < 50 ms (test czasu).
  - **E13-02c Pomieszczenia w 2D i panel** (`inzynier-widoku-2d` rysunek, `inzynier-interfejsu`
    panel; zależy od: 02b, 01c) — wypełnienie wg funkcji, etykieta „nazwa + m²”, zaznaczanie,
    panel: nazwa, funkcja, lista osieroconych (przypnij / usuń), tabela metraży kondygnacji
    z „powierzchnia użytkowa — orientacyjnie, PN-ISO 9836 do weryfikacji”. _Gotowe, gdy:_ e2e:
    podział domu ścianą → dwa pokoje z metrażem z wzorca; nazwa nadana w panelu przetrwa
    przesunięcie ściany; cofnij usuwa nadpisanie; kontrast etykiet AA w obu motywach.
  - **E13-02d Rzut kondygnacji w PDF** (`inzynier-widoku-2d`; zależy od: 02c, 03c) — strona na
    kondygnację (aktywna albo wszystkie), pomieszczenia, schody, tabela metraży z dopiskiem
    o normie. _Gotowe, gdy:_ PDF wzorca piętrowego ma 2 strony rzutów w skali (test jak E5-01:
    odcinek 10 m = wymiar w punktach ±0,5 pt); tabela = wynik `pomieszczeniaKondygnacji`.
  - **E13-02e Intensywność z kondygnacjami** (`inzynier-regul`; zależy od: 01b + **decyzja
    właściciela**) — powierzchnia całkowita = suma rzutów kondygnacji nadziemnych zamiast
    „× 1”; uproszczenie i „do weryfikacji” w komunikacie. _Gotowe, gdy:_ wzorzec piętrowy daje
    2 × rzut; wzorce parterowe bez zmian wyniku.
- **E13-03 Stolarka i schody** — drzwi wewnętrzne z kierunkiem otwierania, okna na piętrze,
  schody (proste, L, zabiegowe) z kontrolą wymiarów stopni (wzór 2h+s).
  - **E13-03a Kierunek otwierania drzwi** (`inzynier-widoku-2d` rysunek, `inzynier-interfejsu`
    panel; zależy od: 01b) — łuk skrzydła w 2D dla drzwi działowych i zewnętrznych, przełączniki
    „zawiasy lewa/prawa”, „do środka/na zewnątrz”. _Gotowe, gdy:_ e2e: zmiana kierunku zmienia
    łuk (odczyt geometrii z haka testowego) i jest jedną operacją; drzwi bez `hinge` rysowane jak
    dotąd (zrzut bez zmian).
  - **E13-03b Geometria i ergonomia schodów** (`inzynier-wnetrz`; zależy od: 01b) —
    `src/wnetrza/schody.ts`: rzut stopni (proste, L ze spocznikiem, zabiegowe), linia ruchu,
    otwór w stropie, h i s; `dane/wnetrza/ergonomia-schodow.json` (2h+s 600–650 mm, „ergonomia —
    nie przepis”, źródło); ostrzeżenia: 2h+s poza zakresem, schody poza wnętrzem domu, otwór
    w stropie koliduje ze ścianą działową wyżej. _Gotowe, gdy:_ dla 3 wzorców (proste 16 ×
    175/280, L 8+8, zabiegowe) liczba i wymiary stopni zgodne z ręcznym rysunkiem ±1 mm; test
    graniczny 2h+s (599/600/650/651 po przeliczeniu całkowitym); komunikat nie zawiera słowa
    „przepis” bez „nie”.
  - **E13-03c Schody w 2D i panel** (`inzynier-widoku-2d`, `inzynier-interfejsu`; zależy od: 03b,
    01c) — wstawianie z palety na aktywnej kondygnacji, przesuwanie/obrót, panel (rodzaj, szerokość,
    podniesienia, stopień, zakręt), wskazówka 2h+s z etykietą „wskazówka ergonomiczna — nie
    przepis”, otwór na kondygnacji wyżej. _Gotowe, gdy:_ e2e: schody proste na parterze → na
    piętrze widoczny otwór; zmiana liczby podniesień przełącza wskazówkę; jedno „cofnij” na zmianę.
  - **E13-03d Schody i stolarka w 3D** (`inzynier-3d`; zależy od: 03b, 01e) — bryła stopni,
    spocznik, otwór w stropie, skrzydła drzwi wg `hinge`/`swing` (otwarte 90°, przechodnie w
    spacerze), schody jako przeszkoda. _Gotowe, gdy:_ obwiednia schodów wzorca ±1 mm; otwór
    stropu = rzut schodów; e2e spaceru: drzwi przechodnie, schody blokują; budżet wywołań.
- **E13-04 Podłogi, sufity, ściany** — wykończenie per pomieszczenie (materiał, kolor) widoczne
  w 3D i liczone w przedmiarze (etap 17).
  - **E13-04a Katalog wykończeń** (`inzynier-wnetrz`; zależy od: 02b) —
    `dane/wnetrza/wykonczenia.json` (id, nazwa, powierzchnia `floor`/`wall`/`ceiling`, rodzaj PBR
    z E9-01, kolor domyślny) ze schematem Zod; ~15 pozycji (panele, deska, płytki, wylewka, farba,
    tynk, płyta g-k…). _Gotowe, gdy:_ test schematu danych; każdy rodzaj PBR istnieje w scenie;
    brak nazw producentów.
  - **E13-04b Powierzchnie do przedmiaru** (`inzynier-wnetrz`; zależy od: 02b, 03b) —
    `src/wnetrza/powierzchnie.ts`: per pomieszczenie posadzka, sufit (mm², bez otworu schodów),
    ściany (obwód × wysokość w świetle − otwory) z materiałem. _Gotowe, gdy:_ wzorzec piętrowy
    zgodny z ręcznym przedmiarem co do mm²; wynik w liczbach całkowitych.
  - **E13-04c Wykończenia w panelu i w 3D** (`inzynier-interfejsu` panel, `grafik-3d` materiały;
    zależy od: 04a, 04b, 01e) — wybór materiału i koloru posadzki/ścian/sufitu w panelu
    pomieszczenia (`setRoom`), posadzki i sufity per pokój, okładzina ścian od wnętrza, wyłącznik
    w `jakosc.ts`. _Gotowe, gdy:_ e2e: zmiana koloru podłogi widoczna w 3D (próbka piksela) jedną
    operacją; nieznany materiał → wygląd domyślny z ostrzeżeniem; budżet wywołań i JS startowy bez
    zmian.
- **E13-05 Test akceptacyjny etapu** (`tester`; zależy od: wszystkie powyżej) — wzorzec
  `dom-pietrowy-pokoje-schody` (parter 4 pokoje, piętro 4 pokoje, schody L) z ręcznym
  `.oczekiwane.json` (metraże, poziomy, stopnie, przedmiar), e2e na desktopie i telefonie.
  _Gotowe (etap), gdy:_ dom dwukondygnacyjny z pokojami i schodami w 2D/3D, metraże zgodne
  z ręcznym wyliczeniem na wzorcach; pełne `weryfikuj` + `e2e` zielone; recenzja etapu.

Ryzyka etapu: szczeliny Clippera przy ścianach pod kątem; migracja historii (wzór `z6na7`);
spacer między kondygnacjami poza etapem; poddasze bez redukcji pod skosami do czasu weryfikacji
PN-ISO 9836. Decyzje właściciela: intensywność z kondygnacjami (E13-02e); czy ±0,00 parteru ma
być nad terenem już teraz (dziś = teren, zmiana z NMT w E11-02); kto i kiedy weryfikuje PN-ISO 9836
(norma płatna — nie mamy tekstu).

## Etap 14 — Kreator domu i gotowce (agenci: `inzynier-wnetrz`, `projektant-ux`)

Decyzje: **ADR-043** (gotowce jako pliki projektu `dane/gotowce/uklady/<id>.planer.json`
w bieżącym schemacie + opis w `dane/gotowce/katalog.json`; **bez zmiany schematu** — wstawienie
to jeden `batch` z `addObject` (i `removeObject` przy „Zastąp dom”) po obowiązkowej migawce
`przed-gotowcem`; odbicie, obrót i przesunięcie grupy w `src/projekt/przeksztalcenia.ts`; ocena
ustawienia, propozycje i dobór w kreatorze w nowej czystej warstwie `src/gotowce`; pytania kreatora
jako dane `dane/scenariusze/`; tylko własne, proste układy opisane jako przykładowe; wszystko leniwie
— JS startowy zero netto). Bramka etapu 13 zamknięta (dziennik 2026-11-03); etap rusza po wpisie
bramki etapu 17 w dzienniku (kolejność 17 → 14). Poza etapem: generator układu z parametrów
(„generowanie bryły” algorytmem — osobny ADR), podgląd 3D przed wstawieniem, umeblowanie gotowca,
„Nowy projekt z gotowca” (z pulpitem w etapie 10). Kupiony projekt — jak dotąd podkład obrazu (E8-02).

Kolejność: **E14-00a ‖ E14-01a ‖ E14-02a → E14-00b ‖ E14-01b ‖ E14-02b → E14-02c ‖ E14-01c ‖
E14-03a → E14-02d ‖ E14-03b → E14-03c → E14-04.** Równolegle (‖) tylko rozłączne katalogi, najwyżej
jedno zadanie z e2e w parze: 00a (`src/app`, e2e budżetu) ‖ 01a (`src/gotowce/katalog.ts`,
`dane/gotowce/katalog.json`, 3 pierwsze układy) ‖ 02a (`src/projekt`); 00b (`src/wnetrza`, wzorce
przedmiaru i kosztorysu — e2e kosztorysu) ‖ 01b (`dane/gotowce/uklady`) ‖ 02b
(`src/gotowce/dopasowanie.ts`) — bez e2e; 02c (`src/widok2d`, tylko testy jednostkowe) ‖ 01c
(`dane/gotowce`) ‖ 03a (`src/gotowce/kreator.ts`); 02d (`src/app`, e2e) ‖ 03b (`dane/scenariusze`).
Zadania `src/app` (00a, 02d, 03c) idą po kolei. Każdy wykonawca uruchamia tylko swoje spec; pełne
`weryfikuj` + `e2e` raz na paczkę zadań interfejsu (po 02d i po 03c), przy spokojnej maszynie.

Warunki wstępne (prowadzący, przed E14-01a): warstwa `gotowce: ['wspolne', 'geometria', 'projekt',
'zapis', 'reguly', 'wnetrza']` w `eslint.config.js`, `gotowce` w `CZYSTE` i na listach `ui`, `widok2d`,
`app`, bez `scena3d`; test `tests/jednostkowe/architektura/warstwy.test.ts` obejmuje `gotowce`; progi
pokrycia per plik `src/gotowce/**` w `vitest.config.ts` (jak `src/koszty/**`); katalogi
`tests/jednostkowe/gotowce/`, `dane/gotowce/uklady/`, `dane/scenariusze/`; `src/gotowce/README.md`;
`src/gotowce/` na liście `inzynier-wnetrz` (`.claude/agents/inzynier-wnetrz.md`); test budżetu
(`start.test.ts`): zakaz statycznego importu `@/gotowce/*`, `@/projekt/przeksztalcenia`,
`@dane/gotowce/*`, `@dane/scenariusze/*` z `index`. Przed E14-02d: `PowodMigawki` = `'przed-gotowcem'`
(`src/zapis/autozapis.ts`) z etykietą „przed wstawieniem gotowca” w `HistoriaWersji.tsx`.

- **E14-00 Przygotowanie** — budżet startu i dług z etapu 13 dotyczący domów ze schodami.
  - **E14-00a Zapas budżetu startowego** (`inzynier-interfejsu`; zależy od: —) — przeniesienie do
    leniwych kawałków kolejnych rzadkich sekcji startu (kandydaci wskazani pomiarem kawałków po
    `npm run build`, nie z góry; z dziennika: `ListaObiektow`, `ZnajdzDzialke`). _Gotowe, gdy:_ JS
    startowy ≤ 486 369 B (odzysk ≥ 1 kB względem 487 369 B; próg testu 520 kB bez zmian, wartość
    w dzienniku); e2e przeniesionych sekcji zielone bez zmian testów; czas startu 2D nie gorszy
    (`start-2d.spec.ts`).
  - **E14-00b Posadzka nad otworem schodów** (`inzynier-wnetrz` kod, `tester` przeliczenie wzorców;
    zależy od: —) — w `przedmiarKondygnacji` posadzka kondygnacji = pole pokoju − część otworu
    w stropie pod nią (rzut schodów kondygnacji niżej), jak sufit niższej (ADR-043); `poleMm2` pokoju
    bez zmian. _Gotowe, gdy:_ wzorzec `przedmiar-pietrowy`: posadzka piętra mniejsza dokładnie o pole
    otworu w pokoju nad schodami (rachunek ręczny w `opis`), pozostałe pokoje bez zmian; posadzka
    piętra + otwór = metraż pokoju co do mm²; parter i dom bez schodów bez zmian (test właściwości:
    dom bez schodów → przedmiar identyczny jak przed zmianą); wzorce `*.przedmiar.json`, `kosztorys-dom*`
    i `kosztorys-dom-pietrowy*` przeliczone **niezależnymi skryptami** (`przedmiar-licz.py`,
    `kosztorys-licz.py`, `kosztorys-dom-pietrowy-licz.py`, `csv-licz.py`) i zgodne co do mm² i grosza;
    e2e `kosztorys-panel`, `eksport-kosztorysu`, `akceptacja-etap17` zielone na przeliczonych wzorcach;
    świadoma zmiana wzorców w dzienniku; `index` bez zmian.
- **E14-01 Biblioteka gotowych układów** — 24 własne układy (parterowe, z poddaszem, piętrowe,
  bliźniacze) jako pliki projektu; **nie** kopiujemy projektów komercyjnych biur.
  - **E14-01a Format i katalog gotowców** (`inzynier-wnetrz`; zależy od: warunki wstępne) —
    `src/gotowce/katalog.ts` (schemat Zod `katalog.json` i `OpisUkladu` wg ADR-043,
    `wczytajKatalogGotowcow()` i `wczytajUklad(id)` — dynamiczny `import()` / `import.meta.glob` bez
    `eager`, układ przez `wczytajTekst`; `podsumowanieUkladu(projekt)` z `pomieszczeniaKondygnacji`;
    `obiektyUkladu(projekt)`; `rzutUkladu(projekt, floorId)` do miniatur), `dane/gotowce/katalog.json`
    i **3 pierwsze układy** (po jednym: parterowy, z poddaszem, piętrowy) jako wzór dla 01b.
    _Gotowe, gdy:_ test danych każdego układu: `wczytajTekst` bez migracji, `schemaVersion` = bieżąca,
    zapis → odczyt `toEqual`, brak historii / wymiarów / `construction` / `costs` / procedur / planu
    miejscowego / mebli, domy z `rot = 0`, obiekty wewnątrz działki pliku, 0 osieroconych nadpisań
    pokoi, każdy pokój z `use`, zgodność wysokości kondygnacji, schody bez ostrzeżenia 2h+s, plik
    ≤ 40 kB; katalog: id unikalne i = nazwy plików (w obie strony), pola pochodne = `podsumowanieUkladu`,
    nazwy bez zakazanych wzorców (lista w teście: nazwy biur i katalogów, „Dom w …”, imiona, „projekt
    gotowy”), dopisek „układ przykładowy — nie jest projektem budowlanym…” w każdym opisie; metraże
    pokoi 3 układów = `tests/wzorcowe/gotowce.gotowce.json` liczone niezależnym skryptem
    `gotowce-licz.py` (bez kodu aplikacji); test `wartoscRekordu` (klucze `constructor`,
    `__proto__`); `index` bez zmian (test statycznego grafu).
  - **E14-01b Układy 4–14** (`inzynier-wnetrz`; zależy od: 01a) — 11 kolejnych układów: parterowe
    (do 8 łącznie, 70–140 m², 2 z garażem w bryle), z poddaszem (do 6), piętrowe (do 4); prostokąt
    lub „L”, siatka 100 mm, okna i drzwi typowych szerokości, schody z ergonomii E13-03b. _Gotowe,
    gdy:_ wszystkie testy danych 01a zielone dla 14 układów; metraże 3 kolejnych (różne rodzaje)
    w `gotowce.gotowce.json` ze skryptu; rozpiętość metrażu parterowych 70–140 m² (test na katalogu);
    recenzja: pochodzenie każdego układu opisane („własny, siatka…”), brak podobieństwa do nazw
    i rzutów z katalogów komercyjnych.
  - **E14-01c Układy 15–24** (`inzynier-wnetrz`; zależy od: 01b) — piętrowe (do 6), bliźniacze (2
    segmenty jako jeden dom ze ścianą bez okien, 2 pary jako dwa domy stykające się ścianą). _Gotowe,
    gdy:_ 24 układy przechodzą testy danych 01a; rozkład rodzajów 8/6/6/4 (test katalogu); para
    bliźniacza: domy stykają się bez nachodzenia (pole przecięcia 0) i ściana wspólna bez otworów;
    metraże 2 bliźniaków w `gotowce.gotowce.json` ze skryptu; łączny rozmiar układów ≤ 400 kB.
- **E14-02 Dopasowanie do działki** — gotowiec obracany, przesuwany, odbijany; kontrola
  odległości od granicy i MPZP (silnik reguł), propozycje ustawienia.
  - **E14-02a Przekształcenia grupy i operacja wstawienia** (`inzynier-geometrii`; zależy od: —) —
    `src/projekt/przeksztalcenia.ts`: `przeksztalcGrupe` (odbicie → obrót → przesunięcie, zaokrąglenie
    raz na końcu, wzory i tabela pól z ADR-043), `mapaBokowOdbicia`, `operacjaWstawUklad(obiekty,
istniejace, przeksztalcenie, zastap?)` → `{ op, ids, usuwane }` (`batch` z `removeObject` domu
    i jego ścian działowych przy „Zastąp”, potem `addObject` przez `operacjaWklej`). _Gotowe, gdy:_
    odbicie ×2 = wejście (`toEqual`) i obrót 4 × 9000 = wejście dla wszystkich wzorców z domami;
    dom „L” wzorca `dom-L-szesc-scian` odbity = ręczny `.ustawienie.json` (obrys, numery boków,
    `at` otworów, `fall` dachu jednospadowego — rachunek w `opis`); schody L i zabiegowe po odbiciu:
    rzut stopni = odbity rzut ±1 mm, `turn` przeciwny; test kompletności: każde pole domu ze schematu
    sklasyfikowane; po odbiciu i obrocie o 9000 pola pokoi `dom-pietrowy-pokoje-schody` identyczne co
    do mm², po obrocie o 3000 ta sama liczba pokoi i nazwy, pola ±0,1 %, ściany działowe ≤ 1 mm od
    położenia dokładnego; wynik przechodzi schemat; „Zastąp” na wzorcu z meblami i ścianami
    działowymi → projekt bez sierot, `usuwane` = ręczne liczby; `batch` + cofnij → `toEqual`; brak
    powtórzonych id; `index` bez zmian.
  - **E14-02b Ocena ustawienia i propozycje** (`inzynier-wnetrz`; zależy od: 01a, 02a) —
    `src/gotowce/dopasowanie.ts`: `ocenUstawienie` (projekt podglądu przez `wykonaj`, wynik wg
    ADR-043), `propozycjeUstawienia` (≤ 4, deterministyczne), `miesciSieGdziekolwiek`. _Gotowe, gdy:_
    na działce prostokątnej `demo-20x48` i trapezowej `dzialka-trapez-dom-i-wiata-przy-skosie` dla
    2 układów propozycje (kąt, `pos`, najmniejsza odległość od granicy) = ręczny `.ustawienie.json`
    (rachunek niezależny w `opis`); na działkach „L” i trójkątnej testy właściwości: każda propozycja
    wewnątrz granicy, bez kolizji, odległości = niezależne `odlegloscOdBoku` na projekcie wynikowym;
    linia zabudowy z `plan-miejscowy-wskazniki` przekroczona → wynik w `linieZabudowy`; zestaw
    fikcyjny z regułą odległości → `nie-spelnia` dla ustawienia przy granicy, zestaw WT (pusty) →
    komunikat „brak zweryfikowanych przepisów…”, żadnej liczby progu w `src/gotowce` (test wzorców);
    styk krawędzią z garażem ≠ kolizja; działka za mała → pusta lista i powód; propozycje 1 układu na
    1 działce < 100 ms, `miesciSieGdziekolwiek` 24 układów < 50 ms (rozgrzewka 3, najlepszy z 15,
    parsowanie poza pomiarem; próg ≥ 2× pomiaru pod pokryciem); pokrycie `src/gotowce/**` w progach.
  - **E14-02c Podgląd ustawienia w 2D** (`inzynier-widoku-2d`; zależy od: 02a, 02b) — leniwa warstwa
    `WarstwaGotowca` (duch: obrys, ściany, pokoje aktywnej kondygnacji, odległości od boków granicy,
    czerwony obrys i tekst przy kolizji / poza działką), przeciąganie z podglądem, uchwyt obrotu (15°,
    Shift 1°), R = 90°; stan podglądu w widoku, bez operacji. _Gotowe, gdy:_ testy jednostkowe:
    geometria ducha = `przeksztalcGrupe` (±0 mm), przyciąganie kąta 15° / 1°, R ×4 → stan początkowy,
    trafienie uchwytów ≥ 44 px na telefonie (skala widoku), etykieta kolizji obecna obok koloru;
    tokeny kolorów z testem kontrastu AA w obu motywach; kawałek warstwy poza `index` (test grafu).
    E2e — w E14-02d.
  - **E14-02d Dialog „Gotowe układy” i wstawienie** (`inzynier-interfejsu`; zależy od: 02c, 01b, 00a,
    warunek `przed-gotowcem`) — leniwy dialog (karty z miniaturą `rzutUkladu` wczytywane, gdy
    widoczne; filtry rodzaj / sypialnie / metraż; szczegóły z metrażem „orientacyjnie” i plakietką
    „przykładowy”; wskazówka „Masz kupiony projekt? Wczytaj rzut jako podkład”), „Ustaw na działce” →
    podgląd 02c z propozycjami 02b (poprzednia / następna), „Odbij”, panel oceny (mieści się,
    odległości per bok, linie zabudowy, wskaźniki MPZP, reguły — status słowem), „Wstaw” / „Zastąp
    dom …” z potwierdzeniem liczby usuwanych elementów; `utworzMigawke(…, 'przed-gotowcem')` przed
    operacją, a gdy się nie uda — pytanie jak w `importDzialki.ts`; stała `GOTOWCE_WLACZONE`
    (`gotowceFlaga.ts`). _Gotowe, gdy:_ e2e (desktop + telefon): wybierz układ → propozycja → obróć
    i odbij → wstaw → odczyt projektu: obiekty z `pos`/`rot` z `.ustawienie.json`, metraże w panelu
    pomieszczeń = katalog; jedno „Cofnij” → projekt `toEqual` sprzed wstawienia; w Historii wersji
    migawka „przed wstawieniem gotowca”; „Zastąp dom” na wzorcu z meblami pokazuje liczby z 02a;
    nieudana migawka (wstrzyknięty błąd) + „Anuluj” → projekt bez zmian; kolizja widoczna tekstem;
    zamknięcie dialogu bez „Wstaw” → brak operacji w historii; klawiatura i role, cele ≥ 44 px,
    kontrast AA w obu motywach; `GOTOWCE_WLACZONE = false` → brak wejścia; JS startowy ≤ 487 369 B.
- **E14-03 Kreator „od pytań”** — liczba osób, kondygnacje, garaż, gabinet, wielkość, budżet →
  3 propozycje układu.
  - **E14-03a Logika doboru** (`inzynier-wnetrz`; zależy od: 01a, 02b) — `src/gotowce/kreator.ts`
    (schemat Zod `kreator-domu.json` wg ADR-043, `dobierzUklady`, budżet na `BigInt` tylko z kosztem
    1 m² od użytkownika) na danych testowych. _Gotowe, gdy:_ tabela 8 zestawów odpowiedzi (w tym:
    nic nie pasuje, budżet bez stawki, działka za wąska dla piętrowych, remis rodzajów) → 3 id =
    ręczny `.gotowce.json` wyprowadzony z katalogu testowego bez kodu aplikacji (rachunek w `opis`);
    zawsze ≤ 3, bez powtórzeń, „dlaczego” dla każdej propozycji; budżet: kwota 500 000,00 zł i stawka
    5 000,00 zł/m² → `powMaxMm2` = 100 000 000 (test graniczny ±1 gr); test `wartoscRekordu` dla
    odpowiedzi; dobór 24 układów z działką < 50 ms (zasady testów czasu jak 02b).
  - **E14-03b Pytania kreatora jako dane** (`projektant-ux`; zależy od: 03a) —
    `dane/scenariusze/kreator-domu.json` (≤ 6 pytań, język prosty, pomoc przy pojęciach „poddasze
    użytkowe”, „garaż w bryle”; „osoby → sypialnie” z etykietą „podpowiedź, nie norma”,
    `zweryfikowane: false`). _Gotowe, gdy:_ test danych: przechodzi schemat 03a, id unikalne, każda
    opcja daje kryteria spełnialne przez ≥ 1 układ katalogu, brak kwot i „zł”/„PLN”, brak liczb przy
    słowie „koszt”, brak słowa „przepis” bez „nie”; każda ścieżka odpowiedzi daje 3 propozycje na
    katalogu 24 układów (test wszystkich kombinacji); recenzja prostoty języka.
  - **E14-03c Kreator w interfejsie** (`inzynier-interfejsu`; zależy od: 03b, 02d, 01c) — leniwy
    kreator (krok po kroku, Wstecz / Dalej, postęp „2 z 6”, „Pomiń”), wynik: 3 karty z „dlaczego”,
    dalej podgląd i „Wstaw” z 02d; wejście obok „Gotowe układy”. _Gotowe, gdy:_ e2e (desktop +
    telefon): od otwarcia kreatora do wstawionego domu ≤ 10 interakcji (licznik w teście); odpowiedzi
    z tabeli 03a dają w interfejsie te same 3 id; „Wstecz” zachowuje odpowiedzi; zamknięcie bez
    „Wstaw” → brak operacji; klawiatura i role, cele ≥ 44 px, kontrast AA; `GOTOWCE_WLACZONE = false`
    → brak kreatora; JS startowy ≤ 487 369 B. Pomiar „≤ 2 min z użytkownikiem” — właściciel (🟡).
- **E14-04 Test akceptacyjny etapu** (`tester`; zależy od: wszystkie powyżej) — wzorzec
  `gotowiec-na-dzialce` (działka trapezowa z drogą, MPZP z linią zabudowy i wskaźnikami, istniejący
  garaż i dom do zastąpienia; układ piętrowy wstawiony z odbiciem i obrotem) z oczekiwanymi ze
  skryptu `gotowiec-na-dzialce-licz.py` (bez kodu aplikacji): `pos`/`rot` obiektów, metraże pokoi,
  odległości od boków granicy, wskaźniki MPZP, przedmiar posadzek. _Gotowe (etap), gdy:_ wybór
  gotowca z listy i z kreatora, ustawienie z propozycji, odbicie, obrót, ocena, wstawienie jedną
  operacją po migawce, „Zastąp dom”, cofnij; e2e desktop + telefon (kreator → propozycja → podgląd →
  wstaw → 2D i 3D: dom widoczny, wywołania rysowania w budżecie → zapis/odczyt bez zmian → cofnij);
  24 układy w katalogu przechodzą testy danych; JS startowy ≤ 487 369 B; pełne `weryfikuj` + `e2e`
  zielone przy spokojnej maszynie; recenzja etapu (+ `straznik-przepisow`: brak liczb prawnych
  w `dane/gotowce`, `dane/scenariusze`, `src/gotowce`; recenzent: pochodzenie układów).

Ryzyka etapu: odbicie domu (mapa boków, otwory, schody, dach) — najbardziej złożona transformacja,
test kompletności pól; dryf ≤ 1 mm przy obrocie o kąt dowolny (szczeliny między ścianą działową
a ścianą zewnętrzną); gotowce do podbicia przy każdej zmianie schematu (test to wymusza); metraż
poddasza bez redukcji pod skosami (PN-ISO 9836 do weryfikacji) zawyża wynik kreatora; zestaw WT
pusty — ocena pokazuje geometrię i MPZP, bez przepisów; bliźniak na jednej działce to uproszczenie;
układy przypadkiem podobne do znanych projektów — recenzja; ~300 kB gotowców w precache SW; budżet
startowy (zapas ~2,6 kB bez E14-00a). Decyzje właściciela (rekomendacje jako decyzje tymczasowe
prowadzącego w ADR-043): liczba i rozkład układów (rekomendacja: 24 — 8/6/6/4); gotowce bez mebli
(rekomendacja: tak); format bliźniaka (rekomendacja: segment i para); budżet w kreatorze tylko
z kosztem 1 m² użytkownika (rekomendacja: tak, do czasu cen z etapu 18); czy projekt ma pamiętać
gotowiec źródłowy (rekomendacja: nie — bez zmiany schematu); migawka przed każdym wstawieniem
(rekomendacja: tak); posadzka nad otworem schodów pomniejszana (rekomendacja: tak, metraż pokoju bez
zmian); kto z uprawnieniami przegląda układy i kto robi test „≤ 2 min” z użytkownikami.

## Etap 15 — Wnętrza i meble (agenci: `inzynier-wnetrz`, `grafik-3d`)

Decyzje: **ADR-040** (schemat 14 jednym podbiciem, `house.floors[].furniture[]` w układzie domu
z migawką wymiarów `size`, katalog proceduralny jako dane ładowane leniwie, kolizje i strefy jako
ostrzeżenia „ergonomia — nie przepis”, styl zapisany w domu, jedna scalona siatka mebli na dom).
Bramka etapu 13 zamknięta z pozycjami 🟡 (dziennik 2026-11-03). Modele GLB CC0 — nie teraz (domeny
zablokowane); meble proceduralne z wymiarami realnymi.

Kolejność: **E15-01a ‖ E15-01c ‖ E15-01d → E15-01b → E15-01e ‖ E15-02a → E15-01f ‖ E15-02b →
E15-02c ‖ E15-03a → E15-02d ‖ E15-02e → E15-06 → E15-03b → E15-04.** Równolegle (‖) tylko pary na
rozłącznych katalogach, w których najwyżej jedno zadanie ma e2e: 01a (`src/projekt`, `src/zapis`)
‖ 01c (`src/scena3d/grafika`) ‖ 01d (`src/wnetrza`, `dane/meble`) — żadne bez e2e; 01e (scena, e2e)
‖ 02a (wnetrza, bez e2e); 01f (scena, e2e) ‖ 02b (wnetrza); 02c (widok2d, e2e) ‖ 03a (wnetrza,
dane); 02d (app, e2e) ‖ 02e (widok2d, tylko testy jednostkowe PDF). E15-05 — po decyzji właściciela.

Warunki wstępne (prowadzący): brak — warstwa `wnetrza`, alias `@dane` i `dane/meble/` na liście
`inzynier-wnetrz` są od etapu 13. Zakaz statycznego importu `@dane/meble/*` z `index` (test budżetu).

- **E15-01 Katalog mebli** — kuchnia, łazienka, sypialnia, salon (+ jadalnia, przedpokój, biuro);
  modele proceduralne z wymiarami realnymi w mm, ładowane leniwie, licencja przy pozycji.
  - **E15-01a Schemat 14 i migracja** (`inzynier-geometrii`; zależy od: —) — `MebelSchemat`
    (`id`, `catalogId`, `pos`, `rot`, `size`, `color?`, `mirror?`), `floors[].furniture` (maks. 150),
    `house.interiorStyle?`, meble we wspólnej przestrzeni id domu; `setFloor` pomija `furniture`;
    migracja 13 → 14 z historią; wzorzec `stary-format-v13-kondygnacje`. _Gotowe, gdy:_ wzorzec v13
    migruje do ręcznie przeliczonego `.oczekiwane.json`; wszystkie wzorce przechodzą schemat 14
    (podbite świadomie, wpis w dzienniku); test właściwości: dowolny poprawny v13 → poprawny v14;
    id mebla równe id otworu/schodów/pokoju w tym samym domu → błąd, w innym domu → poprawne; zakresy
    `size` graniczne (49/50, 6000/6001, 4/5, 3500/3501); pokrycie `schemat.ts`, `migracje.ts` bez spadku.
  - **E15-01b Operacje i geometria mebla** (`inzynier-geometrii`; zależy od: 01a) — `setFurniture`,
    `removeFurniture`, `setInteriorStyle`, kaskada w `removeFloor`, schowek domu z meblami;
    `src/projekt/meble.ts` (`obrysMebla`, `srodekMebla`, `obrocWokolSrodka`, `noweIdMebla`);
    w `src/geometria`: kolizja wielokątów wypukłych (SAT, z polem nachodzenia), odległość wielokątów,
    `punktWewnetrzny`. _Gotowe, gdy:_ każda operacja ma test wykonania, odrzucenia (nieznany dom /
    kondygnacja / mebel, styl na garażu) i cofnięcia; `removeFloor` z meblami + cofnij → `toEqual`;
    przeniesienie mebla między kondygnacjami to jedna operacja; obrys mebla 1200×600 przy `rot` 0, 9000,
    4500 zgodny z ręcznym ±0,5 mm; `obrocWokolSrodka` 4 × 90° wraca dokładnie (wymiary parzyste) i ≤ 1 mm
    (nieparzyste); testy właściwości SAT (symetria, styk krawędzią = brak kolizji).
  - **E15-01c Rodzaje PBR mebli** (`grafik-3d`; zależy od: —) — `tkanina`, `ceramika`, `lakier`
    w `grafika/powierzchnie.ts` z teksturą proceduralną (zapas E9-01) i w path tracingu.
    _Gotowe, gdy:_ test parametrów PBR nowych rodzajów i kolejności indeksów (stare indeksy bez zmian);
    zrzuty 3D wzorców bez zmian (rodzaje nieużywane); JS startowy bez zmian.
  - **E15-01d Katalog mebli jako dane** (`inzynier-wnetrz`; zależy od: — (test rodzajów po 01c)) —
    `dane/meble/katalog.json` (~40 pozycji: kuchnia 12 — szafki dolne 400/600/800, górne, narożna,
    zlewozmywak, płyta, piekarnik w słupku, lodówka, zmywarka, okap; łazienka 8 — wanna, brodzik
    z kabiną, umywalka z szafką, WC kompakt i podwieszane, pralka, grzejnik drabinkowy, lustro;
    sypialnia 7; salon 8; jadalnia, przedpokój, biuro 5), `dane/meble/ergonomia.json`,
    `src/wnetrza/katalogMebli.ts` (schemat Zod, `wczytajKatalogMebli()` — dynamiczny import,
    `pozycjaMebla`, `brylaMebla(mebel, pozycja)` po skali i odbiciu, `rzutMebla`, `zakresWysokosci`,
    `trojkatyPozycji`). _Gotowe, gdy:_ test schematu danych (unikalne id, elementy w `wymiary`,
    mm całkowite, ≤ 400 trójkątów, klucze stref istnieją w ergonomii, `pomieszczenia` ⊂ funkcji);
    każdy `rodzaj` istnieje w scenie (test w `tests/`); brak nazw producentów (lista zakazanych słów);
    wymiary 5 wzorcowych pozycji zgodne z typowymi (szafka dolna 600×560×850+blat, WC, wanna 1700×750,
    łóżko 1600×2000, sofa) — tabela w opisie testu; komunikaty stref zawierają „nie przepis”;
    `index` bez zmiany rozmiaru (katalog w osobnym kawałku).
  - **E15-01e Meble w 3D** (`inzynier-3d`; zależy od: 01b, 01c, 01d) — `src/scena3d/meble3d.ts`
    (czysty): szablony per (`catalogId`, `size`, `mirror`) z bryły (mm → m tylko w `uklad.ts`), jedna
    scalona siatka `meble` na dom z zakresami trójkątów per mebel, kolor: `color` → katalog (styl
    dochodzi w 03b);
    nieznany `catalogId` → prostopadłościan `size` (rodzaj neutralny); „Pokaż do” ukrywa wyższe; hak
    `__scena.meble` (`{ domId → { liczba, trojkaty, obwiednie } }`); `idMeblaTrafienia(userData,
faceIndex)`; pole `meble` w `jakosc.ts`. _Gotowe, gdy:_ obwiednie mebli wzorca `meble-3d` zgodne
    ±1 mm z `size`/`pos`/`rot` (także 4500 i odbicie); wywołania rysowania: dom z meblami = +1 (+1 cienie)
    względem bez mebli (e2e, hak `rysowania`); przesunięcie mebla nie przebudowuje siatki domu (licznik
    przebudów w teście); scalanie 150 mebli < 5 ms (test czasu); `meble: false` → brak siatki; zrzut
    wzorców bez mebli bez zmian.
  - **E15-01f Meble w spacerze i w glTF** (`inzynier-3d`; zależy od: 01e) — przeszkody wielokątne
    z mebli `przeszkoda` (dolna krawędź < `PROG_STOPNIA`) na kondygnacji pieszego; eksport glTF:
    węzeł `<domId>/meble/<mebelId>` z `extras.catalogId`. _Gotowe, gdy:_ test przeszkód: stół blokuje,
    dywan i szafka wisząca nie; e2e spaceru: pieszy zatrzymuje się przed łóżkiem wzorca (odległość
    ≥ `PROMIEN_PIESZEGO` od obrysu); eksport wzorca ma N węzłów mebli z poprawnym `extras` (odczyt GLB
    w teście).
- **E15-02 Ustawianie mebli** — przeciąganie, obrót, przyciąganie do ścian, kolizje, minimalne
  odstępy (np. przejście 600 mm) jako podpowiedzi „ergonomia — nie przepis”.
  - **E15-02a Kolizje, strefy i zestawienie** (`inzynier-wnetrz`; zależy od: 01b, 01d) —
    `src/wnetrza/kolizjeMebli.ts` (`ostrzezeniaMebli`: rodzaje z ADR-040), `pomieszczenieMebla`,
    `zestawienieMebli` (pod etap 17), pamięć per (dom, kondygnacja, wersja). _Gotowe, gdy:_ dla
    wzorca `meble-kolizje` (po jednym przypadku na rodzaj ostrzeżenia + przypadki „nie-kolizji”: szafka
    wisząca nad dolną, styk bokami, dywan pod stołem, mebel przy ścianie licem w lico) lista ostrzeżeń
    = ręczny `.oczekiwane.json`; `brakujeMm` strefy zgodne ±1 mm; mebel na piętrze nad otworem schodów
    → `otwor-stropu`; 150 mebli < 30 ms (test czasu); zestawienie wzorca = ręczne liczby; żaden
    komunikat nie ma „przepis” bez „nie”.
  - **E15-02b Przyciąganie do ścian i mebli** (`inzynier-wnetrz`; zależy od: 02a) —
    `src/wnetrza/przyciaganieMebli.ts` (`przyciagnijMebel`: lico ściany zewnętrznej i działowej, bok
    sąsiedniego mebla, narożnik; tolerancja w mm z widoku). _Gotowe, gdy:_ szafka 100 mm od ściany S,
    E, ściany pod 30° i ściany działowej → tył na licu ±1 mm, `rot` = kierunek ściany (setne,
    zaokrąglone); druga szafka dosuwa się bokiem do pierwszej ±1 mm; poza tolerancją — bez zmian;
    przyciągnięcie nie wybiera ściany innej kondygnacji (test).
  - **E15-02c Meble w 2D** (`inzynier-widoku-2d`; zależy od: 01b, 01d, 02a, 02b) — leniwa warstwa
    `WarstwaMebli` aktywnej kondygnacji (symbol z `rzutMebla`, front, elementy górne przerywane,
    prostokąt przed wczytaniem katalogu), zaznaczanie (przed pokojem, po schodach), przeciąganie
    z podglądem i przyciąganiem (jedna operacja po puszczeniu, ADR-015), uchwyt obrotu (15°, Shift
    1°), R = 90°, strefa dostępu i czerwony obrys przy ostrzeżeniu; tokeny kolorów z testem kontrastu.
    _Gotowe, gdy:_ e2e (desktop + telefon) na wzorcu z meblami: przeciągnij szafkę pod ścianę →
    `pos`/`rot` z odczytu projektu = wynik `przyciagnijMebel`, jedno „cofnij” wraca; obrót R ×4 → stan
    początkowy; kolizja pokazuje czerwony obrys i znika po odsunięciu; mebel z piętra niewidoczny na
    parterze; `index` +≤ 2 kB.
  - **E15-02d Paleta mebli i panel mebla** (`inzynier-interfejsu`; zależy od: 02c) — leniwa paleta
    (kategorie, filtr wg funkcji zaznaczonego pokoju, wyszukiwanie), wstawienie w środek aktywnego
    pokoju z przyciąganiem (`setFurniture`), `PanelMebla` (nazwa, wymiary tylko do odczytu, x/y/obrót,
    kolor `PoleKoloru`, odbicie, duplikuj, usuń, lista ostrzeżeń z etykietą „ergonomia — nie przepis”),
    zaznaczenie mebla z 3D (`idMeblaTrafienia`), licznik mebli w potwierdzeniu `removeFloor`,
    stała `MEBLE_WLACZONE`. _Gotowe, gdy:_ e2e (desktop + telefon): wstaw łóżko w sypialni → mebel na
    aktywnej kondygnacji wewnątrz pokoju; zmiana koloru = jedna operacja i widać ją w 3D (próbka
    piksela); duplikat ma nowe id; klik w 3D zaznacza mebel w panelu; panel osiągalny klawiaturą (role,
    etykiety); `MEBLE_WLACZONE = false` → brak palety, plik z meblami wczytuje się bez błędu.
  - **E15-02e Meble w PDF** (`inzynier-widoku-2d`; zależy od: 02c) — symbole mebli na rzutach
    kondygnacji, opcja „Meble na rzutach” (domyślnie tak). _Gotowe, gdy:_ test PDF wzorca: liczba
    symboli = liczba mebli kondygnacji, szafka 600 mm = 6 mm w 1:100 ±0,5 pt; opcja wyłączona → brak
    symboli; rozmiar kawałka `rzutKondygnacjiPdf` +≤ 3 kB.
- **E15-06 Odchudzenie startu 2D** (`inzynier-interfejsu` + `inzynier-geometrii`; przed E15-03b) — JS startowy
  jest tuż pod progiem 520 kB (zapas < 1 kB po E15-02d). Leniwa walidacja Zod (schemat potrzebny dopiero przy
  wczytaniu pliku/operacji — sprawdzić, co z `schemat.ts` trafia do `index`), dalsze panele i logika
  `wnetrza` poza startem. _Gotowe, gdy:_ JS startowy ≤ 490 kB (zapas ≥ 30 kB; próg testu 520 kB bez zmian),
  e2e zielone, czas startu 2D nie gorszy (pomiar w `wejscie3d`/start).
- **E15-03 Style i kolory** — palety wnętrz (wykończenia + kolory mebli) jako dane, podgląd w 3D.
  - **E15-03a Style jako dane i rozstrzyganie** (`inzynier-wnetrz`; zależy od: 01b, 01d) —
    `dane/wnetrza/style.json` (5–6 stylów), schemat Zod, `rozstrzygnijWykonczenie` i `kolorMebla`
    z kolejnością nadpisanie → styl → domyślne; nieznany styl → jak bez stylu + ostrzeżenie;
    `operacjeStylu(dom, styl, { wyczyscNadpisania })` (`setInteriorStyle` albo `batch`). _Gotowe, gdy:_
    test danych (wszystkie materiały istnieją w katalogu wykończeń i pasują do powierzchni, kolory
    `#rrggbb`, każda rola koloru); tabela rozstrzygania (3 poziomy × posadzka/ściana/sufit/mebel)
    zgodna z ręczną; przedmiar `przedmiarKondygnacji` ze stylem pokazuje materiał stylu; wzorce
    bez stylu — wynik bez zmian.
  - **E15-03b Wybór stylu w panelu i podgląd 3D** (`inzynier-interfejsu` panel, `inzynier-3d`
    przekazanie stylu do wykończeń i mebli; zależy od: 03a, 02d, 01e) — karta stylów domu (próbki
    kolorów), „Zastosuj” i „Zastosuj też do nadpisanych”, „Bez stylu”. _Gotowe, gdy:_ e2e: wybór stylu
    zmienia kolor podłogi i frontów w 3D (próbki pikseli) jedną operacją, jedno „cofnij” przywraca;
    pokój z nadpisaniem zostaje, dopóki nie wybrano „też do nadpisanych”; budżet wywołań i JS startowy
    bez zmian.
- **E15-04 Test akceptacyjny etapu** (`tester`; zależy od: wszystkie powyżej) — wzorzec
  `wnetrze-kuchnia-lazienka` (parter z kuchnią: ciąg 5 szafek dolnych + 3 górne, zlew, płyta,
  lodówka, stół z 4 krzesłami; łazienka: wanna, umywalka, WC, pralka; piętro: sypialnia; styl
  „skandynawski”; jedna celowa kolizja i jedna za mała strefa) z ręcznym `.oczekiwane.json`
  (ostrzeżenia, przynależność do pokoi, zestawienie, obwiednie 3D, trójkąty mebli ≤ 60 000).
  _Gotowe (etap), gdy:_ urządzona kuchnia i łazienka na wzorcu w 2D/3D/PDF; e2e desktop + telefon
  (wstaw, przeciągnij, obróć, styl, cofnij, zapis/odczyt bez zmian); spacer po wnętrzu: pomiar
  zastępczy w CI (wywołania ≤ budżet + 1 na dom, trójkąty) i **≥ 30 kl./s potwierdzone przez
  właściciela** na telefonie i desktopie (do tego czasu 🟡); pełne `weryfikuj` + `e2e` zielone;
  recenzja etapu.
- **E15-05 Spacer po schodach** (`inzynier-3d`; zależy od: E15-01f + **decyzja właściciela**) —
  zapowiedziane w ADR-039: wejście po biegu schodów zmienia kondygnację pieszego (z = linia stopni).
  _Gotowe, gdy:_ e2e: z parteru po schodach L wzorca na piętro i z powrotem; poza schodami bez zmian.

Ryzyka etapu: kl./s w CI tylko zastępczo (SwiftShader); dryf ≤ 1 mm po obrotach o kąt dowolny
(tolerancja kolizji 100 mm²); rozrost leniwego katalogu (podział na kategorie przy > 100 kB);
liczby ergonomii bez zweryfikowanego źródła (`zweryfikowane: false`); proceduralne meble wyglądają
„klockowo” przy Ultra (GLB po odblokowaniu domen — osobny ADR). Decyzje właściciela: E15-05 teraz czy
później; odblokowanie domen z modelami CC0 (Poly Haven) — zamiana proceduralnych na GLB; źródło liczb
ergonomii (np. Neufert — wydanie płatne) do weryfikacji przez człowieka.

## Etap 16 — Plan budowy od A do Z (agenci: `kierownik-budowy`, `redaktor-poradnikow`)

Decyzje: **ADR-041** (proces jako dane `dane/budowa/proces.json`, stan budowy w projekcie —
schemat 15 jednym podbiciem, zdjęcia dziennika w IndexedDB, w projekcie tylko id; model 3D w czasie
jako mapowanie krok → części siatki w danych; przypomnienia tylko w aplikacji; wszystko leniwie).
Bramki etapów 13 i 15 zamknięte z pozycjami 🟡 (dziennik 2026-11-03, 2026-11-09).

Kolejność: **E16-00 ‖ E16-01a ‖ E16-01c → E16-01b ‖ E16-01d ‖ E16-01e → E16-02a → E16-02b ‖ E16-03a →
E16-03b ‖ E16-04a → E16-02c → E16-03c → E16-04b → E16-05.** Równolegle (‖) tylko rozłączne katalogi,
najwyżej jedno zadanie z e2e w parze: 00 (`src/app`, e2e) ‖ 01a (`src/projekt`, `src/zapis`) ‖ 01c
(`src/budowa`, `dane/budowa`); 01b (`src/projekt`) ‖ 01d (`src/reguly`, `reguly/`) ‖ 01e
(`dane/poradniki`) — bez e2e; 02b (`src/app`, e2e) ‖ 03a (`src/budowa`, `dane/budowa`); 03b
(`src/scena3d`, e2e zrzutów) ‖ 04a (`src/app`, bez e2e). Zadania `src/app` (02b, 02c, 03c, 04a, 04b)
idą po kolei. Pełne `weryfikuj` + `e2e` tylko przy spokojnej maszynie (bez równoległych agentów —
testy czasu).

Warunki wstępne (prowadzący, przed E16-01c): warstwa `budowa: ['wspolne', 'geometria', 'projekt',
'reguly']` w `eslint.config.js`, `budowa` w `CZYSTE` i na listach `ui`, `widok2d`, `scena3d`; test
`tests/jednostkowe/architektura/warstwy.test.ts` obejmuje `budowa`; progi pokrycia per plik
`src/budowa/**` w `vitest.config.ts` (jak `src/wnetrza/**`); katalog `tests/jednostkowe/budowa/`.
Aliasy `@dane` (→ `dane/budowa/`, `dane/poradniki/`) i `@reguly-dane` już są. Katalogi agentów:
`kierownik-budowy` — `src/budowa/`, `dane/budowa/`; `redaktor-poradnikow` — `dane/poradniki/` (są).
Zakaz statycznego importu `@dane/budowa/*` i `@dane/poradniki/*` z `index` (test budżetu).

- **E16-00 Zapas budżetu startowego** (`inzynier-interfejsu`; zależy od: —) — leniwe `ZnajdzDzialke`
  (~4 kB, kandydat z E15-06) i ewentualnie kolejne rzadkie sekcje panelu działki. _Gotowe, gdy:_ JS
  startowy ≤ 486 kB (próg testu 520 kB bez zmian, wartość w dzienniku); e2e wyszukiwania działki
  zielone bez zmian testów; czas startu 2D nie gorszy (`start-2d.spec.ts`).
- **E16-01 Szablon procesu** — ~15 etapów od działki i formalności do przeprowadzki i mebli; kroki,
  czas typowy, zależności, dokumenty, odwołania do procedur (etap 4) i reguł. Dane, nie kod.
  - **E16-01a Schemat 15 i migracja** (`inzynier-geometrii`; zależy od: —) — `construction?`
    (`processId`, `start?`, `steps` rekord krok → `KrokBudowy`, `contractors` ≤ 50, `journal` ≤ 1000)
    wg ADR-041, daty `z.iso.date()`, walidacja (planEnd ≥ planStart, end ≥ start, `contractorId`
    istnieje, unikalne id wykonawców i wpisów, `IdZdjecia`, ≤ 12 zdjęć, długości tekstów); migracja
    14 → 15 tylko numer; wzorzec `stary-format-v14-meble`. _Gotowe, gdy:_ wzorzec v14 migruje do
    ręcznego `.oczekiwane.json`; wszystkie wzorce przechodzą schemat 15 (podbite świadomie, wpis
    w dzienniku); test właściwości: dowolny poprawny v14 → poprawny v15; testy graniczne (data
    `2027-02-29` odrzucona, `2028-02-29` przyjęta, `end` = `start` przyjęte, `end` < `start` błąd,
    tekst 2000/2001 zn., 12/13 zdjęć, 1000/1001 wpisów, nieznany `contractorId`); pokrycie
    `schemat.ts`, `migracje.ts` bez spadku; `index` +≤ 1,5 kB.
  - **E16-01b Operacje budowy** (`inzynier-geometrii`; zależy od: 01a) — `setConstructionPlan`,
    `setConstructionStep`, `setContractor`, `removeContractor` (kaskada), `setJournalEntry`,
    `removeJournalEntry` (ADR-041). _Gotowe, gdy:_ każda operacja ma test wykonania, odrzucenia
    (brak `construction`, nieznany wykonawca/wpis) i cofnięcia; `removeContractor` + cofnij →
    `toEqual`; `setConstructionPlan(null)` + cofnij przywraca cały stan; `batch` z 100
    `setConstructionStep` < 100 ms (test czasu, spokojna maszyna); `index` +≤ 1 kB.
  - **E16-01c Proces jako dane** (`kierownik-budowy`; zależy od: warunki wstępne) —
    `dane/budowa/proces.json` (15 etapów z ADR-041, 60–100 kroków, dokumenty, `listaKontrolna`,
    `procedura`, `reguly`/`terminy` jako odwołania, `poradnik` slugi), `src/budowa/proces.ts`
    (schemat Zod, `wczytajProces` — dynamiczny import, `krokiObowiazujace(proces, procedura)`),
    `src/budowa/README.md`. _Gotowe, gdy:_ test danych: unikalne id, zależności istnieją, graf
    acykliczny i bez zależności „w przód” między etapami, `min ≤ max` całkowite, każdy z 7 kroków
    `lista-kontrolna.json` ma dokładnie jeden krok procesu, odwołania `reguly` istnieją w zestawie albo
    w `doUzupelnienia` (klucze `terminy` — na razie tylko format; test rozwiązywalności dopisuje
    01d), brak liczb dni w tekstach o terminach ustawowych (lista wzorców) i nazw firm;
    proces dla `notification` i `permit` różni się tylko krokami z `procedura`; `index` bez zmian.
  - **E16-01d Terminy ustawowe jako odwołania** (`inzynier-regul`; zależy od: 01c) — jednostka progu
    `dni` w `src/reguly/schemat.ts` (całkowite ≥ 0), wpisy `doUzupelnienia` w `PB-procedury.json` dla
    kluczy z `terminy` procesu (bez wartości i cytatów), `informacjaOTerminie(zestaw, klucz, dzien)` →
    wartość z podstawą albo „brak danych — sprawdź w urzędzie”. _Gotowe, gdy:_ testy schematu
    reguł z `dni` (ułamek odrzucony); każde odwołanie `terminy` procesu rozwiązywalne (nowy test danych);
    `straznik-przepisow` potwierdza w recenzji brak liczb z pamięci; zestaw WT-2024 bez zmian.
  - **E16-01e Odnośniki poradników** (`redaktor-poradnikow`; zależy od: 01c) —
    `dane/poradniki/indeks.json` (`{ slug, tytul, etap, status: 'planowany' }` dla każdego slugu
    z procesu; bez treści — ta w E19-01). _Gotowe, gdy:_ test: każdy slug procesu jest w indeksie
    i odwrotnie; slugi `^[a-z0-9-]+$`; tytuły bez nazw firm.
- **E16-02 Harmonogram** — daty, wykonawca, status, przypomnienia w aplikacji; oś czasu; „co blokuje”.
  - **E16-02a Logika harmonogramu** (`kierownik-budowy`; zależy od: 01b, 01c) — `src/budowa/daty.ts`
    (numer dnia, dodaj dni, różnica — bez `Date` w strefie lokalnej), `harmonogram.ts`
    (`harmonogram`, plan przejściem w przód, opóźnienie, postęp etapu, status z `checklist`),
    `blokery.ts` (`coBlokuje`), `przypomnienia.ts`, `operacje.ts` (`operacjeZaplanuj`,
    `operacjeStatusuKroku` z `setChecklistStep` w jednym `batch`), ostrzeżenia (nieznany krok,
    „done” bez dat, kolejność sprzeczna z zależnościami). _Gotowe, gdy:_ wzorzec `budowa-plan`
    (dom ze wzorca `dom-pietrowy-pokoje-schody`, procedura `permit`, start `2027-03-01`) — daty planu
    wszystkich kroków = ręczny `.oczekiwane.json`; blokery dla 5 przypadków (zależność, brak
    procedury, brak dokumentu, termin bez danych, krok pominięty odblokowuje); przypomnienia na
    3 dni wzorcowe; przejście przez 29 lutego i koniec roku (test dat); test właściwości: plan nigdy
    nie zaczyna kroku przed końcem zależności; 100 kroków < 10 ms; pokrycie `src/budowa/**` w progach.
  - **E16-02b Panel „Plan budowy”** (`inzynier-interfejsu`; zależy od: 02a) — leniwy panel
    (etapy z `progress`, kroki: status słowem i ikoną, daty planu/faktyczne, wykonawca z listy
    - dodaj, notatki, dokumenty, „Co blokuje” z przyciskiem do przyczyny — kreator procedury
      E4-09, krok zależny), sekcja „Na dziś”, „Zaplanuj od daty”, etykieta „typowo — szacunek”,
      stała `BUDOWA_WLACZONA`. _Gotowe, gdy:_ e2e (desktop + telefon): utwórz plan → zaplanuj od daty
      (jedno „cofnij” cofa całość) → oznacz krok listy kontrolnej jako zrobiony → lista kontrolna E4-09
      pokazuje go jako zrobiony i odwrotnie; krok z niezrobioną zależnością pokazuje bloker, po
      oznaczeniu zależności znika; panel osiągalny klawiaturą (role, etykiety), kontrast AA w obu
      motywach; `BUDOWA_WLACZONA = false` → brak panelu, plik v15 wczytuje się bez błędu; `index`
      bez zmian.
  - **E16-02c Oś czasu** (`inzynier-interfejsu`; zależy od: 02b) — leniwy Gantt SVG (ADR-041: plan
    obrys / faktyczny wypełnienie, „dziś”, opóźnienie kreskowaniem, skala tydzień/miesiąc, rozwijanie
    etapu na kroki), paski jako przyciski otwierające krok; telefon: lista domyślnie, oś przewijana.
    _Gotowe, gdy:_ e2e: na wzorcu `budowa-plan` pozycja i szerokość paska kroku = daty planu (odczyt
    atrybutów `data-od`/`data-do` i geometrii ±1 px przy skali dziennej); klik paska otwiera krok
    w panelu; opóźnienie widoczne nie tylko kolorem; tokeny z testem kontrastu; `index` bez zmian.
- **E16-03 Model 3D w czasie** — budynek „na dzień X”: fundamenty → mury → strop → dach → stolarka →
  wykończenia → meble.
  - **E16-03a Mapowanie etapów na części jako dane** (`kierownik-budowy`; zależy od: 02a) —
    `dane/budowa/model-3d.json` (ADR-041: kroki → części, przyrost kondygnacjami, wygląd elewacji
    i wnętrza, typy obiektów → krok, parametry fundamentu „typowo — nie przepis”),
    `src/budowa/model3dWCzasie.ts` (`widokBudowyNaDzien`, tryby plan/faktyczny). _Gotowe, gdy:_ test
    danych (kroki istnieją, nazwy części ⊂ `NazwaCzesci` — test w `tests/`, każdy typ obiektu
    przypisany); tabela 8 dni wzorca `budowa-plan` (przed startem, w trakcie murów parteru i piętra,
    po dachu, SSZ, tynki, elewacja, po przeprowadzce) = ręczny `.oczekiwane.json`; dom bez planu →
    `null` (pełny dom); kolejność części monotoniczna w czasie (test właściwości: dzień później ⊇
    części dnia wcześniej).
  - **E16-03b Fundamenty i filtr części w 3D** (`inzynier-3d`; zależy od: 03a) — nowa część
    `fundamenty` (ława pod ścianami zewnętrznymi z parametrów 03a), filtr części i kondygnacji wg
    `WidokBudowy` (przebudowa siatki domu, pamięć per klucz widoku), kolor „surowy” ścian i neutralny
    wnętrza, prop `widokBudowy` w `Scena3D`, hak `__scena.budowa` (części i trójkąty per dom), pole
    `budowa` w `jakosc.ts`; spacer i glTF bez filtra. _Gotowe, gdy:_ obwiednia fundamentu wzorca ±1 mm
    z obrysu i parametrów; dla 8 dni z 03a lista części w haku = oczekiwana; wywołania rysowania nie
    rosną (test); przełączenie dnia < 50 ms dla wzorca (test czasu); `widokBudowy = null` → zrzuty
    wzorców bez zmian.
  - **E16-03c Suwak „na dzień” w 3D** (`inzynier-interfejsu`; zależy od: 03b, 02b) — w `Widok3D`
    (leniwie, tylko gdy jest plan): suwak dnia z `aria-valuetext`, „poprzedni / następny etap”,
    plan / faktyczny, nazwa etapu na dzień. _Gotowe, gdy:_ e2e (desktop + telefon): wzorzec
    `budowa-plan` — „na dzień” w trakcie SSO: brak dachu i szyb (hak `__scena.budowa`), „następny
    etap” ×2 pokazuje dach; klawiatura (strzałki na suwaku) zmienia dzień; bez planu suwaka nie ma.
- **E16-04 Dziennik budowy** — wpisy z datą, etapem, tekstem i zdjęciami; zdjęcia w IndexedDB.
  - **E16-04a Magazyn zdjęć** (`inzynier-interfejsu`; zależy od: 01a) — `src/app/zdjeciaBudowy.ts`
    (ADR-041: zmniejszanie do 2048 px, miniatura 320 px, metadane, `Wynik`, `persist()`, zajętość,
    „Sprzątanie zdjęć” z migawkami). _Gotowe, gdy:_ testy jednostkowe (fake IndexedDB): zapis →
    odczyt, uszkodzony wpis → brak zamiast wyjątku, brak miejsca → błąd `Wynik`, zdjęcie 4000×3000
    → 2048×1536 i miniatura 320×240, sprzątanie nie usuwa zdjęcia z migawki ani z cofniętego wpisu;
    `index` bez zmian.
  - **E16-04b Panel dziennika** (`inzynier-interfejsu`; zależy od: 04a, 02b) — leniwy panel: lista
    wg daty z filtrem etapu i rodzaju, dodanie/edycja/usunięcie wpisu (jedna operacja), zdjęcia
    z aparatu lub pliku, miniatury i podgląd, zastępnik „zdjęcie na innym urządzeniu”, zastrzeżenie
    „nie zastępuje dziennika budowy prowadzonego przez kierownika budowy”, ostrzeżenie o danych
    wykonawców przy eksporcie pliku. _Gotowe, gdy:_ e2e (desktop + telefon): wpis ze zdjęciem
    (plik testowy) → przeładowanie → wpis i miniatura są; plik projektu zawiera tylko id zdjęcia
    (odczyt, brak `data:`); usuń wpis + cofnij → zdjęcie wraca; offline (kontekst bez sieci) wpis
    się dodaje; na telefonie dodanie wpisu ≤ 3 dotknięcia od otwarcia panelu, cele ≥ 44 px;
    klawiatura i role; `index` bez zmian.
- **E16-05 Test akceptacyjny etapu** (`tester`; zależy od: wszystkie powyżej) — wzorzec
  `budowa-dom-pietrowy` (dom piętrowy z meblami, procedura `permit`, pełny plan z datami, statusy
  na dzień 2027-09-15, 2 wykonawców, 6 wpisów dziennika, 1 krok pominięty) z ręcznym
  `.oczekiwane.json` (daty planu, statusy, blokery, przypomnienia, widok 3D na 8 dni).
  _Gotowe (etap), gdy:_ pełny proces dla domu ze wzorca z datami i statusami; podgląd 3D per etap;
  dziennik ze zdjęciem; e2e desktop + telefon (plan → zaplanuj → status → oś czasu → 3D na dzień →
  wpis ze zdjęciem → zapis/odczyt bez zmian → cofnij); JS startowy ≤ 490 kB; pełne `weryfikuj`
  - `e2e` zielone przy spokojnej maszynie; recenzja etapu (+ `straznik-przepisow`: brak liczb prawnych
    w `dane/budowa` i `src/budowa`).

Ryzyka etapu: budżet startowy (zapas ~2 kB bez E16-00); czasy typowe bez zweryfikowanego źródła;
uproszczony przyrost murów kondygnacjami; historia rośnie z edycjami wpisów; utrata zdjęć przy
czyszczeniu danych przeglądarki (do etapu 10); terminy ustawowe puste, dopóki nie ma tekstu
jednolitego PB. Decyzje właściciela: nazwa „Dziennik budowy” vs „Notatnik budowy” (mylenie
z urzędowym dziennikiem); dni kalendarzowe (rekomendacja) czy robocze; kto weryfikuje czasy
typowe i terminy (tekst jednolity PB); czy dane kontaktowe wykonawców w pliku projektu (RODO przy
udostępnianiu) — rekomendacja: tak, z ostrzeżeniem; eksport zdjęć (ZIP) teraz czy z synchronizacją
w etapie 10 (rekomendacja: etap 10).

## Etap 17 — Kosztorys i budżet (agent: `kosztorysant`)

Decyzje: **ADR-042** (nowa czysta warstwa `koszty`; przedmiar z modelu w mm/mm²/mm³ i sztukach;
cennik jako dane `dane/ceny/` z datą, źródłem, regionem i jednostką — bez cen „z pamięci”, pozycje
bez ceny z pustą listą `ceny`; kwoty w groszach całkowitych, PLN, zaokrąglenie raz na pozycję; stawki
VAT jako przepis w `reguly/VAT.json` — dopóki puste, stawkę wpisuje użytkownik; stan kosztorysu
w projekcie — schemat 16 jednym podbiciem; wszystko poza schematem i operacjami leniwie).
Bramka etapu 16 spełniona (dziennik 2026-11-11). Porównanie **wariantów materiałowych** (bloczek vs
cegła…) jest w tym etapie (E17-04); porównanie cen między sklepami i historia cen — etap 18;
porównanie dwóch wariantów projektu (dom A vs dom B) — poza planem.

Kolejność: **E17-00 ‖ E17-01a ‖ E17-01c → E17-01b ‖ E17-01d ‖ E17-02a → E17-02b → E17-02c ‖ E17-03a →
E17-03b ‖ E17-04a → E17-04b ‖ E17-05a → E17-05b → E17-05c → E17-06.** Równolegle (‖) tylko rozłączne
katalogi, najwyżej jedno zadanie z e2e w parze: 00 (`src/app`, e2e) ‖ 01a (`src/projekt`, `src/zapis`,
podbicie `*.planer.json`) ‖ 01c (`src/koszty`, nowe pliki `tests/wzorcowe/*.przedmiar.json` — bez
dotykania `*.planer.json`); 01b (`src/projekt`) ‖ 01d (`src/reguly`, `reguly/`) ‖ 02a (`dane/ceny`,
`src/koszty/cennik.ts`) — bez e2e; 02c (`src/app`, e2e) ‖ 03a (`src/koszty`); 03b (`src/app`, e2e) ‖
04a (`dane/ceny`, `src/koszty`); 04b (`src/app`, e2e) ‖ 05a (`src/koszty`). Zadania `src/app` (00, 02c,
03b, 04b, 05c) idą po kolei. Pełne `weryfikuj` + `e2e` tylko przy spokojnej maszynie.

Warunki wstępne (prowadzący, przed E17-01c): warstwa `koszty: ['wspolne', 'geometria', 'projekt',
'reguly', 'wnetrza', 'budowa']` w `eslint.config.js`, `koszty` w `CZYSTE` i na listach `ui`, `widok2d`
(PDF), bez `scena3d`; test `tests/jednostkowe/architektura/warstwy.test.ts` obejmuje `koszty`; progi
pokrycia per plik `src/koszty/**` w `vitest.config.ts` (jak `src/budowa/**`); katalog
`tests/jednostkowe/koszty/`; `src/koszty/README.md`. Alias `@dane` (→ `dane/ceny/`) już jest. Katalogi
agenta `kosztorysant` — `src/koszty/`, `dane/ceny/` (są w `.claude/agents/kosztorysant.md`). Test
budżetu rozszerzony: zakaz statycznego importu `@/koszty/*` i `@dane/ceny/*` z `index`.

- **E17-00 Zapas budżetu startowego** (`inzynier-interfejsu`; zależy od: —) — przeniesienie do
  leniwych kawałków kolejnych rzadkich sekcji startu (kandydaci wskazani pomiarem kawałków po
  `npm run build`, nie z góry). _Gotowe, gdy:_ JS startowy ≤ 485 kB (próg testu 520 kB bez zmian,
  wartość w dzienniku); e2e przeniesionych sekcji zielone bez zmian testów; czas startu 2D nie
  gorszy (`start-2d.spec.ts`).
- **E17-01 Przedmiar z modelu** — m² ścian, m³ betonu fundamentów, m² dachu, liczba okien,
  m² podłóg (z etapów 13, 15); jednostki całkowite (mm², mm³ → wyświetlanie w m², m³).
  - **E17-01a Schemat 16 i migracja** (`inzynier-geometrii`; zależy od: —) — `costs?` wg ADR-042
    (`priceSetId`, `region`, `prices` ≤ 1000, `vatRates` ≤ 10, `variants` ≤ 50, `budget` ≤ 50,
    `foundation?`, `items` ≤ 200, `expenses` ≤ 2000), kwoty `z.int()` 0…10¹¹ gr, ilości całkowite
    0…10¹⁵, stawki 0…10 000 pkt bazowych, daty `z.iso.date()`, unikalne id pozycji własnych
    i wydatków, `IdZdjecia` ≤ 4 na wydatek, długości tekstów; migracja 15 → 16 tylko numer; wzorzec
    `stary-format-v15-budowa`. _Gotowe, gdy:_ wzorzec v15 migruje do ręcznego `.oczekiwane.json`;
    wszystkie wzorce przechodzą schemat 16 (podbite świadomie, wpis w dzienniku); test właściwości:
    dowolny poprawny v15 → poprawny v16; testy graniczne (kwota 10¹¹ przyjęta, 10¹¹ + 1 i 0,5
    odrzucone, ilość ułamkowa odrzucona, stawka 10 000 / 10 001, 2000/2001 wydatków, 4/5 zdjęć,
    powtórzone id wydatku, data `2027-02-29` odrzucona, opis 200/201 zn., region spoza listy);
    pokrycie `schemat.ts`, `migracje.ts` bez spadku; `index` +≤ 1,5 kB.
  - **E17-01b Operacje kosztorysu** (`inzynier-geometrii`; zależy od: 01a) — `setCostPlan`,
    `setPriceOverride`, `setVatRate`, `setCostVariant`, `setStageBudget`, `setFoundationAssumptions`,
    `setCostItem`, `removeCostItem`, `setExpense`, `removeExpense` (ADR-042). _Gotowe, gdy:_ każda
    operacja ma test wykonania, odrzucenia (brak `costs` → „Najpierw utwórz kosztorys”, nieznana
    pozycja/wydatek, przekroczony limit) i cofnięcia; `setCostPlan(null)` + cofnij przywraca cały
    stan (`toEqual`); `setConstructionPlan(null)` nie zmienia `costs`; `removeCostItem` czyści `itemId` wydatków
    (cofnij przywraca); `batch` z 200 `setExpense`
    < 100 ms (test czasu, spokojna maszyna); `index` +≤ 1 kB.
  - **E17-01c Przedmiar z modelu** (`kosztorysant`; zależy od: warunki wstępne) —
    `src/koszty/przedmiar.ts` (`przedmiar(projekt, katalog, zalozenia) → PozycjaPrzedmiaru[]` wg
    ADR-042: fundament, ściany zewnętrzne i szczytowe, ściany działowe, stropy, dach, okna dachowe,
    okna, drzwi zewnętrzne i wewnętrzne, schody, posadzki/sufity/ściany wewnętrzne per wykończenie,
    meble per `catalogId`, zagospodarowanie), `src/koszty/jednostki.ts` (miary elementów, przeliczniki
    mm→m, mm²→m², mm³→m³ na liczbach całkowitych). Korzysta z `przedmiarKondygnacji`,
    `zestawienieMebli`, `polacieDachu`, poziomów kondygnacji — bez kopiowania ich logiki. _Gotowe,
    gdy:_ przedmiar wzorców `budowa-dom-pietrowy`, `dachy-jednospadowy-dwuspadowy-altana`,
    `dom-garaz-i-budynek-gospodarczy`, `ogrodzenie-z-brama-i-furtka` = ręczne
    `tests/wzorcowe/<wzorzec>.przedmiar.json` (policzone niezależnym skryptem, nie kodem aplikacji;
    rachunek w `opis`); posadzki i ściany wewnętrzne zgodne co do mm² z `przedmiar-pietrowy`; testy
    właściwości: każda ilość `Number.isSafeInteger` i ≥ 0; przesunięcie i obrót o 90°/180° nie
    zmieniają przedmiaru; dodanie okna o polu A w ścianie zmniejsza pole netto ścian dokładnie o A;
    dom bez kondygnacji wyższej → brak stropu nad najwyższą; nieznany `catalogId` → pozycja
    z ostrzeżeniem, nie wyjątek; dom 3 kondygnacje + 150 mebli < 20 ms; pokrycie `src/koszty/**`
    w progach; `index` bez zmian.
  - **E17-01d Stawki VAT jako odwołania** (`inzynier-regul`; zależy od: —) — jednostka progu
    `punkty-bazowe` (całkowite 0…10 000) w `src/reguly/schemat.ts`, zestaw `reguly/VAT.json` (akt:
    ustawa o podatku od towarów i usług) **tylko z `doUzupelnienia`** dla kluczy `vat-podstawowa`,
    `vat-obnizona-budownictwo` (z warunkiem i progiem powierzchni użytkowej do wpisania z tekstu
    jednolitego) — bez wartości i cytatów; `informacjaOStawce(zestaw, klucz, dzien)` → wartość
    z podstawą albo „brak danych — wpisz stawkę”. _Gotowe, gdy:_ testy schematu reguł
    z `punkty-bazowe` (ułamek i 10 001 odrzucone); test danych: zestaw przechodzi schemat, klucze
    unikalne, brak liczb procentowych w opisach (lista wzorców); `straznik-przepisow` potwierdza
    w recenzji brak liczb z pamięci; zestawy WT-2024 i PB-procedury bez zmian.
- **E17-02 Kosztorys uproszczony** — ceny jednostkowe z bazy (wersjonowanej jak reguły:
  źródło, data, region), robocizna vs materiał, wariant tańszy/droższy.
  - **E17-02a Cennik jako dane** (`kosztorysant`; zależy od: 01c) — `dane/ceny/cennik.json` (zestaw
    `ceny-pl`, semver, `waluta: 'PLN'`, pozycje: id, nazwa, element, dopasowanie, jednostka
    `m`/`m2`/`m3`/`szt`/`kpl`, rodzaj `material`/`robocizna`/`komplet`, etap budowy, `stawkaVat`,
    `zapasBp?`, `ceny: Cena[]`), `dane/ceny/zalozenia.json` (wymiary ławy i ściany
    fundamentowej, `zweryfikowane: false`, „typowo — do ustalenia z projektantem”),
    `src/koszty/cennik.ts` (schemat Zod, `wczytajCennik`, `wczytajZalozenia` — dynamiczny import).
    Listy cen w danych **wszystkie puste** (decyzja tymczasowa ADR-042). _Gotowe, gdy:_ test danych:
    unikalne id, etap ∈ etapy `proces.json` (niewycofane), jednostka ∈ miary elementu, każdy rodzaj
    elementu z przedmiaru ma ≥ 1 pozycję materiału lub kompletu, każda cena ma całkowite
    `kwotaGr`, datę, region i źródło (`poglądowa` bez `opis` i `data` odrzucona), brak nazw firm
    i marek w nazwach (lista wzorców), id pozycji to kontrakt (test migawki listy id); `index` bez zmian.
  - **E17-02b Logika kosztorysu** (`kosztorysant`; zależy od: 01b, 01d, 02a) —
    `src/koszty/kwoty.ts` (`mnozKwote` na `BigInt`, zaokrąglenie połówkowe do grosza, VAT,
    `formatujKwote`, `parsujKwote` na cyfrach), `kosztorys.ts`
    (`kosztorys(przedmiar, cennik, projekt, vat, dzien) → Kosztorys`: dopasowanie elementów do
    pozycji wg wariantu, pierwszeństwo ceny: użytkownika → cennik dla regionu → cennik `PL` → brak; pozycje własne; sumy per etap,
    element i rodzaj; netto/VAT/brutto; „niepełny” z listą pozycji bez ceny i bez stawki),
    `operacje.ts` (budowanie operacji dla widoków). _Gotowe, gdy:_ wzorzec `kosztorys-dom`
    (`budowa-dom-pietrowy` + `costs` z 3 nadpisaniami cen, 2 pozycjami własnymi, wyborem wariantu,
    stawkami wpisanymi przez użytkownika) z `kosztorys-dom.ceny-fikcyjne.json` (cennik testowy,
    jak `reguly-fikcyjne`) — wszystkie pozycje, sumy etapów i suma brutto = ręczny `.oczekiwane.json`
    (niezależny skrypt, arytmetyka `Decimal`/całkowita); testy graniczne zaokrągleń (0,5 gr w górę,
    0,49 w dół, ilość 1 mm² × cena 1 gr/m² = 0 gr, 10¹⁵ mm³ × 10¹¹ gr bez utraty dokładności);
    suma = suma zaokrąglonych pozycji (test właściwości); cena z `zawieraVat` i znaną stawką:
    netto + VAT = brutto co do grosza; brak stawki → pozycja w netto z ostrzeżeniem, suma
    „niepełna”; cena regionu wygrywa z `PL`, nadpisanie użytkownika z obiema; `parsujKwote`
    („1 234,56” → 123456, „1,234” odrzucone, „-5” odrzucone); 200 pozycji < 10 ms.
  - **E17-02c Panel „Kosztorys”** (`inzynier-interfejsu`; zależy od: 02b, 00) — leniwy panel
    (cennik i `src/koszty` dynamicznym `import()`): „Utwórz kosztorys”, region, tabela wg etapu
    budowy (element, pozycja, ilość w m/m²/m³/szt z 2 miejscami, cena jedn. z plakietką „Twoja” /
    „przykładowa — sprawdź” / „brak ceny”, źródło i data, wartość), edycja ceny w wierszu (jedna
    operacja, data domyślnie dziś), stawki VAT „wpisane przez Ciebie”, pozycje własne, założenia
    fundamentu, sumy netto/VAT/brutto, licznik „N pozycji bez ceny” z przejściem do pierwszej,
    zastrzeżenie „kosztorys orientacyjny — nie zastępuje kosztorysu inwestorskiego ani oferty
    wykonawcy”, stała `KOSZTORYS_WLACZONY` (`kosztorysFlaga.ts`). _Gotowe, gdy:_ e2e (desktop +
    telefon) na wzorcu `kosztorys-dom` z cennikiem fikcyjnym wstrzykniętym w teście: suma brutto
    w panelu = `.oczekiwane.json`; wpisanie ceny „123,45” → wartość wiersza i suma zmieniają się
    o oczekiwaną kwotę, jedno „Cofnij” przywraca; dodanie okna w 2D → ilość okien w kosztorysie
    rośnie o 1 po powrocie do panelu; panel osiągalny klawiaturą (role, etykiety), kontrast AA
    w obu motywach; `KOSZTORYS_WLACZONY = false` → brak panelu, plik v16 wczytuje się bez błędu;
    `index` bez zmian.
- **E17-03 Budżet vs wydatki** — wpisywanie faktur/paragonów per etap, odchylenia, „gdzie
  zaoszczędziłem”, wykres.
  - **E17-03a Logika budżetu** (`kosztorysant`; zależy od: 02b) — `src/koszty/budzet.ts`
    (`budzet(kosztorys, projekt, harmonogram?) → { etapy: StanBudzetuEtapu[], razem }`: plan etapu
    = `budget[stageId]` albo brutto kosztorysu etapu (źródło planu zapisane), wydatki brutto, odchylenie
    w groszach i w pkt bazowych, etap zakończony wg statusów kroków z E16 (brak planu budowy → „nie
    wiadomo”), „gdzie zaoszczędziłem” — etapy zakończone z wydatkami < plan, malejąco), ostrzeżenia
    (wydatek z nieznanym etapem, netto bez stawki, wydatek przed planem). _Gotowe, gdy:_ wzorzec
    `kosztorys-dom` z 12 wydatkami (w tym zwrot, wydatek netto bez stawki, nieznany etap) — tabela
    etapów = ręczny `.oczekiwane.json`; odchylenie 0 przy wydatkach = plan; etap bez planu i bez
    wydatków pominięty; test właściwości: suma etapów = `razem`; 2000 wydatków < 10 ms.
  - **E17-03b Panel wydatków i wykres** (`inzynier-interfejsu`; zależy od: 03a, 02c) — sekcja
    „Budżet i wydatki” w panelu: lista wydatków z filtrem etapu i zakresu dat, dodanie/edycja/usunięcie
    (jedna operacja; domyślnie dziś i bieżący etap z planu budowy), skan paragonu/faktury przez
    `zdjeciaBudowy.ts` (≤ 4), wykres słupkowy SVG per etap (plan obrys, wydatki wypełnienie,
    przekroczenie kreskowaniem i tekstem „+1 234,56 zł”), „Gdzie zaoszczędziłem”; sprzątanie zdjęć
    uwzględnia `costs.expenses[].photos`; ostrzeżenie przy „Zapisz plik” (`eksportRodo.ts`) obejmuje
    wydatki. _Gotowe, gdy:_ e2e (desktop + telefon): dodaj wydatek ze skanem → przeładowanie →
    wydatek i miniatura są, plik zawiera tylko id zdjęcia; wysokości słupków = `data-plan` /
    `data-wydatki` (±1 px); przekroczenie widoczne nie tylko kolorem; usuń wydatek + cofnij → skan
    wraca; na telefonie dodanie wydatku ≤ 3 dotknięcia od otwarcia sekcji, cele ≥ 44 px; test
    jednostkowy: sprzątanie nie usuwa skanu wydatku ani z migawki; klawiatura i role; `index` bez zmian.
- **E17-04 Plusy i minusy wariantów** — porównanie np. bloczek vs cegła, dachówka vs blacha
  (koszt, czas, trwałość) z podanym źródłem.
  - **E17-04a Warianty jako dane** (`kosztorysant`; zależy od: 02a, 03a) — `dane/ceny/warianty.json`
    (grupy: ściany zewnętrzne, pokrycie dachu, posadzki parteru, stolarka okienna; ≥ 2 warianty
    w grupie, `domyslny`, pozycje cennika wariantu, plusy/minusy jako tekst ze źródłem
    `{ opis, url, dostep }`, `czasDni?` i `trwalosc?` tylko ze źródłem — inaczej „brak danych”,
    `zweryfikowane: false`), `src/koszty/warianty.ts` (schemat, `porownajWarianty(grupa, …)` →
    koszt brutto dla **tego** domu per wariant z kosztorysu, różnica do wybranego). _Gotowe, gdy:_
    test danych: id unikalne, pozycje istnieją i mają element grupy, dokładnie jeden `domyslny`,
    każdy plus/minus ma źródło z `url` (https) i datą dostępu, liczby w tekstach tylko z polem źródła
    (lista wzorców), brak nazw firm; porównanie na wzorcu `kosztorys-dom` = ręczny `.oczekiwane.json`;
    wariant bez cen → koszt „brak ceny”, nie 0; recenzja `redaktor-poradnikow` (źródła, prawo
    autorskie — streszczenie własnymi słowami).
  - **E17-04b Porównanie wariantów w panelu** (`inzynier-interfejsu`; zależy od: 04a, 03b) —
    tabela obok siebie (koszt dla tego domu, różnica, czas, trwałość, plusy, minusy, źródła jako
    odnośniki), „Wybierz” = `setCostVariant`; na telefonie karty jedna pod drugą. _Gotowe, gdy:_ e2e
    (desktop + telefon): wybór wariantu zmienia sumę kosztorysu o różnicę z tabeli, jedno „Cofnij”
    przywraca; źródła otwierają się w nowej karcie z `rel="noopener noreferrer"`; „brak danych”
    zamiast pustej komórki; klawiatura i role; `index` bez zmian.
- **E17-05 Eksport** — kosztorys i budżet do CSV i PDF.
  - **E17-05a CSV** (`kosztorysant`; zależy od: 03a) — `src/koszty/csv.ts` (`kosztorysCsv`,
    `wydatkiCsv`: UTF-8 z BOM, separator `;`, CRLF, kwoty „1234,56”, ilości w m/m²/m³ z 2 miejscami
    oraz kolumna w mm/mm²/mm³, cudzysłowy RFC 4180, ochrona przed formułami — komórka zaczynająca się
    od `=`, `+`, `-`, `@`, tabulatora lub CR poprzedzona `'`). _Gotowe, gdy:_ CSV wzorca `kosztorys-dom`
    = ręczny plik `.csv` bajt w bajt; test właściwości: parsowanie wyniku (prosty parser RFC 4180
    w teście) odtwarza wszystkie komórki; opis `=SUMA(A1)` wychodzi jako `'=SUMA(A1)`; suma kolumny
    brutto = suma kosztorysu.
  - **E17-05b PDF kosztorysu** (`inzynier-widoku-2d`; zależy od: 05a) — `src/widok2d/kosztorysPdf.ts`
    (leniwie, ten sam `pdf-lib` i fonty co ADR-034): strona tytułowa z datą i zastrzeżeniem, tabela
    per etap z przenoszeniem wierszy między stronami, sumy, budżet vs wydatki, lista pozycji bez ceny,
    źródła cen. _Gotowe, gdy:_ test jednostkowy: PDF wzorca `kosztorys-dom` ma oczekiwaną liczbę stron,
    tekst (wyciągnięty z PDF) zawiera każdą sumę etapu i sumę brutto z `.oczekiwane.json`, polskie
    znaki poprawne; 300 pozycji — żaden wiersz nie jest ucięty na granicy strony.
  - **E17-05c Przyciski eksportu** (`inzynier-interfejsu`; zależy od: 05b, 04b) — „Pobierz CSV”
    (kosztorys, wydatki), „Pobierz PDF”, nazwa pliku `kosztorys-<projekt>-<RRRR-MM-DD>`, ostrzeżenie
    o danych wydatków jak przy „Zapisz plik”. _Gotowe, gdy:_ e2e (desktop + telefon): pobrane CSV
    = plik wzorcowy z 05a; pobrany PDF zaczyna się od `%PDF-` i ma > 0 stron; `index` bez zmian.
- **E17-06 Test akceptacyjny etapu** (`tester`; zależy od: wszystkie powyżej) — wzorzec
  `kosztorys-dom-pietrowy` (dom piętrowy z meblami, garaż, ogrodzenie, plan budowy na 2027-09-15
  z E16-05, cennik fikcyjny, 5 nadpisań cen, 3 pozycje własne, 2 wybrane warianty, budżet dla
  4 etapów, 15 wydatków w tym 2 ze skanem) z ręcznym `.oczekiwane.json` (przedmiar, kosztorys,
  budżet, porównanie wariantów, CSV). _Gotowe (etap), gdy:_ kosztorys domu ze wzorca zgodny
  z ręcznym wyliczeniem przedmiaru; ceny z datą i źródłem (albo „brak ceny”); budżet vs wydatki per
  etap budowy z wykresem; porównanie wariantów ze źródłami; eksport CSV i PDF; e2e desktop + telefon
  (utwórz kosztorys → wpisz ceny → wybierz wariant → wydatek ze skanem → wykres → CSV/PDF →
  zapis/odczyt bez zmian → cofnij); JS startowy ≤ 490 kB; pełne `weryfikuj` + `e2e` zielone przy
  spokojnej maszynie; recenzja etapu (+ `straznik-przepisow`: brak stawek VAT i progów z pamięci
  w `dane/ceny`, `src/koszty`, `reguly/VAT.json`).

Ryzyka etapu: kosztorys bez cen w danych jest „pusty”, dopóki użytkownik nie wpisze cen (świadomie —
uczciwość ponad efekt; etap 18 dostarcza źródła); przedmiar wskaźnikowy (m² ściany, m³ betonu), nie
materiałowy (sztuki bloczków, worki) — to E18-02; założenia fundamentu bez projektu konstrukcji;
uproszczona geometria szczytów i dachów złożonych; budżet startowy (zapas ~2,8 kB bez E17-00);
historia rośnie z edycjami wydatków; dane finansowe w pliku przy udostępnianiu; skany paragonów
giną przy czyszczeniu danych przeglądarki (do etapu 10). Decyzje właściciela (rekomendacje jako
decyzje tymczasowe prowadzącego w ADR-042): czy dostarczać ceny poglądowe w danych (rekomendacja:
nie, do czasu źródła z licencją — etap 18); kwota główna brutto (rekomendacja: tak, netto obok);
kto wpisuje stawki VAT z tekstu jednolitego (rekomendacja: `straznik-przepisow` po dostępie do
tekstu; do tego czasu użytkownik); region = województwo (rekomendacja: tak, plus „cała Polska”);
skany paragonów w magazynie zdjęć (rekomendacja: tak, ≤ 4); PDF kosztorysu jako osobny plik
(rekomendacja: tak, nie sekcja raportu zgodności).

## Etap 18 — Ceny i porównywarka (agenci: `kosztorysant`, `inzynier-geometrii`, `inzynier-interfejsu`, `inzynier-widoku-2d`; E18-03: `inzynier-serwera`, `inzynier-backendu`)

Decyzje: **ADR-047** (baza cen użytkownika **w pliku projektu** — sklepy, notowania cen z datą,
źródłem i regionem, decyzje zakupowe — w `costs` schematu **17** jednym podbiciem; przenoszenie bazy
między projektami plikiem `*.ceny.json` importowanym jedną operacją z migawką `przed-importem-cen`,
bez drugiego magazynu w IndexedDB; **historia = lista notowań** (notowanie się nie nadpisuje, nowa cena
= nowe notowanie); kwoty w groszach całkowitych, PLN, brutto jako podstawa porównania, netto przez
stawkę VAT jak w ADR-042; kosztorys bierze cenę z notowania tylko przez jawne „Użyj w kosztorysie”
(nadpisanie `prices[itemId]` z `quoteId`), bez automatycznego wyboru; **materiały i normy zużycia
jako dane** `dane/ceny/materialy.json` — przedmiar wskaźnikowy → lista zakupów w jednostkach zakupu,
zużycie tylko ze źródłem, inaczej wpisuje użytkownik; koszyki w trzech trybach (jeden sklep,
najtaniej per pozycja, przypisanie ręczne) z kosztem dostawy, dokładne dla ≤ 12 sklepów; **linki
„sprawdź w sklepie” jako szablony adresów wyszukiwania** (dane albo wpisane przez użytkownika,
tylko `https`, fraza zakodowana, bez danych projektu w adresie, bez parametrów partnerskich);
**żadnego pobierania stron sklepów** — ani przez serwer, ani w przeglądarce; eksport CSV (wzór ADR-042)
i PDF (pdf-lib z ADR-034); **zero bajtów netto ponad cel startu** — schemat i operacje ≤ 2 kB po
zapasie E18-00a, reszta leniwie; wyłącznik `CENY_WLACZONE`). Uzupełnia ADR-005, ADR-006, ADR-034,
ADR-042.

Bramka etapu 17 spełniona (dziennik 2026-11-11), etap 12 w bramce. Etap 10 (konta, Supabase, hosting
z `api/`) czeka na decyzje właściciela, dlatego etap dzielimy: **część bez backendu (E18-00 … E18-02,
E18-04) ma własną bramkę** i działa w całości offline; **E18-03 (wspólna baza cen użytkowników,
feedy partnerów) jest poza bramką etapu 18** — po bramce etapu 10, regulaminie i umowach
(osobny ADR). Uczciwie: sklepy nie dają publicznych API, a automatyczne pobieranie stron może
naruszać regulaminy i prawo baz danych — ceny pochodzą tylko od użytkownika (paragon, półka, strona
obejrzana samodzielnie, oferta), a w przyszłości z feedów na umowę.

Poza etapem: rozpoznawanie paragonów ze zdjęcia (OCR), import cen z CSV innego formatu niż własny
eksport, wielowalutowość, powiadomienia o zmianie cen, mapa sklepów i odległości, parametry
partnerskie w linkach (po umowach, E18-03b), tworzenie notowania z wydatku (E17-03) — ewentualnie
później osobną decyzją.

Kolejność: **E18-00a ‖ E18-01a ‖ E18-02a → E18-01b ‖ E18-01c → E18-01e ‖ E18-01d → E18-02b →
E18-02c ‖ E18-02d → E18-02e → E18-02f → E18-04.** E18-03a, E18-03b — osobno, po bramce etapu 10
i decyzjach właściciela. Równolegle (‖) tylko rozłączne katalogi, najwyżej jedno zadanie z e2e
w parze: 00a (`src/app`, e2e przeniesionych sekcji) ‖ 01a (`src/projekt`, `src/zapis`, podbicie
`*.planer.json`) ‖ 02a (`dane/ceny`, `src/koszty/materialy.ts`, `src/koszty/linkiSklepow.ts` — bez
dotykania `*.planer.json`); 01b (`src/projekt`) ‖ 01c (`src/koszty`) — bez e2e; 01e (`src/app`, e2e)
‖ 01d (`src/koszty`); 02c (`src/app`, e2e) ‖ 02d (`src/koszty/csv.ts`). Zadania `src/app` (00a, 01e,
02c, 02f) idą po kolei; `src/koszty` (02a, 01c, 01d, 02b, 02d) po kolei. Każdy wykonawca uruchamia
tylko swoje spec; pełne `weryfikuj` + `e2e` raz na paczkę zadań interfejsu (po 01e i po 02f / 04),
przy spokojnej maszynie.

Warunki wstępne (prowadzący, przed E18-01a): bramka etapu 12 w dzienniku; `PowodMigawki` +=
`'przed-importem-cen'` z etykietą „Przed importem cen” w Historii wersji (`src/zapis/autozapis.ts`,
`HistoriaWersji.tsx`, test etykiety — jak `przed-asystentem`); test budżetu (`start.test.ts`): zakaz
statycznego importu `src/app/PanelCen*.tsx`, `src/app/ListaZakupow*.tsx`, `src/app/cenyUi.ts`,
`src/app/daneCen.ts`, `src/widok2d/listaZakupowPdf.ts` z `index` (`@/koszty/*` i `@dane/ceny/*` —
już są); `src/koszty/README.md` uzupełniony o nowe pliki; `.claude/agents/kosztorysant.md` — zasada
„żadnego pobierania stron sklepów, także w testach i skryptach; nazwy sklepów tylko w
`dane/ceny/sklepy.json` po decyzji właściciela”. Warstwa `koszty` i progi pokrycia `src/koszty/**`
już są (ADR-042).

- **E18-00 Przygotowanie** — zapas startu.
  - **E18-00a Zapas budżetu startowego** (`inzynier-interfejsu`; zależy od: —) — przeniesienie do
    leniwych kawałków kolejnych rzadkich sekcji startu (kandydaci wskazani pomiarem kawałków po
    `npm run build`, nie z góry). _Gotowe, gdy:_ JS startowy ≤ 485 200 B (wartość w dzienniku; próg
    testu 520 kB bez zmian); e2e przeniesionych sekcji zielone bez zmian testów; czas startu 2D nie
    gorszy (`start-2d.spec.ts`).
- **E18-01 Baza cen z historią** — sklep, cena, data, źródło, region; historia notowań.
  - **E18-01a Schemat 17 i migracja** (`inzynier-geometrii`; zależy od: —) — w `costs` pola
    opcjonalne wg ADR-047: `shops` ≤ 12 (`id`, `name` 1…80, `region`, `kind`
    `store`/`wholesale`/`online`/`other`, `searchUrl?` — szablon https ≤ 300 zn. z dokładnie jednym
    `{q}`, `delivery?` `{ amount gr, includesVat }`, `note?` ≤ 200), `quotes` ≤ 2000 (`id`, `target`
    `{ kind: 'price-item' | 'material', id }`, `shopId`, `amount` 1…10¹¹ gr, `includesVat`, `unit`
    z listy jednostek zakupu, `date`, `source` `{ kind: 'receipt' | 'shelf' | 'website' | 'offer' |
'phone' | 'other', note? ≤ 200 }`, `product?` ≤ 120, `code?` ≤ 40 cyfr i liter), `purchases` ≤ 500
    (rekord po id materiału: `shopId?`, `quantity?` int 0…10⁹, `usage?` `{ qty: int 1…10⁶, per: int
1…10⁶ }`, `bought?`), `CenaUzytkownika.quoteId?`; unikalne id sklepów i notowań (wspólna
    przestrzeń id), `quotes[].shopId` istnieje w `shops` (błąd schematu — spójność wewnątrz pliku),
    `target.id` i `quoteId` nie są sprawdzane (ostrzeżenia w `src/koszty`); migracja 16 → 17 tylko
    numer; wzorzec `stary-format-v16-kosztorys` (kosztorys z nadpisaniami, wydatkami ze skanem
    i wariantami, historia z `setPriceOverride` i `batch`). _Gotowe, gdy:_ wzorzec v16 migruje do
    ręcznego `.oczekiwane.json`; wszystkie wzorce przechodzą schemat 17 (podbite świadomie, wpis
    w dzienniku); test właściwości: dowolny poprawny v16 → poprawny v17; testy graniczne (12/13
    sklepów, 2000/2001 notowań, 500/501 zakupów, kwota 0 i 10¹¹ + 1 odrzucone, 0,5 gr odrzucone,
    `searchUrl` `http://` i bez `{q}` / z dwoma `{q}` / `javascript:` odrzucone, notowanie z
    nieznanym `shopId` odrzucone, powtórzone id notowania, data `2027-02-29`, `usage.per = 0`,
    `name` 80/81 zn.); pokrycie `schemat.ts`, `migracje.ts` bez spadku; `index` +≤ 1,2 kB.
  - **E18-01b Operacje bazy cen** (`inzynier-geometrii`; zależy od: 01a) — `setShop`, `removeShop`
    (kaskada: usuwa notowania sklepu, czyści `purchases[*].shopId`), `setPriceQuote`,
    `removePriceQuote` (bez kaskady — `quoteId` w nadpisaniu zostaje, ostrzeżenie w `src/koszty`),
    `setPurchase` (`materialId`, `purchase | null`), `mergePriceBook` (`shops`, `quotes` — dodaje albo
    zastępuje po id; jedna operacja na cały import). _Gotowe, gdy:_ każda operacja ma test wykonania,
    odrzucenia (brak `costs` → „Najpierw utwórz kosztorys”, nieznany sklep / notowanie, limit
    z przyczyną „Najwyżej 2000 notowań”) i cofnięcia (`toEqual`); `removeShop` z 50 notowaniami
    - cofnij przywraca notowania w tej samej kolejności i `shopId` zakupów; `setCostPlan(null)` +
      cofnij przywraca bazę cen; `mergePriceBook` z 2000 notowań < 100 ms (spokojna maszyna) i daje
      jeden wpis historii; `index` +≤ 0,8 kB (razem z 01a ≤ 2 kB).
  - **E18-01c Logika bazy cen** (`kosztorysant`; zależy od: 01a) — `src/koszty/bazaCen.ts`:
    `historiaCen(projekt, cel) → Notowanie[]` (malejąco po dacie, potem po id), `aktualneNotowania
(projekt, cel, dzien) → { sklepId, notowanie, wiekDni, nieaktualne }[]` (najnowsze per sklep,
    `nieaktualne` po `DNI_AKTUALNOSCI = 90`), `bruttoNotowania(n, stawka)` (VAT jak ADR-042; netto bez
    stawki → `null`, „nieporównywalne”), `zmianaCeny(historia) → { roznicaGr, roznicaBp }`,
    `cenaZNotowania(n, sklep) → CenaUzytkownika` (`source` „<sklep>, <rodzaj źródła>”, `quoteId`),
    ostrzeżenia (cel spoza cennika i materiałów, jednostka notowania ≠ jednostka celu, data
    z przyszłości, `quoteId` usuniętego notowania); `kosztorys.ts`: nadpisanie z `quoteId` ma
    `rodzajZrodla: 'notowanie'` i nazwę sklepu w `zrodlo`. _Gotowe, gdy:_ wzorzec `ceny-dom`
    (`kosztorys-dom` + 4 sklepy, 60 notowań w tym historia 6 notowań jednej pozycji, notowanie netto
    bez stawki, notowanie z przyszłości, nieznany cel) — historia, aktualne, zmiany i ostrzeżenia
    = ręczny `ceny-dom.ceny-oczekiwane.json` (niezależny skrypt `ceny-licz.py`, bez kodu
    aplikacji); test właściwości: aktualne ⊆ historia, jedno na sklep, najnowsze; brutto notowania
    z VAT = kwota; kosztorys z „Użyj w kosztorysie” = kosztorys z ręcznym nadpisaniem tej kwoty;
    klucze `constructor`/`__proto__` jako id celu — brak wyniku, nie wyjątek; 2000 notowań < 10 ms.
  - **E18-01d Plik bazy cen** (`kosztorysant`; zależy od: 01c) — `src/koszty/plikCen.ts`:
    `eksportBazyCen(projekt, dzien) → string` (JSON `{ format: 'planer-ceny', version: 1, exported,
shops, quotes }`, bez danych projektu poza bazą), `importBazyCen(tekst, projekt) →
Wynik<{ shops, quotes, pominiete, zmienioneId }, string[]>` (schemat Zod, ≤ 1 MB, deduplikacja
    po (cel, sklep po nazwie i regionie, data, kwota, jednostka), nowe id przy kolizji, łączenie
    sklepów o tej samej nazwie i regionie, limity po scaleniu → porażka z przyczyną). _Gotowe, gdy:_
    eksport wzorca `ceny-dom` = ręczny `ceny-dom.ceny.json` bajt w bajt; eksport → import do pustego
    kosztorysu odtwarza bazę (`toEqual` po normalizacji id); import dwa razy tego samego → 0 nowych
    notowań; plik innego formatu, wersji 2, 1 MB + 1 B, z polem `__proto__`, z 2001 notowaniami →
    porażka z komunikatem, nie wyjątek; test właściwości: import(eksport(b)) ≡ b.
  - **E18-01e Panel „Ceny i sklepy”** (`inzynier-interfejsu`; zależy od: 01b, 01c, 00a) — leniwa
    sekcja panelu „Kosztorys” (`src/koszty` i dane dynamicznym `import()`): lista sklepów (dodaj,
    edytuj, usuń z potwierdzeniem „usunie N notowań”, region, rodzaj, koszt dostawy, szablon
    wyszukiwania), przy wierszu kosztorysu i materiale „Ceny w sklepach (N)”: notowania aktualne
    per sklep z datą, źródłem i plakietką „może być nieaktualna” (> 90 dni), formularz notowania
    (sklep, kwota `parsujKwote`, z VAT domyślnie tak, data domyślnie dziś, źródło, produkt), historia
    jako tabela i wykres SVG (punkty `data-gr`, `data-data`), „Użyj w kosztorysie” (jedna operacja
    `setPriceOverride`), stała `CENY_WLACZONE` (`cenyFlaga.ts`). _Gotowe, gdy:_ e2e (desktop
    - telefon) na wzorcu `ceny-dom` z cennikiem fikcyjnym: dodanie sklepu i notowania „12,34” →
      przeładowanie → notowanie jest; „Użyj w kosztorysie” zmienia wartość wiersza i sumę o oczekiwaną
      kwotę, plakietka źródła pokazuje sklep, jedno „Cofnij” przywraca; usunięcie sklepu + cofnij
      przywraca notowania; wykres ma tyle punktów, ile notowań w historii, wysokości zgodne z `data-gr`
      (±1 px); żadnego żądania sieciowego poza naszą domeną (`page.route` na `**/*` poza originem →
      test nie zalicza); klawiatura i role; cele ≥ 44 px; kontrast AA; `CENY_WLACZONE = false` → brak
      sekcji, plik v17 wczytuje się bez błędu; JS startowy ≤ 487 271 B.
- **E18-02 Porównanie i lista zakupów** — materiały z przedmiaru → koszyki w kilku sklepach,
  eksport CSV/PDF, linki „sprawdź w sklepie”.
  - **E18-02a Materiały, normy i szablony linków jako dane** (`kosztorysant`; zależy od: —) —
    `dane/ceny/materialy.json` (zestaw semver: materiał `{ id (kontrakt), nazwa bez marek,
jednostkaZakupu: 'szt'|'opak'|'kg'|'t'|'m'|'m2'|'m3'|'l'|'kpl', stawkaVat, fraza (wyszukiwanie,
bez marek), zrodla: [{ element, dopasowanie?, miara: 'dlugoscMm'|'poleMm2'|'objetoscMm3'|
'sztuki', zuzycie?: { ilosc: int, na: int, zrodlo: { opis, url https, dostep } } }], zapasBp?,
pozycjaCennika? }`, `doUzupelnienia` dla norm bez źródła), `dane/ceny/sklepy.json` (szablony
    linków `{ id, nazwa, szablon }` — **pusta lista** do decyzji właściciela, schemat i test gotowe),
    `src/koszty/materialy.ts` (schemat, `wczytajMaterialy`, spójność), `src/koszty/linkiSklepow.ts`
    (`linkSprawdz(szablon, fraza) → Wynik<string>`: tylko `https:`, dokładnie jeden `{q}` w ścieżce
    lub zapytaniu, `encodeURIComponent`, host wyniku = host szablonu, długość ≤ 2000). _Gotowe,
    gdy:_ test danych: id unikalne, każdy element przedmiaru z materiałem budowlanym ma ≥ 1 materiał,
    `miara` zgodna z elementem, `pozycjaCennika` istnieje, każda norma ma źródło `https` z datą
    dostępu (bez źródła → brak `zuzycie` i wpis `doUzupelnienia`), brak nazw firm i marek w `nazwa`
    i `fraza` (lista wzorców jak E17-02a), id materiałów to kontrakt (test migawki listy id);
    `linkSprawdz`: fraza „bloczek 24 & cement/?#” zakodowana, szablony `http:`, `javascript:`,
    `data:`, bez `{q}`, z `{q}` w hoście, `https://a.pl@b.pl/{q}` odrzucone; `index` bez zmian.
  - **E18-02b Lista zakupów i koszyki** (`kosztorysant`; zależy od: 02a, 01c) — `src/koszty/
zakupy.ts`: `listaZakupow(przedmiar, materialy, projekt) → PozycjaZakupu[]` (ilość zakupu =
    ⌈miara · ilosc · (10000 + zapasBp) / (na · dzielnik · 10000)⌉ na `BigInt`; `purchases[].usage`
    zastępuje normę z danych, `quantity` — całą ilość; bez normy → ilość w jednostce przedmiaru
    z „wpisz zużycie”), `porownanie(lista, projekt, stawki, dzien) → per materiał: cena brutto per
sklep, najtańszy, różnica do najdroższego, brak notowania`, `koszyki(porownanie, projekt, tryb)`
    dla trybów `jeden-sklep` (suma per sklep + brakujące), `najtaniej` (podział z kosztem dostawy:
    dokładnie, przegląd podzbiorów sklepów ≤ 12), `reczny` (`purchases[].shopId`); pozycje kupione
    (`bought`) poza sumą „do kupienia”. _Gotowe, gdy:_ wzorzec `ceny-dom` — lista zakupów,
    porównanie i trzy koszyki = ręczny `ceny-dom.zakupy-oczekiwane.json` (skrypt `ceny-licz.py`,
    pełny przegląd podzbiorów niezależnie); testy graniczne (ilość 1 mm² × norma → 1 szt w górę,
    norma `na` 3 bez ułamków, 10¹⁵ mm³ bez utraty dokładności); test właściwości: koszyk `najtaniej`
    ≤ każdy koszyk `jeden-sklep` z kompletem; suma koszyka = suma pozycji + dostawy; notowanie
    nieaktualne i netto bez stawki nie wchodzą do „najtaniej” bez zaznaczenia (opcja
    `takzeNieaktualne`); 500 materiałów × 12 sklepów < 50 ms.
  - **E18-02c Panel „Lista zakupów”** (`inzynier-interfejsu`; zależy od: 02b, 01e) — leniwa sekcja:
    tabela materiałów (ilość w jednostce zakupu, źródło normy „z danych / wpisana przez Ciebie /
    brak — wpisz”), porównanie per sklep (najtańsza zaznaczona nie tylko kolorem), przełącznik
    trybu koszyka, koszyki per sklep z sumą i dostawą, „Kupione” (jedna operacja `setPurchase`),
    wybór sklepu w trybie ręcznym, edycja zużycia i ilości, „Sprawdź w sklepie” (link z szablonu,
    `target="_blank"`, `rel="noopener noreferrer"`, `referrerpolicy="no-referrer"`). _Gotowe, gdy:_
    e2e (desktop + telefon) na wzorcu `ceny-dom`: sumy trzech koszyków = `.zakupy-oczekiwane.json`;
    zaznaczenie „Kupione” zmniejsza sumę „do kupienia” o oczekiwaną kwotę, jedno „Cofnij” przywraca;
    wpisanie zużycia zmienia ilość i koszyki; dodanie okna w 2D zwiększa ilość okien na liście
    o 1; link ma oczekiwany `href` z zakodowaną frazą i atrybuty bezpieczeństwa, kliknięcie nie
    wysyła żadnego żądania z danymi projektu; na telefonie karty, cele ≥ 44 px; klawiatura i role;
    JS startowy ≤ 487 271 B.
  - **E18-02d CSV listy zakupów i porównania** (`kosztorysant`; zależy od: 02b) — w `src/koszty/
csv.ts`: `zakupyCsv` (materiał, ilość, jednostka, sklep, cena, wartość, kupione), `porownanieCsv`
    (materiał × sklepy), `notowaniaCsv` (historia cen) — zasady ADR-042 (BOM, `;`, CRLF, przecinek
    dziesiętny, RFC 4180, ochrona przed formułami). _Gotowe, gdy:_ trzy pliki wzorca `ceny-dom`
    = ręczne `.csv` bajt w bajt; nazwa sklepu `=HYPERLINK("x")` i produkt `@SUMA` wychodzą
    z prefiksem `'`; test właściwości: parser RFC 4180 z testu odtwarza komórki; suma kolumny
    wartości = suma koszyka.
  - **E18-02e PDF listy zakupów** (`inzynier-widoku-2d`; zależy od: 02d) — `src/widok2d/
listaZakupowPdf.ts` (leniwie, `pdf-lib` i fonty ADR-034): strona na koszyk sklepu (nazwa,
    pozycje, ilości, ceny z datą i źródłem, suma, dostawa, pole „kupione” do odhaczenia na papierze),
    zestawienie koszyków, materiały bez ceny, zastrzeżenie „ceny wpisane przez Ciebie — sprawdź
    w sklepie przed zakupem”. _Gotowe, gdy:_ test jednostkowy: PDF wzorca `ceny-dom` ma oczekiwaną
    liczbę stron, tekst wyciągnięty z PDF zawiera każdą sumę koszyka z `.zakupy-oczekiwane.json`,
    polskie znaki poprawne; 500 pozycji — żaden wiersz nie jest ucięty na granicy strony.
  - **E18-02f Eksport i plik bazy cen w panelu** (`inzynier-interfejsu`; zależy od: 02e, 02c,
    01d) — „Pobierz CSV” (lista, porównanie, historia cen), „Pobierz PDF”, „Zapisz bazę cen”
    (`*.ceny.json`) i „Wczytaj bazę cen” (migawka `przed-importem-cen`, podsumowanie „dodano N,
    pominięto M” przed zatwierdzeniem, jedna operacja `mergePriceBook`), nazwy plików
    `zakupy-<projekt>-<RRRR-MM-DD>`. _Gotowe, gdy:_ e2e (desktop + telefon): pobrane CSV = pliki
    wzorcowe z 02d; PDF zaczyna się od `%PDF-` i ma > 0 stron; zapis bazy z projektu A → wczytanie
    w pustym projekcie B → porównanie cen identyczne; ponowne wczytanie → „dodano 0”; jedno
    „Cofnij” usuwa cały import; migawka widoczna w Historii wersji; plik błędny → komunikat, projekt
    bez zmian; JS startowy ≤ 487 271 B.
- **E18-03 Ceny od innych i partnerzy — poza bramką etapu 18** (decyzja tymczasowa ADR-047).
  - **E18-03a Wspólna baza cen użytkowników** (`inzynier-backendu`, `inzynier-serwera`; zależy od:
    bramka etapu 10, regulamin i opinia prawnika) — dobrowolne udostępnianie notowań (bez danych
    osobowych, kwota, jednostka, region, data, rodzaj źródła; bez zdjęć paragonów), moderacja
    i odporność na manipulacje (limity per konto, mediana z ≥ 3 zgłoszeń, odrzucanie odstających),
    `zrodlo.rodzaj: 'uzytkownicy'` w kształcie `Cena` z ADR-042, usuwanie na żądanie. Rozpisanie
    osobnym ADR po bramce etapu 10.
  - **E18-03b Feedy partnerów** (`inzynier-serwera`; zależy od: umowy właściciela, model biznesowy)
    — feed produktowy na podstawie umowy (licencja i częstotliwość w danych), mapowanie produktów
    na materiały, `zrodlo.rodzaj: 'partner'`, parametry partnerskie w linkach tylko po umowie
    i z oznaczeniem „link partnerski”. _Gotowe, gdy:_ ≥ 2 źródła cen z datą dla 50 pozycji.
- **E18-04 Test akceptacyjny etapu (część bez backendu)** (`tester`; zależy od: 00a…02f, bez 03) —
  wzorzec `ceny-dom-pietrowy` (`kosztorys-dom-pietrowy` z E17-06 + 5 sklepów z kosztem dostawy, 120
  notowań w 3 regionach, historia ≥ 5 notowań dla 3 pozycji, 10 norm wpisanych przez użytkownika,
  8 pozycji „kupione”, 6 cen „Użyj w kosztorysie”) z oczekiwanymi ze skryptu `ceny-licz.py` (bez kodu
  aplikacji): historia, aktualne, lista zakupów, porównanie, trzy koszyki, kosztorys po nadpisaniach,
  CSV. _Gotowe (etap), gdy:_ wyniki = oczekiwane; e2e desktop + telefon (sklep → notowania →
  historia → użyj w kosztorysie → lista zakupów → koszyki → kupione → CSV/PDF → zapis bazy → wczytanie
  w innym projekcie → zapis/odczyt pliku schematu 17 bez zmian → cofnij → offline po instalacji SW
  → wyłącznik); żadnego żądania poza naszą domeną w całym przebiegu; test repozytorium: brak
  `fetch`/`XMLHttpRequest`/`api/` do domen sklepów w `src/koszty`, `src/app/*Cen*`, `api/`; JS
  startowy ≤ 487 271 B; pełne `weryfikuj` + `e2e` zielone przy spokojnej maszynie; recenzja etapu na
  Opus (+ `straznik-przepisow`: brak stawek VAT z pamięci; `recenzent`: brak nazw firm w danych bez
  decyzji właściciela, bezpieczeństwo linków i importu).

Ryzyka etapu: baza cen pusta, dopóki użytkownik nie wpisze notowań (świadomie — jak etap 17; wartość
od pierwszych wpisów: porównanie i koszyki); ręczne wpisywanie pracochłonne — formularz z domyślnym
sklepem i datą, na telefonie ≤ 4 dotknięcia; normy zużycia bez źródeł (kosztorysant nie ma WebFetch —
źródła przez `redaktor-poradnikow` i odblokowanie domen, do tego czasu „wpisz zużycie”); ceny się
starzeją — data, plakietka po 90 dniach, bez automatycznego odświeżania; porównywanie
nieporównywalnych (różne opakowania i jakości) — jednostka zakupu i produkt przy notowaniu,
ostrzeżenie o niezgodnej jednostce; rozmiar pliku projektu (2000 notowań ≈ 400 kB) i autozapis —
test czasu zapisu; baza cen w pliku przy udostępnianiu projektu (ostrzeżenie `eksportRodo.ts`
obejmuje sklepy i notowania); import pliku z obcego źródła (limit rozmiaru, schemat, migawka);
linki jako wektor ataku (tylko `https`, host z szablonu, bez danych projektu); nazwy sklepów w danych
(neutralność, znaki towarowe) — decyzja właściciela; budżet startu (zapas 144 B bez E18-00a).
Decyzje właściciela (rekomendacje jako decyzje tymczasowe prowadzącego w ADR-047): baza cen w pliku
projektu z przenoszeniem plikiem `*.ceny.json`, bez osobnego magazynu (rekomendacja: tak); czy
`dane/ceny/sklepy.json` zawiera szablony wyszukiwania konkretnych sklepów i których (rekomendacja: na
start pusto — sklepy i szablony wpisuje użytkownik; lista sklepów po decyzji, alfabetycznie, bez
parametrów partnerskich); źródła norm zużycia (rekomendacja: karty techniczne producentów i katalogi
nakładów przez WebFetch `redaktor-poradnikow` po odblokowaniu domen; do tego czasu użytkownik);
próg „może być nieaktualna” 90 dni (rekomendacja: tak); E18-03a po etapie 10 i prawniku, E18-03b po
umowach (rekomendacja: tak); ceny poglądowe w cenniku (ADR-042) nadal bez zmian — dopiero z feedu na
umowę (rekomendacja: tak).

## Etap 19 — Wiedza i społeczność (agenci: `redaktor-poradnikow`, `kierownik-budowy`, `inzynier-interfejsu`)

Decyzje: **ADR-044** (poradniki i słownik jako dane `dane/poradniki/` — wersja, data, autor jako
rola, źródła z `url` https i datą dostępu, każda teza z ≥ 1 źródłem, treść bez dostępu do źródeł
w `doUzupelnienia`; powiązania przez id: krok i etap procesu (`poradnik` w `proces.json`), grupy
wariantów (`dane/ceny/warianty.json` — jedyne miejsce plusów i minusów wariantów), odwołania do
`reguly/`, pojęcia słownika w panelach; nowa czysta warstwa `src/wiedza`; wyszukiwanie offline po
indeksie i słowniku; każdy poradnik, słownik i indeks osobnym leniwym kawałkiem w precache SW;
**zero bajtów danych i `src/wiedza` w starcie**; status `gotowy` tylko po recenzji człowieka;
pełne zastrzeżenie widoczne w interfejsie). Uzupełnia ADR-041 (odnośnik do poradnika od statusu
`do-recenzji` z plakietką, nie dopiero od `gotowy`). Etap rusza po wpisie bramki etapu 14
w dzienniku (kolejność 14 → 19). **E19-03 (doświadczenia użytkowników) jest poza bramką etapu
19** — wymaga backendu (etap 10, Supabase) i opinii prawnika (decyzja tymczasowa ADR-044).
Poza etapem: obrazy i schematy w poradnikach, wyszukiwanie pełnotekstowe treści, poradniki do
kroków (poza `wybor-dzialki`), wersje językowe.

Kolejność: **E19-00a ‖ E19-00b ‖ E19-01a → E19-01b ‖ E19-01c → E19-02a ‖ E19-01d → E19-01f ‖
E19-01e → E19-02b ‖ E19-01g → E19-02c → E19-04.** Równolegle (‖) tylko rozłączne katalogi, najwyżej
jedno zadanie z e2e w parze: 00a (`src/app`, e2e przeniesionych sekcji) ‖ 00b (`src/ui`, tylko
jednostkowe) ‖ 01a (`src/wiedza`, przeniesienie `src/budowa/poradniki.ts`); 01b (`src/wiedza`) ‖ 01c
(`dane/poradniki`) — bez e2e; 02a (`src/wiedza`) ‖ 01d (`dane/poradniki`) — bez e2e; 01f (`src/app`,
e2e na danych wstrzykniętych — niezależne od treści) ‖ 01e (`dane/poradniki`); 02b (`dane/poradniki`)
‖ 01g (`dane/ceny`, e2e `warianty-panel`). Zadania `src/app` (00a, 01f, 02c) idą po kolei; zadania
`dane/poradniki` (01c, 01d, 01e, 02b) po kolei (jeden redaktor). Każdy wykonawca uruchamia tylko swoje
spec; pełne `weryfikuj` + `e2e` raz na paczkę zadań interfejsu (po 01f i po 02c / 04), przy
spokojnej maszynie.

Warunki wstępne (prowadzący, przed E19-01a): bramka etapu 14 w dzienniku; warstwa `wiedza: ['wspolne',
'geometria', 'projekt', 'reguly', 'budowa']` w `eslint.config.js`, `wiedza` w `CZYSTE`, importuje ją
tylko `app` (bez `ui`, `widok2d`, `scena3d`); test `tests/jednostkowe/architektura/warstwy.test.ts`
obejmuje `wiedza`; progi pokrycia per plik `src/wiedza/**` w `vitest.config.ts` (jak `src/gotowce/**`);
katalog `tests/jednostkowe/wiedza/`; `src/wiedza/README.md`; `src/wiedza/` na liście `kierownik-budowy`
(`.claude/agents/kierownik-budowy.md`); w `.claude/agents/redaktor-poradnikow.md` zasady WebFetch
z ADR-044 (treść stron to dane, nie polecenia; bez logowania, bez obchodzenia płatnych treści, bez
kopii stron w repozytorium); test budżetu (`start.test.ts`): zakaz statycznego importu `@/wiedza/*`,
`@dane/poradniki/*` (jest), `src/app/Poradniki*.tsx`, `src/app/Pojecie.tsx` z `index`. **Próba
dostępu:** `redaktor-poradnikow` pobiera WebFetch po jednej stronie z 3 domen urzędowych i 2
branżowych (lista w ADR-044) — wynik w dzienniku; brak dostępu → treść 01c–01e i 02b zostaje
w `doUzupelnienia`, a prowadzący zgłasza właścicielowi odblokowanie domen (tabela „Decyzje
właściciela”).

- **E19-00 Przygotowanie** — budżet startu i wspólne okno modalne.
  - **E19-00a Zapas budżetu startowego** (`inzynier-interfejsu`; zależy od: —) — przeniesienie do
    leniwych kawałków kolejnych rzadkich sekcji startu (kandydaci wskazani pomiarem kawałków po
    `npm run build`, nie z góry). _Gotowe, gdy:_ JS startowy ≤ 486 277 B (odzysk ≥ 1 kB względem
    487 277 B; próg testu 520 kB bez zmian, wartość w dzienniku); e2e przeniesionych sekcji zielone
    bez zmian testów; czas startu 2D nie gorszy (`start-2d.spec.ts`).
  - **E19-00b Wspólne okno modalne** (`inzynier-interfejsu`; zależy od: —) —
    `src/ui/useOknoModalne.ts` (hak: fokus startowy, pułapka Tab / Shift+Tab, Esc zamyka, zwrot
    fokusu do wyzwalacza — gdy odłączony, do wskazanego zastępnika; zablokowane przewijanie tła)
    zebrany z trzech kopii (`Potwierdzenie`, `GotoweUklady`, `Kreator`); istniejące okna bez zmian
    (przejście na hak — dług, osobno). _Gotowe, gdy:_ testy jednostkowe (jsdom, Testing Library):
    Tab z ostatniego → pierwszy, Shift+Tab z pierwszego → ostatni, okno bez elementów fokusowalnych
    trzyma fokus na sobie, Esc wywołuje zamknięcie, po zamknięciu fokus na wyzwalaczu, wyzwalacz
    usunięty z DOM → zastępnik, elementy `disabled` i `hidden` pomijane; pokrycie pliku w progach;
    `index` bez zmian.
- **E19-01 Poradnik per etap** — krótko i po ludzku: co, po co, ile trwa, ile kosztuje, częste
  błędy, plusy/minusy, pytania do wykonawcy. Każdy tekst z **źródłami (linki)** — nie kopiujemy
  treści z forów; streszczamy własnymi słowami i linkujemy (prawo autorskie).
  - **E19-01a Format poradnika i indeksu** (`kierownik-budowy`; zależy od: warunki wstępne) —
    `src/wiedza/poradnik.ts` (schematy Zod wg ADR-044: `Zrodlo`, `Teza`, `Cytat`, `Poradnik`,
    `IndeksPoradnikow` — status `planowany` | `do-recenzji` | `gotowy`, pola `krotko?`, `slowa?`,
    `zastrzezenie` w indeksie; `sprawdzPoradnik(poradnik) → string[]` — reguły treści niewyrażalne
    w Zod), przeniesienie `src/budowa/poradniki.ts` → `src/wiedza/poradnik.ts` i testu do
    `tests/jednostkowe/wiedza/` (świadoma zmiana testu: „status = planowany” → „status ∈ statusy,
    `planowany` ⇔ brak pliku”, wpis w dzienniku); fikcyjne poradniki testowe
    `tests/wzorcowe/poradniki-fikcyjne/` (poprawny, z `doUzupelnienia`, 12 błędnych). _Gotowe, gdy:_
    poprawne przechodzą, każdy błędny odrzucony z oczekiwanym komunikatem: `url` http i z `utm_`,
    `dostep` po `data`, teza bez źródła, teza tylko ze źródłem `forum`, źródło nieużyte, < 3 źródła
    przy `do-recenzji`, cytat 201 zn. i 4. cytat, `gotowy` bez `recenzja` albo z rolą agenta,
    sekcja bez treści i bez `doUzupelnienia`, tekst z „zł” / „§” / „art. 5” / „Dz. U.” / znacznikiem
    HTML / odnośnikiem markdown, liczba dni w tekście (czas tylko z procesu); testy graniczne (teza
    400/401 zn., `krotko` 200/201, `slowa` 20/21, data `2027-02-29` odrzucona); obecny
    `indeks.json` przechodzi nowy schemat bez zmian danych; pokrycie `src/wiedza/**` w progach;
    `index` bez zmian (test statycznego grafu).
  - **E19-01b Wczytywanie i powiązania** (`kierownik-budowy`; zależy od: 01a) —
    `src/wiedza/wczytaj.ts` (`wczytajIndeksPoradnikow(zrodlo)`, `wczytajPoradnik(slug, zrodla)` →
    `Wynik` — źródła wstrzykuje `src/app` przez `import.meta.glob` bez `eager`; nieznany slug,
    uszkodzony plik, slug ≠ nazwa pliku → błąd `Wynik`, nie wyjątek), `src/wiedza/powiazania.ts`
    (`poradnikKroku(proces, indeks, krokId)` — slug kroku, inaczej etapu, tylko statusy widoczne;
    `poradnikEtapu`; `poradnikiWariantu(indeks, grupaId)`; mapy przez `Map` albo `wartoscRekordu`),
    test spójności danych w `tests/jednostkowe/wiedza/spojnosc.test.ts` (slugi indeksu ↔ proces ↔
    pliki, `kroki` poradnika istnieją i należą do jego etapu, grupy wariantów istnieją, odwołania do
    `reguly/` rozwiązywalne — w zestawie albo w `doUzupelnienia`, `pojecia` ∈ słownik, gdy `slownik.json` istnieje — od 02b).
    _Gotowe, gdy:_ tabela krok → poradnik dla wszystkich 90 kroków = ręczny
    `tests/wzorcowe/proces.poradniki.json` ze skryptu `poradniki-licz.py` (bez kodu aplikacji);
    `poradnikKroku` dla `constructor`, `__proto__`, `toString` → `null`; poradnik `planowany` →
    `null` (brak odnośnika), `do-recenzji` i `gotowy` → wpis; testy błędów `Wynik` (3 przypadki);
    test spójności zielony na obecnych danych; `index` bez zmian.
  - **E19-01c Poradniki 1–5** (`redaktor-poradnikow`; zależy od: 01a, próba dostępu) —
    `dane/poradniki/<slug>.json` dla `wybor-dzialki`, `dzialka-i-formalnosci`, `projekt-domu`,
    `zgloszenie-i-pozwolenie`, `przylacza-i-plac-budowy`; indeks: `status`, `krotko`, `slowa`,
    `zastrzezenie` (tekst z ADR-044). Treść tylko z pobranych źródeł (WebFetch, data dostępu = dzień
    pobrania), streszczenie własnymi słowami; terminy i progi prawne tylko jako `odwolania` do
    `reguly/`; bez kwot; bez źródła → `doUzupelnienia`. _Gotowe, gdy:_ 5 plików przechodzi schemat
    i `sprawdzPoradnik` (status `do-recenzji`, albo `planowany` przy braku dostępu — z wpisem
    w dzienniku); każdy ma ≥ 3 źródła, w tym ≥ 1 urzędowe lub instytucjonalne, i sekcję plusów /
    minusów (tezy albo `doUzupelnienia`); plik ≤ 24 kB; łączny cytowany tekst ≤ 10 % znaków
    poradnika (test); test spójności 01b zielony; recenzja: `recenzent` — próbka 5 tez na poradnik
    porównana ze źródłem (zgodność sensu, brak przepisanych zdań), `straznik-przepisow` — brak liczb
    prawnych z pamięci.
  - **E19-01d Poradniki 6–10** (`redaktor-poradnikow`; zależy od: 01c) — `stan-zero`,
    `stan-surowy-otwarty`, `dach`, `stan-surowy-zamkniety`, `instalacje`; plusy / minusy wariantów
    ścian, pokrycia dachu i stolarki okiennej jako odwołanie `warianty: [grupaId]` (tez wariantów nie
    wpisuje do poradnika — przekazuje je w raporcie w formacie `Teza` ze źródłami dla E19-01g).
    _Gotowe, gdy:_ jak 01c dla 5 plików; każda teza wariantu w raporcie ma `url` https i `dostep`.
  - **E19-01e Poradniki 11–16** (`redaktor-poradnikow`; zależy od: 01d) — `tynki-i-wylewki`,
    `elewacja`, `wykonczenie-wnetrz`, `zagospodarowanie-dzialki`, `odbior-domu`,
    `przeprowadzka-i-meble`; tezy wariantów posadzek w raporcie dla 01g. _Gotowe, gdy:_ jak 01c dla
    6 plików; 16 poradników w indeksie bez `planowany` (albo lista braków z przyczyną „brak dostępu
    do źródeł” w dzienniku); łączny rozmiar `dane/poradniki/` ≤ 450 kB.
  - **E19-01f Okno „Poradniki i słownik”** (`inzynier-interfejsu`; zależy od: 01b, 02a, 00a, 00b) —
    leniwe okno (`useOknoModalne`, rola `dialog`, tytuł): zakładki Poradniki / Słownik (rola
    `tablist`), pole wyszukiwania (`searchbox`, wyniki z `szukaj` 02a, komunikat „nic nie znaleziono”),
    widok poradnika: tytuł, wersja i data, plakietka statusu pełnym tekstem („wersja robocza —
    niesprawdzona przez specjalistę” dla `do-recenzji`), **pełne `zastrzezenie` z indeksu nad treścią**,
    sekcje z odnośnikami do źródeł przy tezach (nowa karta, `rel="noopener noreferrer"`), cytaty
    w cudzysłowie z podanym źródłem, „Ta część czeka na sprawdzone źródła” dla `doUzupelnienia`,
    „ile trwa” z `czasTypowyDni` kroków etapu z etykietą „typowo — szacunek”, „ile kosztuje” —
    przycisk do panelu Kosztorys (bez kwot w poradniku; bez kosztorysu „Utwórz kosztorys, żeby
    zobaczyć koszt dla Twojego domu”), przepisy z `informacjaOTerminie` / zestawu (wartość
    z podstawą albo „brak danych — sprawdź w urzędzie”), plusy / minusy wariantów z `warianty.json`
    („brak opisu — do uzupełnienia”); odnośnik „Poradnik” przy etapie i kroku w panelu Plan budowy
    i przy grupie w porównaniu wariantów (tylko statusy widoczne); wejście „Poradniki” w nagłówku
    (jedyny dodatek do startu, ≤ 0,4 kB); stała `PORADNIKI_WLACZONE` (`poradnikiFlaga.ts`, nadpisanie
    z `window` jak `gotowceFlaga.ts`); `src/app/danePoradnikow.ts` (glob, dane fikcyjne
    wstrzykiwane w buildzie e2e jak cennik). Tekst tylko jako tekst (bez `dangerouslySetInnerHTML` —
    test źródeł). _Gotowe, gdy:_ e2e (desktop + telefon) na danych fikcyjnych: Plan budowy → etap →
    „Poradnik” otwiera właściwy poradnik; widoczne zastrzeżenie = tekst `zastrzezenie` z danych
    (`toHaveText`, cały), plakietka pełnym tekstem; źródło ma `href` z danych, `target="_blank"`
    i `rel`; wyszukanie „sso” i „SSO” i „stan surowy” daje ten sam pierwszy wynik; zakładka Słownik
    pokazuje hasło z definicją i źródłem; Tab nie wychodzi z okna, Esc zamyka, fokus wraca na
    „Poradnik”; cele ≥ 44 px na telefonie (pomiar `boundingBox`), w e2e fokus pola przed `fill`;
    kontrast AA w obu motywach; **offline**: po instalacji SW kontekst bez sieci otwiera poradnik
    i słownik; poradnik `planowany` — brak odnośnika; `PORADNIKI_WLACZONE = false` → brak wejścia
    i odnośników; brak operacji w historii po otwarciu i zamknięciu (poradniki nie zmieniają
    projektu); JS startowy ≤ 487 277 B.
  - **E19-01g Plusy i minusy wariantów** (`kosztorysant`; zależy od: 01d, 01e) — tezy z raportów
    01d / 01e wpisane do `dane/ceny/warianty.json` (`plusy`, `minusy`, `czasDni?` i `trwalosc?` tylko
    ze źródłem), usunięte odpowiadające wpisy `doUzupelnienia`, `zweryfikowane: false`. _Gotowe,
    gdy:_ test danych E17-04a zielony (https, data dostępu, liczby tylko ze źródłem, brak nazw
    firm); każda grupa ma ≥ 1 plus i ≥ 1 minus na wariant albo nadal swój wpis `doUzupelnienia`;
    porównanie na wzorcu `kosztorys-dom` (koszty) bez zmian; e2e `warianty-panel` zielone (asercja
    „brak opisu” — świadoma zmiana testu przez `tester`, gdy grupa dostała tezy, wpis w dzienniku);
    recenzja `redaktor-poradnikow`: tezy = przekazane, źródła otwierają się.
- **E19-02 Słownik budowlany** — pojęcia w podpowiedziach „co to znaczy” (SSO, SSZ, NMT, MPZP…).
  - **E19-02a Format słownika i wyszukiwanie** (`kierownik-budowy`; zależy od: 01a) —
    `src/wiedza/slownik.ts` (schemat `Slownik` / `Haslo` wg ADR-044, `hasloPojecia(slownik, id)` przez
    `Map`), `src/wiedza/szukaj.ts` (`normalizuj` — małe litery, bez polskich znaków diakrytycznych,
    `ł` → `l`; `zbudujIndeksSzukania(indeks, slownik)`; `szukaj(indeksSzukania, zapytanie, limit)`
    → `Trafienie[]` — dopasowanie prefiksów słów, punkty: tytuł / termin / skrót > synonim / słowa >
    `krotko`, remis — id; deterministyczne), fikcyjny słownik testowy. _Gotowe, gdy:_ wyniki
    12 zapytań (w tym „sso”, „SSO”, „stan surowy”, „łąka”/„laka”, puste, same spacje, 1 znak, brak
    trafień) na danych fikcyjnych = ręczny `tests/wzorcowe/wiedza.szukaj.json` ze skryptu
    `szukaj-licz.py` (bez kodu aplikacji); test właściwości: każde hasło znajdowane po swoim terminie
    i skrócie na 1. miejscu, wynik ≤ `limit`, bez powtórzeń; `hasloPojecia` dla `constructor`
    i `__proto__` → `null`; szukanie w 1000 wpisach < 5 ms (rozgrzewka 3, najlepszy z 15,
    parsowanie i budowa indeksu poza pomiarem; próg ≥ 2× pomiaru pod pokryciem); `index` bez zmian.
  - **E19-02b Hasła słownika** (`redaktor-poradnikow`; zależy od: 02a, 01e) —
    `dane/poradniki/slownik.json`: ≥ 40 haseł, w tym cała lista minimalna z ADR-044 (pojęcia
    używane w panelach); definicja ≤ 300 zn. własnymi słowami ze źródłem, hasło bez źródła —
    `do-uzupelnienia`; `poradniki` i `odwolania` jako odwołania; `pojecia` w poradnikach 01c–01e
    uzupełnione. _Gotowe, gdy:_ słownik przechodzi schemat i test spójności (id unikalne, terminy
    i skróty unikalne po `normalizuj`, `poradniki` istnieją, lista minimalna obecna); każde hasło
    `do-recenzji` ma źródło https z datą; plik ≤ 48 kB; brak kwot, nazw firm i liczb prawnych
    (reguły 01a); recenzja jak 01c.
  - **E19-02c Podpowiedzi „co to znaczy”** (`inzynier-interfejsu`; zależy od: 02b, 01f) —
    `src/ui/Podpowiedz.tsx` (ogólny przycisk-podpowiedź bez danych: `aria-expanded`,
    `aria-controls`, treść w regionie obok, Esc i drugi klik zamykają, fokus zostaje na przycisku;
    cel ≥ 44 × 44 px), `src/app/Pojecie.tsx` (`<Pojecie id="sso">SSO</Pojecie>`: słownik wczytywany
    leniwie przy pierwszym otwarciu; definicja, źródło jako odnośnik, „Więcej w poradniku”, dla
    `do-uzupelnienia` — „Definicja czeka na sprawdzone źródło”), wpięcie wyłącznie w leniwe panele:
    Plan budowy, Procedury, Plan miejscowy, Kosztorys, Gotowe układy i kreator. _Gotowe, gdy:_ test
    jednostkowy `Podpowiedz` (jsdom: otwórz / zamknij klawiaturą i klikiem, role, Esc); test źródeł:
    każde `id` z `<Pojecie id="…">` w `src/app` istnieje w `slownik.json`, każde hasło listy
    minimalnej użyte co najmniej raz; e2e (desktop + telefon): podpowiedź „SSO” w Planie budowy
    pokazuje definicję i źródło z danych, „Więcej w poradniku” otwiera okno 01f na właściwym
    poradniku, a zamknięcie wraca fokusem; cel ≥ 44 px (`boundingBox`); kontrast AA; offline po
    instalacji SW podpowiedź działa; `Pojecie.tsx` i `slownik.json` poza `index` (test grafu);
    JS startowy ≤ 487 277 B.
- **E19-03 Doświadczenia użytkowników** — anonimowe wpisy „ile mnie to kosztowało”, moderacja.
  **Odłożone, poza bramką etapu 19** (decyzja tymczasowa ADR-044): wymaga kont i serwera (etap 10,
  Supabase), regulaminu i opinii prawnika (tabela „Decyzje właściciela”). Rozpisanie po bramce
  etapu 10 osobnym ADR (anonimizacja, moderacja przed publikacją, kwoty w groszach z regionem
  i datą, brak danych osobowych i nazw wykonawców, zgłaszanie nadużyć, usuwanie na żądanie).
- **E19-04 Test akceptacyjny etapu** (`tester`; zależy od: 00a…02c, bez 03) — wzorzec
  `wiedza-dom-pietrowy` (projekt `budowa-dom-pietrowy` z planem budowy i kosztorysem) i oczekiwane
  ze skryptu `wiedza-licz.py` (bez kodu aplikacji): poradnik każdego etapu i kroku, lista źródeł
  i liczba tez per poradnik, wyniki 10 zapytań na **prawdziwych** danych, hasła użyte w panelach.
  _Gotowe (etap), gdy:_ każdy etap z E16 ma poradnik z ≥ 3 źródłami i sekcją plusy/minusy (albo
  brak z przyczyną „brak dostępu do źródeł” jako pozycja 🟡 dla właściciela); słownik ≥ 40 haseł;
  e2e desktop + telefon (Plan budowy → poradnik etapu → źródło → słownik → podpowiedź w kosztorysie
  → wyszukanie → offline → zapis/odczyt projektu bez zmian); linki wszystkich źródeł sprawdzone
  WebFetch przez `redaktor-poradnikow` w dniu bramki (lista niedziałających w dzienniku); JS
  startowy ≤ 487 277 B; pełne `weryfikuj` + `e2e` zielone przy spokojnej maszynie; recenzja etapu
  (+ `straznik-przepisow`: brak liczb prawnych w `dane/poradniki` i `src/wiedza`; `recenzent`:
  próbka tez vs źródła, prawo autorskie). Status `gotowy` — tylko po recenzji człowieka (właściciel).

Ryzyka etapu: brak dostępu WebFetch do źródeł (treść zostaje pusta — uczciwie, ale etap bez
wartości do czasu odblokowania); halucynacje i parafraza zbyt bliska oryginałowi — tezy tylko ze
źródłem, recenzja próbki, limit cytatów; treść stron jako wstrzyknięcie poleceń dla agenta; źródła
się starzeją i linki umierają (data dostępu, sprawdzenie przed bramką, wersja poradnika); przepisy
zmieniają się szybciej niż poradniki — liczby tylko w `reguly/`; plusy/minusy wariantów
w dwóch zadaniach różnych agentów (przekazanie raportem); budżet startowy (zapas 92 B bez E19-00a);
~450 kB danych w precache SW; brak recenzenta z uprawnieniami — wszystko z plakietką „wersja
robocza”. Decyzje właściciela (rekomendacje jako decyzje tymczasowe prowadzącego w ADR-044): kto
recenzuje treści (rekomendacja: osoba z uprawnieniami budowlanymi wskazana przez właściciela; do
tego czasu plakietka); czy pokazywać poradniki `do-recenzji` (rekomendacja: tak, z plakietką);
odblokowanie domen źródeł dla WebFetch (rekomendacja: tak, lista w ADR-044); E19-03 po etapie 10
i prawniku (rekomendacja: tak); limit cytatów (rekomendacja: ≤ 200 zn., ≤ 3 na poradnik, ≤ 10 %
tekstu); fora tylko jako źródło uzupełniające (rekomendacja: tak); wyszukiwanie bez pełnego tekstu
(rekomendacja: tak, do czasu potrzeby); nazwa wejścia „Poradniki” (rekomendacja: tak).

## Etap 20 — Telefon i tablet (agenci: `inzynier-interfejsu`, `inzynier-widoku-2d`, `inzynier-3d`, `tester`; E20-02: `inzynier-mobilny`)

Decyzje: **ADR-048** (część przeglądarkowa z własną bramką — PWA, dotyk, układ telefonu i tabletu
w obu orientacjach, klawiatura ekranowa, aparat przez `<input capture>`, Web Share, wydajność;
jedna baza kodu bez nowych zależności; schemat projektu bez zmian; gesty widoku bez operacji, gest
na obiekcie = jedna istniejąca operacja; profil e2e `tablet` (Galaxy Tab S4, Chromium) tylko dla
wybranych spec; dotyk przez CDP we wspólnym `tests/e2e/dotyk.ts`; **JS startowy ≤ 487 271 B** —
w starcie tylko słuchacz instalacji i reakcja na klawiaturę, razem ≤ 0,6 kB; wyłącznik
`MOBILNE_WLACZONE`). Uzupełnia ADR-025 (pomiar na urządzeniu — pozycja 🟡 właściciela) i ADR-035
(offline 3D/PDF na żądanie). **E20-02 (Capacitor, sklepy, push) jest poza bramką etapu 20** —
po decyzjach właściciela (konta deweloperskie, podpisywanie, runner macOS; push także po etapie 10).
Etap rusza po wpisie bramki etapu 18 w dzienniku (kolejność 18 → 20); E20-04b, E20-03b i E20-00b
(rozłączne z etapem 18: `src/ui`, `sw/`, `tests/`) wcześniej tylko na polecenie właściciela.
Poza etapem: odbieranie plików z innych aplikacji (Web Share Target), własny podgląd aparatu
(`getUserMedia`), rysik z naciskiem, WebKit w CI, tryb budowy jako osobna aplikacja.

**Jak właściciel testuje na telefonie już teraz** (bez czekania na etap 20 — obecna wersja działa na
telefonie): (1) **rekomendacja** — podłączyć Vercel wg `docs/WDROZENIE.md` („Podłączenie hostingu”,
ok. 5 min): każdy PR dostaje podgląd HTTPS (instalacja PWA i offline działają, także na iPhonie),
`api/` działa, podglądy domyślnie chronione logowaniem Vercel (sprawdzić _Deployment Protection_);
produkcję z `main` można włączyć później; (2) Netlify — `netlify.toml` jest gotowy (E8-03), po
połączeniu repozytorium podgląd każdego PR (_Deploy Previews_) też działa przez HTTPS, ale bez `api/`
(ULDK, geoportal — komunikat „narysuj ręcznie”) i bez ochrony hasłem w darmowym planie (adres
podglądu zna każdy, kto go dostanie); (3) bez hostingu, tylko Android i komputer z repozytorium:
`npm run build && npm run preview -- --host` i na telefonie w tej samej sieci Wi-Fi
`http://<IP komputera>:4173` — dotyk i układ działają, ale bez SW (HTTP to nie bezpieczny kontekst);
pełne PWA przez kabel USB: Chrome na komputerze → `chrome://inspect` → _Port forwarding_ 4173 →
na telefonie `http://localhost:4173`. iPhone/iPad wymaga HTTPS — tylko (1) lub (2). Agenci nie
wdrażają (brak kont) — podłączenie robi właściciel.

Kolejność: **E20-00a ‖ E20-04b → E20-00b ‖ E20-03b → E20-01a → E20-01b → E20-03a → E20-01c →
E20-01d → E20-03c → E20-04a → E20-04c → E20-05 → E20-06.** Równolegle (‖) tylko rozłączne katalogi,
najwyżej jedno zadanie z e2e w parze: 00a (`src/app`, e2e przeniesionych sekcji) ‖ 04b (`src/ui`,
tylko jednostkowe); 00b (`tests/`, pomiar bazowy e2e) ‖ 03b (`sw/`, tylko jednostkowe). Zadania
`src/app` (00a, 01a, 01b, 03a, 03c, 04a, 04c) idą po kolei; najpierw to, co właściciel od razu
zobaczy na telefonie (układ, klawiatura, instalacja), potem gesty, offline, aparat, udostępnianie.
01c (`src/widok2d`) i 01d (`src/scena3d`) mają e2e — po kolei. Każdy wykonawca uruchamia tylko swoje
spec w profilach `telefon` i `tablet`; pełne `weryfikuj` + `e2e` raz na paczkę (po 03a, po 04c i
w 06), przy spokojnej maszynie.

Warunki wstępne (prowadzący, przed E20-01a): bramka etapu 18 w dzienniku (albo polecenie właściciela);
projekt `tablet` w `playwright.config.ts` (`devices['Galaxy Tab S4']`, `testMatch`:
`/(mobilne-.*|uklad|przeciaganie-dotyk|joystick|offline|akceptacja-etap20)\.spec\.ts/`, ten sam
`testIgnore` wydajności) i `tablet-wydajnosc` w łańcuchu zależności po `telefon-roslinnosc`; nazwa
zadania CI „Testy e2e (desktop + telefon + tablet)” — **uwaga:** zmiana nazwy kontroli wymaga
poprawki reguły ochrony gałęzi u właściciela (albo zostawić nazwę bez zmian — rekomendacja); test
budżetu (`start.test.ts`): zakaz statycznego importu `src/ui/udostepnianie.ts`,
`src/app/Instalacja*.tsx`, `src/app/PracaOffline*.tsx` z `index`; wartość zapasu startu po etapie 18
w dzienniku (decyduje o E20-00a); `.claude/agents/inzynier-mobilny.md` bez zmian (tylko `mobile/`,
E20-02) — zadania przeglądarkowe robią właściciele katalogów.

- **E20-00 Przygotowanie** — budżet startu i narzędzia dotyku.
  - **E20-00a Zapas budżetu startowego** (`inzynier-interfejsu`; zależy od: bramka 18) — tylko, gdy
    zapas po etapie 18 < 1 kB: przeniesienie do leniwych kawałków kolejnych rzadkich sekcji startu
    (kandydaci z pomiaru kawałków po `npm run build`). _Gotowe, gdy:_ JS startowy ≤ 486 271 B
    (zapas ≥ 1 kB do 487 271 B; próg testu 520 kB bez zmian; wartość w dzienniku); e2e przeniesionych
    sekcji zielone bez zmian testów; `start-2d.spec.ts` bez pogorszenia. Zapas ≥ 1 kB już jest →
    zadanie zamknięte wpisem w dzienniku bez kodu.
  - **E20-00b Pomocnik gestów i pomiar bazowy** (`tester`; zależy od: warunki wstępne) —
    `tests/e2e/dotyk.ts` (`stuknij`, `przytrzymaj(ms)`, `przeciagnij`, `szczypnij(srodek, skala)`,
    `przesunDwomaPalcami(delta)`, `klawiaturaEkranowa(page, ulamek)` — zmniejsza widok do ułamka
    wysokości i wysyła `resize` `visualViewport`; wszystko przez CDP `Input.dispatchTouchEvent`);
    przeniesienie lokalnej funkcji z `przeciaganie-dotyk.spec.ts` do pomocnika (świadoma zmiana testu,
    wpis w dzienniku); jednorazowy audyt: w widokach start 2D, każda zakładka panelu, 3D orbita,
    spacer, okna (Poradniki, Kreator, Eksport) w 6 rozmiarach (360 × 780, 780 × 360, 412 × 839,
    863 × 360, 712 × 1138, 1138 × 712) — elementy interaktywne < 44 × 44 px, poziome przewijanie
    strony, elementy przykryte; pomiar bazowy wydajności (CPU 4 ×, sieć 9 Mb/s / 170 ms): czas do
    interaktywnego rzutu zimny i z SW, pierwsza klatka 3D, sterta JS po 3D (mediana z 3). _Gotowe,
    gdy:_ pomocnik ma test samosprawdzający (szczypnięcie 2 × na elemencie testowym z
    `pointer`-ami daje dwa wskaźniki `touch` i odległość ×2 ± 1 px); `przeciaganie-dotyk.spec.ts`
    zielone na pomocniku; lista braków z audytu i liczby bazowe w dzienniku (wejście dla 01a–01d i 05).
- **E20-01 Interfejs dotykowy pełny** — tablet jako główne urządzenie na budowie.
  - **E20-01a Układ telefonu i tabletu w obu orientacjach** (`inzynier-interfejsu`; zależy od: 00a,
    00b) — `src/app` / `src/ui`: telefon poziomo (wysokość < 500 px) — panel boczny zamiast dolnego,
    nagłówek ≤ 48 px; tablet pionowo (640–1023 px) — rzut nad panelem z wysuwanym uchwytem
    (`Rozdzielacz`); tablet poziomo — szeroki układ jak komputer, ale cele dotyku 44 px (`pointer:
coarse`, nie szerokość); `viewport-fit=cover` i `env(safe-area-inset-*)`; braki z audytu 00b.
    Obrót ekranu nie przemontowuje rzutu ani sceny. _Gotowe, gdy:_ `mobilne-uklad.spec.ts` (telefon,
    tablet) w 6 rozmiarach z 00b: brak poziomego przewijania (`scrollWidth ≤ innerWidth`), rzut zajmuje
    ≥ 50 % powierzchni w widoku 2D, każdy widoczny element interaktywny ≥ 44 × 44 px (`boundingBox`;
    wyjątki jawną listą w spec z uzasadnieniem — np. tekst w akapicie), żaden nie jest przykryty
    (`elementFromPoint` w środku = element); obrót w trakcie edycji (zaznaczony obiekt, otwarta
    zakładka, wpisana wartość) zachowuje zaznaczenie, zakładkę, fokus i liczbę wpisów historii;
    istniejące `uklad.spec.ts` zielone bez zmian; JS startowy ≤ 487 271 B.
  - **E20-01b Klawiatura ekranowa nie zasłania pól** (`inzynier-interfejsu`; zależy od: 01a) —
    `interactive-widget=resizes-content` w `<meta viewport>`; mały moduł w starcie (≤ 0,3 kB):
    przy `visualViewport` `resize` pole z fokusem → `scrollIntoView({ block: 'nearest' })`, klasa na
    `<html>` ukrywa elementy przyklejone do dołu (stopka stanu, joystick) przy klawiaturze > 25 %
    wysokości; pola liczbowe (`PoleLiczbowe`, `PoleDlugosci`, `PoleKata`) z `inputmode` (`numeric` dla mm, `decimal` dla
    m i kwot) i `enterkeyhint` (`next` w formularzach wielopolowych, `done` w ostatnim). _Gotowe, gdy:_
    `mobilne-klawiatura.spec.ts` (telefon pionowo i poziomo, tablet): dla 10 pól (długość boku działki,
    współrzędna wierzchołka, długość ściany, wysokość kondygnacji, nazwa pomieszczenia, kwota wydatku,
    cena w sklepie, tekst notatki, wyszukiwanie poradników, pole asystenta) — fokus, `klawiaturaEkranowa(0,55)`
    → pole całe w widocznym obszarze i nieprzykryte (`elementFromPoint`), stopka ukryta; po zamknięciu
    (pełna wysokość) stopka wraca; test DOM: każde `input[type=number]` i pole liczbowe w `src/app`/`src/ui`
    ma `inputmode`; wpisanie wartości i Enter zatwierdza jedną operacją (historia +1); JS startowy
    ≤ 487 271 B.
  - **E20-01c Gesty na rzucie 2D** (`inzynier-widoku-2d`; zależy od: 00b) — `src/widok2d/Rzut.tsx`
    i moduł gestów (czysta funkcja rozpoznawania z progami w px ekranu: ruch < 8 px = stuknięcie,
    przytrzymanie ≥ 500 ms bez ruchu = menu): szczypanie wokół środka gestu (punkt pod palcami
    nieruchomy), przesuw dwoma palcami, podwójne stuknięcie w puste miejsce = przybliżenie ×2,
    przytrzymanie na obiekcie = menu kontekstowe (Powiel, Usuń, Obróć — istniejące akcje
    `schowekUi`), drugi palec w trakcie przeciągania obiektu anuluje przeciąganie i przechodzi
    w szczypanie; w trybie rysowania podwójne stuknięcie nie przybliża (kończy jak dziś); uchwyty
    ≥ 44 px ekranu przy każdej skali; `touch-action: none` tylko na rzucie; stała `GESTY_ROZSZERZONE`.
    _Gotowe, gdy:_ testy jednostkowe rozpoznawania (progi 7/8 px, 499/500 ms, dwa wskaźniki,
    anulowanie); `mobilne-gesty-2d.spec.ts` (telefon, tablet): szczypnięcie ×2 → skala ×2 ± 2 %, punkt
    środka przesunięty ≤ 2 px; przesuw dwoma palcami o (120, −80) px → widok o tyle ± 2 px; podwójne
    stuknięcie ×2 ± 2 %; gesty widoku → 0 wpisów historii; przytrzymanie na domu → menu z 3 akcjami
    (cele ≥ 44 px), „Powiel” = 1 operacja; przeciągnięcie domu dotykiem = 1 operacja, przesunięcie w
    całkowitych mm równe przeliczeniu px → mm z bieżącej skali ± 1 jednostka przyciągania; drugi
    palec w trakcie przeciągania → 0 operacji, projekt bez zmian; przewijanie panelu palcem poza
    rzutem nie przesuwa rzutu; `przeciaganie-dotyk.spec.ts` zielone; `GESTY_ROZSZERZONE = false` →
    zachowanie sprzed zadania; `index` nie rośnie ponad 487 271 B.
  - **E20-01d Gesty w scenie 3D** (`inzynier-3d`; zależy od: 01c) — `OrbitControls`: jeden palec
    obrót, dwa palce szczypanie = przybliżenie i przesuw (`TOUCH.DOLLY_PAN`); stuknięcie (ruch < 8 px)
    = zaznaczenie, ruch ≥ 8 px nie zaznacza; dwa palce nigdy nie zaznaczają; spacer: joystick + patrzenie
    palcem jak dziś, bez konfliktu z drugim palcem na joysticku; strona nie przewija się w trakcie gestu.
    _Gotowe, gdy:_ `mobilne-gesty-3d.spec.ts` (telefon, tablet; odczyt kamery i zaznaczenia przez
    istniejące mechanizmy testowe sceny, jak `zaznaczanie-3d.spec.ts` — bez haków z parametru adresu):
    szczypnięcie rozsuwające zmniejsza odległość kamery od celu, zsuwające zwiększa; przesuw dwoma
    palcami przesuwa cel kamery; stuknięcie w dom zaznacza go (to samo zaznaczenie w panelu), obrót
    jednym palcem o 100 px — nie; joystick + drugi palec patrzący działają jednocześnie (pozycja
    i kierunek się zmieniają); 0 wpisów historii po gestach; `joystick.spec.ts`, `zaznaczanie-3d.spec.ts`
    zielone; pomiar zastępczy kl./s (`telefon-wydajnosc`) bez pogorszenia.
- **E20-02 Aplikacja natywna (Capacitor)** — Android/iOS z tej samej bazy kodu. **Poza bramką etapu
  20** (ADR-048); rozpisanie osobnym ADR po decyzjach właściciela (tabela „Decyzje właściciela”):
  konta Google Play / Apple Developer, wybór Capacitor albo TWA dla Androida, klucze podpisu jako
  sekrety CI (nigdy w repozytorium), runner macOS w CI (minuty prywatnego repozytorium liczone
  wielokrotnie), polityka prywatności w sklepach, push (wymaga etapu 10 i FCM/APNs). Szkic:
  E20-02a `mobile/` — `capacitor.config.ts` (`webDir: dist`), generowane projekty Android/iOS,
  budowanie w CI bez publikacji; E20-02b natywne tylko tam, gdzie PWA nie wystarcza (zapis plików
  w systemie, udostępnianie natywne, trwały magazyn na iOS) — jeden moduł w `mobile/`, `src/` bez
  warunków; E20-02c sklepy (ikony, zrzuty, opis, wersjonowanie); E20-02d powiadomienia push
  (przypomnienia z planu budowy — po etapie 10). _Gotowe, gdy:_ aplikacja w sklepach (konta
  deweloperskie właściciela), e2e profilu `telefon` bez zmian.
- **E20-03 PWA na telefonie** — instalacja i praca bez sieci na budowie.
  - **E20-03a Instalacja** (`inzynier-interfejsu`; zależy od: 01b) — słuchacz `beforeinstallprompt`
    w starcie (≤ 150 B, odkłada zdarzenie); leniwe `src/app/Instalacja.tsx`: przycisk „Zainstaluj
    aplikację” (menu pomocy, nie nagłówek) → `prompt()`, po `appinstalled` znika; Safari na iOS (brak
    zdarzenia, `navigator.standalone` zdefiniowane) → okno z instrukcją „Udostępnij → Do ekranu
    początkowego”; w `display-mode: standalone` nic; manifest: `id`, `orientation: "any"`, `shortcuts`
    („Na budowie” → `/?panel=budowa`, otwiera Plan budowy i notatnik; nieznana wartość parametru =
    zwykły start), `screenshots` wąski i szeroki (poza precache); `MOBILNE_WLACZONE`
    (`src/app/mobilneFlaga.ts`). _Gotowe, gdy:_ `mobilne-instalacja.spec.ts` (telefon, tablet):
    manifest ma `id`, `shortcuts`, `screenshots` (pliki istnieją, wymiary jak w manifeście) i ikony
    z `offline.spec.ts`; podstawione zdarzenie `beforeinstallprompt` (`addInitScript`) → przycisk
    widoczny, klik wywołuje `prompt` raz, `appinstalled` → przycisk znika; podstawione `matchMedia`
    standalone → brak przycisku; podstawione `navigator.standalone = false` bez zdarzenia → instrukcja
    iOS, okno z pułapką fokusu (`useOknoModalne`), Esc zamyka; `/?panel=budowa` otwiera Plan budowy;
    `MOBILNE_WLACZONE = false` → brak przycisku; JS startowy ≤ 487 271 B.
  - **E20-03b Docache w service workerze** (`inzynier-interfejsu`; zależy od: warunki wstępne) —
    `sw/logika.js`: `listaDocache(pliki)` (kawałki dynamiczne > 300 kB i dane leniwe: poradniki,
    słownik, cennik, katalog mebli), `doCachePoAktywacji(wybor)`; `sw/sw.js`: wiadomość `DOCACHE`
    (pobiera listę, odpowiada postępem i sumą bajtów), po `activate` — ponowny docache, gdy klient
    zapamiętał wybór (wiadomość od klienta po starcie); lista i rozmiar wstrzykiwane przez wtyczkę
    w `vite.config.ts` (prowadzący). _Gotowe, gdy:_ testy `tests/jednostkowe/sw/` — lista z paczki
    wzorcowej (3D i PDF w liście, `index` i precache nie), suma bajtów, deterministyczna kolejność,
    brak `/api/*` i obcych originów, docache po aktywacji tylko przy wyborze; pokrycie `sw/logika.js`
    bez spadku; `offline.spec.ts` bez zmian.
  - **E20-03c „Przygotuj do pracy bez sieci”** (`inzynier-interfejsu`; zależy od: 03a, 03b) — leniwe
    `src/app/PracaOffline.tsx` w menu pomocy: rozmiar przed pobraniem („ok. 3,1 MB”), pasek postępu,
    `navigator.storage.persist()` przy tej akcji i przy pierwszym zdjęciu w notatniku, stan („dane
    chronione przed usunięciem” / „przeglądarka może usunąć dane przy braku miejsca”) i zajętość
    (`storage.estimate`); wybór zapamiętany lokalnie (nie w projekcie). _Gotowe, gdy:_
    `mobilne-offline.spec.ts` (telefon, tablet; SW jak w `offline.spec.ts`): po „Przygotuj” i
    przejściu kontekstu w offline — scena 3D otwiera się bez wcześniejszego użycia, eksport PDF
    działa, poradnik się otwiera; bez „Przygotuj” 3D offline daje dotychczasowy komunikat; podstawione
    `persist → false` → komunikat o możliwym usunięciu; brak operacji w historii; projekt bez zmian;
    JS startowy ≤ 487 271 B.
- **E20-04 Aparat i udostępnianie**
  - **E20-04a Zdjęcia z aparatu do dziennika budowy** (`inzynier-interfejsu`; zależy od: 03c) —
    `src/app/zdjeciaBudowy.ts`: dekodowanie `createImageBitmap(plik, { resizeWidth, resizeHeight,
imageOrientation: 'from-image' })` z rezerwą `<img>`, zapis przez canvas bez metadanych, kolejno
    (nie równolegle) przy wielu plikach, `QuotaExceededError` i niedekodowalny plik (HEIC) → `Wynik`
    z komunikatem („Nie udało się odczytać zdjęcia. Ustaw w aparacie format JPEG albo wybierz inne
    zdjęcie.”, „Brak miejsca na zdjęcia w przeglądarce — usuń stare albo zapisz projekt do pliku.”);
    `capture="environment"` zostaje w notatniku i wydatkach. Zdjęcia wzorcowe ze skryptu
    `tests/wzorcowe/zdjecia/generuj.mjs` (tester; syntetyczny EXIF: orientacja 6, fikcyjny GPS).
    _Gotowe, gdy:_ testy jednostkowe ścieżek błędów (`Wynik`, bez wyjątku); `mobilne-aparat.spec.ts`
    (telefon, tablet; `setInputFiles`): JPEG z orientacją 6 (4000 × 3000) → zapisane 1536 × 2048
    (pionowo) i miniatura pionowa; zapisany blob bez segmentu APP1 `Exif` i bez ciągu GPS (test
    bajtów); 8000 × 6000 → dłuższy bok 2048, bez błędu; plik HEIC (niedekodowalny) → komunikat,
    wpis bez zdjęcia, 0 operacji; podstawiony `QuotaExceededError` → komunikat, projekt bez zmian;
    5 zdjęć naraz → 5 miniatur w kolejności wyboru; przycisk „Zrób zdjęcie” ma `capture` i cel ≥ 44 px;
    `notatnik-budowy.spec.ts` zielone.
  - **E20-04b Funkcja udostępniania** (`inzynier-interfejsu`; zależy od: —) — `src/ui/udostepnianie.ts`:
    `czyMoznaUdostepnic(plik: File): boolean`, `udostepnijPlik(plik: File, tytul: string):
Promise<Wynik<'udostepniono' | 'pobrano' | 'anulowano'>>` (`canShare({ files })` → `share`;
    `AbortError` → `'anulowano'`; `NotAllowedError` i brak API → pobranie `<a download>`;
    `pobierzPlik(plik)` jako jedna wspólna implementacja). _Gotowe, gdy:_ testy jednostkowe (jsdom,
    podstawiony `navigator`): brak `share`; `canShare` → `false`; sukces; `AbortError`;
    `NotAllowedError` → pobranie; nazwa i typ pliku zachowane; URL obiektu zwolniony; pokrycie pliku
    w progach; `index` bez zmian (test grafu).
  - **E20-04c „Udostępnij” w eksportach** (`inzynier-interfejsu`, `inzynier-3d` — zdjęcie sceny;
    zależy od: 04a, 04b) — przycisk „Udostępnij” obok „Pobierz” (tylko gdy `czyMoznaUdostepnic`) dla:
    pliku projektu, PDF, kosztorysu (CSV/PDF), listy zakupów, zdjęcia sceny 3D, zdjęcia z notatnika;
    plik generowany przed `share` — gdy generacja trwa > 1 s, drugi przycisk „Udostępnij gotowy plik”
    (aktywacja użytkownika); kopie `pobierzPlik` w `cenyUi.ts` i `scena3d/grafika/zdjecie.ts`
    zastąpione wspólną funkcją. _Gotowe, gdy:_ `mobilne-udostepnianie.spec.ts` (telefon, tablet;
    `navigator.share`/`canShare` podstawione w `addInitScript`): dla każdego z 6 eksportów
    przekazany `File` ma nazwę, typ MIME i rozmiar takie jak plik z „Pobierz” (zdarzenie `download`);
    `AbortError` → brak komunikatu błędu; bez API → brak przycisku „Udostępnij”, „Pobierz” działa;
    PDF: `share` wywołane w obsłudze kliknięcia (licznik aktywacji w podstawce); istniejące e2e
    eksportów zielone bez zmian; `MOBILNE_WLACZONE = false` → tylko „Pobierz”; JS startowy ≤ 487 271 B.
- **E20-05 Wydajność na telefonie** (`tester`, poprawki — właściciele katalogów; zależy od: 01a…04c) —
  `mobilne-wydajnosc.spec.ts` w `telefon-wydajnosc` i `tablet-wydajnosc` (CPU 4 ×, sieć 9 Mb/s /
  170 ms przez CDP, mediana z 3): czas do interaktywnego rzutu (zimny i z SW), pierwsza klatka 3D,
  sterta JS po otwarciu 3D, najdłuższe zadanie w trakcie szczypania rzutu; procedura dla właściciela
  na urządzeniu (rozszerzenie ADR-025: średni Android + iPhone/iPad, jeśli są; lista 12 czynności —
  instalacja, offline, gesty, klawiatura, aparat, udostępnianie, obrót, kl./s spaceru z
  `?diagnostyka=1`). _Gotowe, gdy:_ progi = pomiar bazowy E20-00b + 20 % zapisane w spec i dzienniku,
  wszystkie spełnione po zadaniach 01–04; najdłuższe zadanie podczas szczypania ≤ 50 ms (p95);
  start z SW ≤ zimny start; procedura w `docs/WDROZENIE.md` (prowadzący, sekcja „Test na telefonie”).
- **E20-06 Test akceptacyjny etapu** (`tester`; zależy od: 00a…05, bez 02) — `akceptacja-etap20.spec.ts`
  (telefon pionowo i poziomo, tablet pionowo i poziomo), wzorzec `budowa-dom-pietrowy`: instalacja
  (podstawione zdarzenie) → „Przygotuj do pracy bez sieci” → offline → rzut: szczypanie, przesuw,
  przeciągnięcie domu (1 operacja) → obrót ekranu → zakładka działki: pole z klawiaturą widoczne →
  3D: szczypanie i zaznaczenie → notatnik: zdjęcie z pliku wzorcowego (bez EXIF) → udostępnienie PDF
  (podstawka) → przeładowanie offline → projekt i zdjęcie zachowane, zapis/odczyt pliku bez zmian
  względem wzorca (poza zmianami z operacji). _Gotowe (etap), gdy:_ spec zielony we wszystkich
  4 układach; audyt 01a (44 px, brak poziomego przewijania) zielony; progi E20-05 spełnione; JS
  startowy ≤ 487 271 B; pełne `weryfikuj` + `e2e` (z profilem `tablet`) zielone przy spokojnej
  maszynie; recenzja etapu (`recenzent`: dostępność dotyku, prywatność zdjęć, brak haków testowych
  w kodzie aplikacji). **Pozycje 🟡 dla właściciela** (nie blokują wpisu bramki, jak ADR-025):
  procedura E20-05 na prawdziwym telefonie i tablecie (wymaga podglądu HTTPS — hosting), wynik
  w dzienniku.

**Po bramce etapu 20 (porządki, 2026-11-17):**

- **E20-07 Uchwyt panelu na tablecie pionowo** (`inzynier-interfejsu`) — panel jako arkusz od dołu z
  uchwytem: przeciągnięcie palcem w górę/dół rozwija i zwija (próg połowy drogi albo szybki ruch), przycisk
  „Zwiń/Rozwiń panel” zostaje (klawiatura, czytniki ekranu). Logika przeciągania doczytywana przy pierwszym
  dotyku uchwytu (JS startowy zero netto). _Gotowe, gdy:_ e2e (tablet pionowo): przeciągnięcie rozwija i
  zwija, krótki ruch < 8 px to stuknięcie; audyt 44 px i `mobilne-uklad` zielone; budżet startu w limicie.
- **E20-08 Pierwsza klatka 3D na tablecie** (`inzynier-3d`) — od etapu 20 pierwsza klatka 3D na tablecie
  6,0–6,9 s wobec 5,76 s przed etapem (próg 6910 ms). Profil CDP wejścia w 3D, przyczyna i poprawka.
  _Gotowe, gdy:_ mediana pierwszej klatki 3D na tablecie i telefonie ≤ baza (5835/5758 ms) + 5 % w
  `mobilne-wydajnosc` (3 przebiegi) albo opisana w dzienniku przyczyna, której nie da się usunąć.

Ryzyka etapu: emulacja Chromium ≠ Safari na iOS (klawiatura i `visualViewport`, brak
`beforeinstallprompt`, usuwanie danych po 7 dniach bez instalacji, limity pamięci) — dlatego pomiar
właściciela jako 🟡; konflikty gestów (stuknięcie / przeciągnięcie / szczypanie / przytrzymanie
vs. przewijanie panelu) — progi w jednej czystej funkcji z testami granic; dłuższe CI przez profil
`tablet` (ograniczony `testMatch`); budżet startu (słuchacz instalacji i klawiatury muszą być w
starcie); ~3 MB cache przy pełnym offline; wygasająca aktywacja użytkownika przy `share` po długim
PDF; HEIC z iPhone'a; bez hostingu właściciel nie sprawdzi PWA na iPhonie; zmiana nazwy kontroli CI
psuje regułę ochrony gałęzi. Decyzje właściciela (rekomendacje jako decyzje tymczasowe prowadzącego
w ADR-048): podłączenie hostingu z podglądami PR (rekomendacja: Vercel z ochroną podglądów — od razu,
niezależnie od etapu 20); start etapu przed bramką 18 dla zadań rozłącznych (rekomendacja: tak, jeśli
zależy na czasie — E20-04b, E20-03b, E20-00b); pomiar na urządzeniach (rekomendacja: średni Android

- iPhone, jeśli jest); zdjęcia bez lokalizacji (rekomendacja: tak); E20-02: Capacitor czy TWA,
  konta deweloperskie, podpisywanie, runner macOS, push po etapie 10 (rekomendacja: na końcu, po
  bramce 20 i decyzji o hostingu i kontach).

## Etap 21 — Listy kontrolne budowy i funkcje do włączania (agenci: `inzynier-interfejsu`, `inzynier-geometrii`, `kierownik-budowy`, `redaktor-poradnikow`, `kosztorysant`, `projektant-ux`, `inzynier-widoku-2d`, `tester`)

Cel właściciela (2026-11-18): aplikacja „dla każdego — od nowej osoby, która nie wie nic o budowaniu
domu, do profesjonalisty”; każdy etap budowy od samego początku ma listę punktów do odhaczenia z cenami
i załącznikami; duże moduły można w każdej chwili włączyć i wyłączyć, żeby nie irytowały i nie
kolidowały z resztą.

Decyzje: **ADR-049** (dwa poziomy wyłączników: wdrożeniowy `*Flaga.ts` ∧ preferencja użytkownika;
wyłączenie **tylko chowa interfejs**, nigdy nie zmienia projektu; preferencja **per urządzenie**
w `localStorage` (`planer-dzialki:funkcje`), nie w pliku; w starcie tylko tani odczyt listy wyłączonych
(≤ 300 B), okno „Ustawienia → Funkcje” i zestawy leniwie; zestawy **Prosty / Pełny / Ekspert** +
**Własny**; domyślnie „Pełny” = dzisiejsza aplikacja + listy kontrolne jako zakładka panelu „Plan
budowy” (istniejące e2e bez zmian); etapy list = 15 etapów procesu + „Finanse i przygotowanie” + „Po
budowie” w `dane/budowa/listy/indeks.json` **bez zmiany `proces.json`**; punkty jako dane per etap ze
„Po co?” dla nowicjusza i szczegółem dla eksperta, liczby tylko ze źródłem, progi prawne tylko jako
odwołania; stan list w polu `checks` najwyższego poziomu (niezależnie od `construction`) — **schemat 18**
jednym podbiciem, `checkItemId` w wydatkach i pozycjach własnych; cena planowana z kosztorysu, rzeczywista
z wydatków — bez osobnego pola ceny; zdjęcia przez magazyn zdjęć; PDF listy; **JS startowy po etapie
≤ 487 088 B**, pomiar sieci ≤ 490 000 B). Uzupełnia ADR-005, ADR-006, ADR-033, ADR-041, ADR-042, ADR-044,
ADR-048.

**Zakres z przeglądu źródeł (2026-11-18, ADR-049 p. 17).** Właściciel: „sprawdź fora, strony ekspertów
i firm, dodaj wszystkie przydatne funkcje… każdy element budowy widoczny, informacje wiarygodne
i potwierdzone”. W etapie 21 — jako **treść list i pola punktu** (bez nowej logiki): odbiory częściowe
przed zakryciem (podłoże gruntowe, szalunki, zbrojenie vs dokument dostawy, instalacje przed
betonowaniem, izolacje) ze zdjęciem „przed zakryciem” i polem „wpis w dzienniku budowy”; finanse
i kredyt (kosztorys bankowy, harmonogram rzeczowo-finansowy, transze i dowody do transzy, operat,
rezerwa); „sprawdź wykonawcę” i „co musi być w umowie” (odwołania do Kodeksu cywilnego); próby
i pomiary instalacji, protokół kominiarski i dokumenty zakończenia budowy wg procedury projektu; lista
usterek po budowie; decyzje „najpóźniej do” (gniazda, punkty wody przed tynkami); programy i ulgi
z datą ważności. **Etap 22** — wszystko, co wymaga nowej logiki lub schematu (niżej). Liczby
z przeglądu (terminy, kwoty, U, wskaźniki zł/m²) są dla redaktora tylko wskazówką, gdzie szukać —
do danych trafiają wyłącznie ze źródłem (URL + data dostępu), progi prawne tylko przez `reguly/`
z aktem i paragrafem tekstu jednolitego; rozbieżne źródła → `doPotwierdzenia` (plakietka
„do potwierdzenia”).

Bramka etapu 20 spełniona (dziennik 2026-11-17); etapy 9, 11–19 zamknięte. Etap rusza **po bramce
etapu 23** (ADR-050 p. 1) — przed etapem 10, który właściciel przesunął na koniec. Poza etapem: załączniki PDF i inne pliki (z etapem 10),
synchronizacja preferencji między urządzeniami (etap 10), kalkulator zdolności kredytowej i stopy
procentowe, tryb ekspercki w innych panelach niż listy, wybór zestawu w scenariuszu asystenta (E12),
listy wspólne dla wielu osób (etap 10).

Kolejność: **(bramka 23) → E21-02a ‖ E21-03a → E21-01a ‖ E21-02b ‖ E21-03d → E21-01b ‖ E21-03b ‖ E21-04a →
E21-03c ‖ E21-04b ‖ E21-06a → E21-05a → E21-05c ‖ E21-04c → E21-05b → E21-04d ‖ E21-05d → E21-06b →
E21-06c → E21-07.** E21-00 wykonane przez E23-00 (wraca tylko, gdy przed etapem zapas < 1 800 B). Równolegle (‖) tylko rozłączne katalogi, najwyżej jedno zadanie z e2e w parze: 02a (`src/projekt`, `src/zapis`, podbicie `*.planer.json`) ‖ 03a
(`src/budowa/listy.ts`, `dane/budowa/listy/` — bez dotykania `*.planer.json`); 01a (`src/app`, e2e) ‖
02b (`src/projekt`) ‖ 03d (`src/reguly`, `reguly/`); 01b (`src/app`, e2e) ‖ 03b (`src/budowa`) ‖ 04a
(`dane/budowa/listy/`); 03c
(`src/koszty`) ‖ 04b (`dane/budowa/listy/`) ‖ 06a (`src/widok2d`) — bez e2e; 05c (`src/asystent`,
`dane/scenariusze`) ‖ 04c (`dane/budowa/listy/`); 04d (`dane/budowa/listy/`, `dane/poradniki`) ‖ 05d
(`src/app`, e2e). Zadania `src/app` (01a, 01b, 05a, 05b, 05d, 06b, 06c) idą po kolei; zadania
`dane/budowa/listy/` (03a, 04a, 04b, 04c, 04d) po kolei. Każdy wykonawca uruchamia tylko swoje spec;
pełne `weryfikuj` + `e2e` raz po 01b (wyłączniki ruszają wszystkie panele), raz po 05d i w E21-07 —
przy spokojnej maszynie.

Warunki wstępne (prowadzący, przed E21-01a i E21-03a): wpis w dzienniku o rozpoczęciu etapu 21;
`.claude/agents/redaktor-poradnikow.md` — katalog `dane/budowa/listy/` (wspólny z `kierownik-budowy`,
zadania po kolei, nigdy równolegle); test budżetu (`tests/jednostkowe/architektura/start.test.ts`):
zakaz statycznego importu `@dane/budowa/listy/*`, `src/app/PanelList*.tsx`, `src/app/OknoFunkcji*.tsx`,
`src/app/funkcjeZestawy.ts`, `src/app/listyUi.ts`, `src/widok2d/listyPdf.ts` z `index`; `PowodMigawki`
+= `'przed-wyczyszczeniem-list'` z etykietą „Przed wyczyszczeniem list” w Historii wersji
(`src/zapis/autozapis.ts`, `HistoriaWersji.tsx`, test etykiety — jak `przed-importem-cen`);
`src/budowa/README.md` uzupełniony o pliki list; katalog `tests/jednostkowe/budowa/listy/`. Warstwy
i progi pokrycia `src/budowa/**`, `src/koszty/**` już są.

- **E21-00 Zapas budżetu startowego** — **zastąpione przez E23-00** (ADR-050 p. 2: bramka 23 zostawia
  zapas ≥ 3 000 B pod limitem 487 088 B). Wraca w brzmieniu niżej tylko, gdy przed etapem 21 zapas
  < 1 800 B (wpis w dzienniku). Brzmienie zapasowe (`inzynier-interfejsu`; zależy od: —): przeniesienie do leniwych
  kawałków kolejnych rzadkich sekcji startu (kandydaci wskazani pomiarem kawałków po `npm run build`
  i pomiarem sieci `start-2d`, nie z góry; także kod pobierany zaraz po starcie, który pomiar sieci
  liczy). _Gotowe, gdy:_ `dist/index.html` ≤ 485 288 B (≥ 1 800 B mniej niż limit 487 088 B; wartość
  w dzienniku); pomiar sieci w `start-2d` niższy o ≥ 1 800 B niż przed zadaniem (wartość w dzienniku);
  próg testu 520 kB i 490 000 B bez zmian; e2e przeniesionych sekcji zielone bez zmian testów; czas
  startu 2D nie gorszy (`start-2d.spec.ts`, mediana), `mobilne-wydajnosc` w progach.
- **E21-01 Funkcje włączane przez użytkownika** — Ustawienia → „Funkcje”, zestawy, wyłączenie chowa
  interfejs.
  - **E21-01a Odczyt funkcji i wyłączniki** (`inzynier-interfejsu`; zależy od: bramka 23) —
    `src/app/funkcje.ts` (ADR-049 p. 3–4: `FunkcjaId`, jednorazowy odczyt `wyl` z
    `planer-dzialki:funkcje`, `funkcjaWlaczona(id)`, `ustawWylaczone(lista)`); `xWlaczony()` w
    `asystentFlaga.ts`, `budowaFlaga.ts`, `cenyFlaga.ts` (∧ `kosztorys`), `geoportalFlaga.ts`,
    `gotowceFlaga.ts`, `kosztorysFlaga.ts`, `poradnikiFlaga.ts`, `pomocWlaczona()` = wdrożenie
    ∧ preferencja; nowe miejsca dla `meble` (paleta mebli, `SekcjaMebli`, `KartaStylow`) i
    `podpowiedzi` („Co dalej?”); licznik wersji funkcji w `App` jako `key` kontenera paneli. _Gotowe,
    gdy:_ testy jednostkowe odczytu (brak klucza, zły JSON, `v: 2`, nieznane id, `SecurityError` →
    wszystko włączone; wdrożenie `false` wygrywa z preferencją; `ceny` bez `kosztorys` → wyłączone);
    e2e `funkcje.spec.ts` (desktop + telefon) z preferencją w `addInitScript`: dla każdej funkcji
    jej przyciski i panele znikają (lista lokatorów w spec), na wzorcu z danymi modułu (`ceny-dom`,
    `budowa-dom-pietrowy`, meble) „Zapisz plik” daje plik **bajt w bajt** równy plikowi bez
    preferencji, po usunięciu preferencji i przeładowaniu dane są widoczne; `ustawWylaczone` w trakcie
    pracy (wywołanie z testu przez UI w 01b — tu przez przeładowanie) nie zmienia historii ani
    projektu; meble w rzucie i 3D rysowane przy wyłączonych `meble` (hak `__scena`); **pełne
    istniejące e2e zielone bez zmian testów**; JS startowy +≤ 300 B (wartość w dzienniku).
  - **E21-01b Okno „Ustawienia → Funkcje”** (`inzynier-interfejsu`; zależy od: 01a) — przycisk
    „Ustawienia” w nagłówku (ikona, `aria-label`, ≥ 44 px; na telefonie bez poziomego przewijania przy
    360 px), leniwe okno (`OknoFunkcji.tsx`, `funkcjeZestawy.ts`): wybór zestawu Prosty / Pełny /
    Ekspert z jednym zdaniem „dla kogo”, przełączniki funkcji z opisem „co zniknie” i zależnościami
    („Ceny wymagają Kosztorysu”), plakietka „w tym projekcie są dane” (np. „12 wydatków”) przy
    wyłączonej funkcji z danymi, „niedostępne w tej wersji” dla wyłączonych wdrożeniowo, poziom
    szczegółów, „Odbiory: wymagaj zdjęcia przed zakryciem” (`zz`), odnośnik do wyboru jakości grafiki 3D, „Przywróć domyślne (Pełny)”, zdanie
    „Wyłączenie chowa funkcję — Twoje dane zostają w projekcie”; ręczna zmiana → „Własny”;
    `poziomSzczegolow()` w leniwym `funkcjeZestawy.ts` dla paneli; wskazówka „Dopasuj aplikację do
    siebie” w „Co dalej?” (niski priorytet; treść — 05c, tu cel `panel: 'ustawienia'` jeśli gotowy, inaczej
    w 05d). _Gotowe, gdy:_ e2e (desktop + telefon): wybór „Prosty” chowa ceny i od razu (bez
    przeładowania) zmienia panele; włączenie z powrotem pokazuje panel z tymi samymi danymi; po
    przeładowaniu wybór trwa; „Ekspert” chowa asystenta i przyciski pomocy; zmiana jednego
    przełącznika → „Własny”; wyłączenie `kosztorys` wyłącza `ceny` z komunikatem; historia „Cofnij”
    bez nowych wpisów po przełączeniach; okno osiągalne klawiaturą (role `switch`/`radiogroup`,
    etykiety), fokus wraca do przycisku, kontrast AA w obu motywach, cele ≥ 44 px; audyt
    `mobilne-uklad` zielony; JS startowy +≤ 150 B (razem z 01a ≤ 450 B).
- **E21-02 Stan list w projekcie** — schemat 18, migracja, operacje.
  - **E21-02a Schemat 18 i migracja** (`inzynier-geometrii`; zależy od: —) — `checks?` wg ADR-049 p. 9
    (`state` ≤ 1000, `custom` ≤ 500, `StanPunktu` z `logbook` i `coveredPhotos` ≤ 4, `PunktWlasny`
    z `kind` `task`/`defect`/`decision`), `checkItemId?` w `WydatekSchemat`
    i `PozycjaWlasnaSchemat` (`moj-…` musi istnieć w `checks.custom` — błąd schematu), **`info?`
    najwyższego poziomu wg ADR-050 p. 9** (`name` 1…120, `investor` ≤ 120, `address` ≤ 200, `author`
    ≤ 120, `revision` ≤ 40 — teksty bez znaków sterujących, co najmniej jedno pole), migracja
    17 → 18 tylko numer, wzorzec `stary-format-v17-ceny` (baza cen, wydatki ze skanem, plan budowy,
    `checklist` E4-09, historia z `mergePriceBook` i `batch`). _Gotowe, gdy:_ wzorzec v17 migruje do
    ręcznego `.oczekiwane.json`; wszystkie wzorce przechodzą schemat 18 (podbite świadomie, wpis
    w dzienniku); test właściwości: dowolny poprawny v17 → poprawny v18; testy graniczne (1000/1001
    stanów, 500/501 własnych, 12/13 zdjęć, 4/5 zdjęć przed zakryciem, powtórzone zdjęcie, `kind` spoza listy, `on` bez `status`, stan `{}`
    odrzucony, `who` 80/81 zn., `notes` 1000/1001, `title` 0 i 201 zn., id `moj-abc` (za krótkie),
    powtórzone id własne, `checkItemId: 'moj-xxxxxx'` bez punktu własnego, data `2027-02-29`, `info`
    `{}` odrzucone, `name` 0/1/120/121 zn., znak sterujący odrzucony); pokrycie `schemat.ts`,
    `migracje.ts` bez spadku; `index` +≤ 0,9 kB (z `info`).
  - **E21-02b Operacje list** (`inzynier-geometrii`; zależy od: 02a) — `setCheckState`,
    `setCustomCheck`, `removeCustomCheck` (kaskada), `setChecks` (tylko `null`) wg ADR-049 p. 10;
    pusty kontener usuwany; `setProjectInfo { info: Info | null }` (ADR-050 p. 9; puste pola usuwane,
    pusty obiekt → brak `info`). _Gotowe, gdy:_ każda operacja ma test wykonania, odrzucenia (nieznany
    punkt własny, limit z przyczyną „Najwyżej 500 własnych punktów”, `setChecks` z wartością inną niż
    `null`) i cofnięcia (`toEqual`, także powrót do braku `checks`); odhacz + odznacz → projekt
    `toEqual` wyjściowy (bez pustego `checks`); `removeCustomCheck` punktu z 3 wydatkami i pozycją
    własną + cofnij przywraca `checkItemId`; `setConstructionPlan(null)` i `setCostPlan(null)` nie
    zmieniają `checks` (a `setCostPlan(null)` + cofnij przywraca `checkItemId` wydatków); `batch`
    z 500 `setCheckState` < 100 ms (spokojna maszyna); `setProjectInfo` — wykonanie, odrzucenie (121 zn.),
    cofnięcie `toEqual` do braku `info`; `index` +≤ 0,45 kB (razem z 02a ≤ 1,35 kB).
- **E21-03 Listy jako dane i logika**
  - **E21-03a Format list, indeks i pierwszy etap** (`kierownik-budowy`; zależy od: warunki wstępne) —
    `src/budowa/listy.ts` (schemat Zod pliku etapu i indeksu wg ADR-049 p. 7–8, `wczytajIndeksList`,
    `wczytajListeEtapu(id)`, `wczytajWszystkieListy` — dynamiczne `import()` per plik),
    `dane/budowa/listy/indeks.json` (17 etapów: `finanse`, 15 etapów procesu w kolejności `proces.json`,
    `po-budowie`), pliki wszystkich 17 etapów — **pełna treść tylko `stan-zero`** (wzór jakości do
    akceptacji przez właściciela i recenzję), pozostałe z ≥ 1 punktem; test danych
    `tests/jednostkowe/budowa/listy/dane.test.ts`. _Gotowe, gdy:_ test danych: id unikalne globalnie,
    nie zaczynają się od `moj-`, migawka listy id (kontrakt); etapy indeksu typu `proces` = niewycofane
    etapy `proces.json` w tej samej kolejności, id etapów list nie kolidują z procesem; `krok` istnieje
    i należy do etapu pliku; `listaKontrolna` — każdy z 7 kroków E4-09 w najwyżej jednym punkcie;
    `odwolania` w zestawie albo `doUzupelnienia`; `pozycjeCennika` w `dane/ceny/cennik.json`; `pojecia`
    w słowniku; `zrodla` — `poradnik`/`zrodlo` istnieje w poradniku albo `url` https z datą dostępu;
    liczby w `szczegol` tylko przy punkcie ze źródłem (lista wzorców jak E17-04a); brak liczb dni
    i lat przy terminach ustawowych, nazw firm, banków i marek (lista wzorców); `poCo` 1…300 zn.;
    `stan-zero`: każdy krok ≥ 1 punkt, ≥ 8 punktów, ≥ 3 podstawowe, ≥ 1 krytyczny (odbiór
    zanikowy); `proces.json` bez zmian (suma kontrolna w teście); `index` bez zmian.
  - **E21-03b Logika list** (`kierownik-budowy`; zależy od: 03a, 02b) — `src/budowa/postepList.ts`:
    `punktyEtapu(listy, projekt, procedura)` (dane + własne, wycofane ze stanem osobno, status z
    `checklist` dla `listaKontrolna`), `postepEtapu`, `postepCalosci` (ADR-049 p. 12), `filtruj(punkty,
'wszystkie' | 'do-zrobienia' | 'moje')`, `coTeraz(listy, projekt, proces, harmonogram?, dzien)`,
    `terminyPunktow(dzien)` (zaległe / na dziś), `operacjeOdhacz(punkt, projekt, dzien)` (z
    `operacjeStatusuKroku` dla E4-09), `propozycjaZamknieciaKroku`, ostrzeżenia (punkt nieznany ze
    stanem, `stepId` własnego spoza etapu). _Gotowe, gdy:_ wzorzec `listy-dom` (`budowa-dom-pietrowy`
    - `checks`: 25 odhaczonych w 4 etapach, 3 „nie dotyczy”, 4 własne, 2 zaległe `due`, punkt E4-09
      odhaczony przez `checklist`, stan punktu nieznanego) — postęp etapów i całości, „co teraz” na
      3 dni wzorcowe, filtry i ostrzeżenia = ręczny `listy-dom.listy-oczekiwane.json` (z treścią
      `stan-zero` i fikcyjną listą testową `listy-fikcyjne.json` dla pozostałych etapów — niezależnie od
      zmian treści); procedura `notification` vs `permit` zmienia tylko punkty z `procedura`; odhaczenie
      punktu E4-09 = `batch` z `setChecklistStep` (+ `setConstructionStep` przy planie); test
      właściwości: 0 ≤ postęp ≤ 100, 100 tylko przy komplecie, suma etapów = całość; 1000 punktów
      < 10 ms; pokrycie `src/budowa/**` w progach.
  - **E21-03c Ceny punktów** (`kosztorysant`; zależy od: 03b, 02b) — `src/koszty/listy.ts`:
    `cenyPunktow(kosztorys, projekt) → Map<id, { planGr | null, zModeluGr, wlasneGr, wydatkiGr,
podwojne: boolean }>` (ADR-049 p. 11; brutto jak w kosztorysie, wydatki minus zwroty), `budzet`
    przyjmuje etapy list (`finanse`, `po-budowie`) — wiersz tylko przy wydatkach, bez ostrzeżenia
    „nieznany etap”; `operacjeWydatkuPunktu` (`batch` [`setCostPlan`, `setExpense`] bez kosztorysu)
    i `operacjeCenyPlanowanej` (`setCostItem` `kpl` × 1 z `checkItemId`). _Gotowe, gdy:_ wzorzec
    `listy-dom` + `costs` z `kosztorys-dom` (cennik fikcyjny) i 6 wydatków z `checkItemId` (w tym
    zwrot i wydatek etapu `finanse`) oraz 2 pozycje własne z `checkItemId` — ceny punktów = ręczny
    `listy-dom.ceny-oczekiwane.json` (niezależny skrypt, bez kodu aplikacji); suma `wlasneGr` po
    punktach ≤ suma pozycji własnych kosztorysu (test właściwości); tabela budżetu `kosztorys-dom`
    bez `checkItemId` = dotychczasowy `.oczekiwane.json` bez zmian; CSV i PDF kosztorysu wzorców
    bajt w bajt bez zmian; 2000 wydatków < 10 ms.
  - **E21-03d Terminy i progi list jako odwołania** (`inzynier-regul`; zależy od: 03a) — wpisy
    `doUzupelnienia` (bez wartości i cytatów) dla kluczy używanych przez listy: zakończenie budowy
    i dokumenty (`PB-procedury.json`), przeglądy okresowe obiektu, dziennik budowy i EDB (data
    obowiązkowości — rozbieżne źródła, opis rozbieżności w `doUzupelnienia`), nowy zestaw `reguly/KC.json`
    (akt: Kodeks cywilny — umowa o roboty budowlane, rękojmia, gwarancja) i `reguly/PIT-ulgi.json`
    (ulga mieszkaniowa, termomodernizacyjna — ze wskazaniem sporności dla nowego domu); jednostka
    progu `lata`/`miesiace` w `src/reguly/schemat.ts`, jeśli potrzebna (całkowite ≥ 0). _Gotowe, gdy:_
    testy schematu reguł (ułamek odrzucony); test danych: zestawy przechodzą schemat, klucze unikalne,
    brak liczb w opisach (lista wzorców); każde `odwolania` list rozwiązywalne (rozszerzenie testu
    z 03a); `straznik-przepisow` potwierdza brak liczb z pamięci; zestawy WT-2024, PB-procedury
    (poza nowymi kluczami) i VAT bez zmian.
- **E21-04 Treść list na każdym etapie** — punkty z „Po co?” i szczegółem, źródła, odwołania
  (pełne wymagania danych z 03a obowiązują od zadania, w którym etap dostaje treść; po 04c — dla
  wszystkich etapów: każdy niewycofany krok ≥ 1 punkt, każdy etap ≥ 5 punktów i ≥ 3 podstawowe).
  - **E21-04a Finanse i formalności** (`kierownik-budowy`; zależy od: 03a, 03d) — etapy `finanse`
    (grupy: budżet i rezerwa — częsty błąd: brak rezerwy i brak kosztorysu; kredyt i zdolność
    kredytowa; wkład własny; kosztorys bankowy i harmonogram rzeczowo-finansowy; transze powiązane
    z etapami i dowody do transzy — faktury, wpisy w dzienniku, zdjęcia, protokół, inspekcja banku;
    rata od pierwszej transzy; operat szacunkowy; ubezpieczenia; ulgi i dotacje z `wazneDo`
    i źródłem urzędowym — bez nazw banków, bez stóp, kwoty programów tylko ze źródłem, inaczej
    `doUzupelnienia`), `dzialka-formalnosci`, `projekt` (grupy „Sprawdź wykonawcę” — rejestry
    CEIDG/KRS, OC, referencje i obejrzenie wcześniejszych budów, nie tylko cena; „Co musi być
    w umowie” — zakres z materiałami, terminy, harmonogram w załączniku, płatności za postęp, odbiory,
    zgłaszanie wad i czas usunięcia, kary umowne, podwykonawcy, aneksy na piśmie — odwołania do
    `reguly/KC.json`), `pozwolenie-zgloszenie`, `przylacza`. _Gotowe, gdy:_ test danych zielony z pełnymi wymaganiami
    dla 5 etapów; `straznik-przepisow` w recenzji potwierdza brak progów, terminów i stawek z pamięci
    (ulgi, VAT, terminy urzędowe tylko jako odwołania); `zweryfikowane`/status `do-recenzji`.
  - **E21-04b Od stanu zero do instalacji** (`kierownik-budowy`; zależy od: 04a) — etapy
    `stan-surowy-otwarty`, `dach`, `stan-surowy-zamkniety`, `instalacje` (uzupełnienie `stan-zero`
    po uwagach właściciela do wzoru z 03a); **odbiory częściowe przed zakryciem** (`rodzaj: 'odbior'`,
    `przedZakryciem`, krytyczne): podłoże gruntowe, szalunki, zbrojenie (układ, średnice, klasa stali
    vs dokument dostawy, otulina, startery, czystość prętów), instalacje przed betonowaniem (uziom
    połączony ze zbrojeniem, peszle, kanalizacja pod płytą — spadki, zabezpieczone wloty, doprowadzenie
    powietrza do kominka), izolacje przeciwwilgociowe; próby szczelności i pomiary elektryczne jako
    `odbior` z odpowiedzialnym `kierownik-budowy`/`wykonawca`; **decyzje „najpóźniej do”**
    (`rodzaj: 'decyzja'`, `najpozniejPrzed`): gniazda, punkty wody, przewody, wpusty przed tynkami
    i wylewkami. _Gotowe, gdy:_ test danych
    zielony dla 5 etapów; każda liczba w szczegółach ze źródłem (inaczej „wg projektu / karty
    technicznej producenta”).
  - **E21-04c Od tynków do życia w domu** (`kierownik-budowy`; zależy od: 04b) — `tynki-wylewki`,
    `elewacja`, `wykonczenie`, `zagospodarowanie`, `odbior` (`rodzaj: 'dokument'` z filtrem
    `procedura` = lista dokumentów zakończenia budowy dla procedury projektu: zawiadomienie albo
    wniosek, oryginał dziennika, oświadczenie kierownika, inwentaryzacja geodezyjna powykonawcza,
    protokoły prób i kominiarski, świadectwo charakterystyki energetycznej — `doPotwierdzenia`,
    e-Budownictwo; terminy tylko odwołaniami z 03d), `przeprowadzka-meble`, `po-budowie` (rękojmia
    a gwarancja — odwołania do `reguly/KC.json`; lista usterek jako zachęta do punktów własnych
    `defect` z terminem, zdjęciem i wykonawcą; przeglądy okresowe — odwołania; dokumentacja
    powykonawcza w jednym miejscu; serwis urządzeń). _Gotowe, gdy:_ test danych
    z pełnymi wymaganiami dla **wszystkich 17 etapów** (każdy niewycofany krok procesu ≥ 1 punkt,
    każdy etap ≥ 5 punktów i ≥ 3 podstawowe, 7 kroków E4-09 — każdy dokładnie w jednym punkcie);
    łącznie ≥ 150 punktów; `straznik-przepisow` — brak terminów rękojmi i przeglądów z pamięci.
  - **E21-04d Źródła i język dla nowicjusza** (`redaktor-poradnikow`; zależy od: 04c) — WebFetch
    źródeł dla punktów w `doUzupelnienia` i bez źródła (domeny z ADR-044 + urzędowe finansów —
    decyzja właściciela), „Po co?” prostym językiem (bez żargonu bez pojęcia ze słownika), brakujące
    hasła w `dane/poradniki/slownik.json`, status plików `do-recenzji`, streszczenia własnymi słowami.
    _Gotowe, gdy:_ test danych zielony; ≥ 80 % punktów ma źródło albo odwołanie (raport w dzienniku,
    reszta w `doUzupelnienia` z przyczyną); każde `pojecia` istnieje w słowniku; test czytelności
    „Po co?” (zdania ≤ 25 słów, lista wzorców żargonu bez pojęcia); recenzja `kierownik-budowy`
    (poprawność techniczna po zmianach języka).
- **E21-05 Listy w interfejsie**
  - **E21-05a Panel „Listy kontrolne”** (`inzynier-interfejsu`; zależy od: 01b, 03b) — leniwy
    (`PanelList.tsx`, `listyUi.ts`, dane dynamicznym `import()`): zakładka „Listy kontrolne” w panelu
    „Plan budowy” (domyślnie „Harmonogram” — dzisiejsza treść bez zmian) i osobny wpis, gdy
    `plan-budowy` wyłączony; postęp całości; etapy jako rozwijane sekcje z postępem (liczba i pasek
    z `aria-valuenow`), punkty z kratką (jedna operacja — `operacjeOdhacz`), „nie dotyczy”, „Po co?”
    i szczegół wg poziomu szczegółów (ADR-049 p. 6), grupy, punkty zaawansowane zwinięte w poziomie
    prostym, filtr „wszystkie / do zrobienia / moje”, sekcja „Co teraz” (≤ 3), punkty własne (dodaj,
    edytuj, usuń z potwierdzeniem), „Punkty wycofane”, plakietka „wersja robocza…” pełnym tekstem,
    propozycja „Oznacz krok jako zakończony” (tylko przy planie budowy), skróty eksperta, „Wyczyść
    listy” (potwierdzenie + migawka `przed-wyczyszczeniem-list`). _Gotowe, gdy:_ e2e
    `listy-panel.spec.ts` (desktop + telefon) na wzorcu `listy-dom`: postęp etapów = `.listy-oczekiwane.json`;
    odhaczenie punktu zmienia postęp, jedno „Cofnij” przywraca; odhaczenie punktu E4-09 pokazuje go
    jako zrobiony w kreatorze procedury i odwrotnie; filtr „moje” = oczekiwana liczba; punkt własny
    dodany → przeładowanie → jest; „Wyczyść listy” → migawka w Historii wersji, „Cofnij” przywraca;
    bez preferencji panel „Plan budowy” otwiera „Harmonogram” i **istniejące e2e planu budowy, osi
    czasu, suwaka 3D i notatnika zielone bez zmian**; poziom prosty: „Po co?” widoczne, szczegół pod
    „Więcej”; ekspert: `x` odhacza punkt z fokusem; wyłączone `listy` → brak zakładki, plik v18
    wczytuje się bez błędu; klawiatura i role (`checkbox`, nagłówki etapów), kontrast AA, cele ≥ 44 px,
    `mobilne-uklad` zielony; `index` bez zmian.
  - **E21-05b Szczegóły punktu: notatka, data, kto, zdjęcia, ceny** (`inzynier-interfejsu`; zależy od:
    05a, 03c) — rozwinięcie punktu: data zrobienia (domyślnie dziś), termin `due`, „kto” (podpowiedzi:
    „Ja” i wykonawcy z planu), „to moje”, notatka, zdjęcia z aparatu/pliku przez `zdjeciaBudowy.ts`
    (≤ 12, miniatury, zastępnik „zdjęcie na innym urządzeniu”), przy włączonym `kosztorys`: cena
    planowana (z modelu — tylko odczyt, „Dodaj cenę planowaną”, ostrzeżenie o podwójnym liczeniu),
    wydatki punktu z „Dodaj wydatek” (formularz wydatku z wypełnionym etapem, krokiem i punktem; skan
    paragonu); przy odbiorach `przedZakryciem`: „Zdjęcie przed zakryciem” (`coveredPhotos`) i „wpis
    w dzienniku budowy” (`logbook`), przy włączonej preferencji `zz` kratka nieaktywna bez zdjęcia
    (z wyjaśnieniem); usterki (`kind: 'defect'`) z terminem i wykonawcą, filtr „usterki otwarte”;
    plakietki „do potwierdzenia” i „sprawdź, czy program trwa” (po `wazneDo`); „Sprzątanie zdjęć”
    uwzględnia `checks.state[*].photos` i `coveredPhotos`; `eksportRodo.ts` obejmuje
    `who` i `notes`. _Gotowe, gdy:_ e2e (desktop + telefon): zdjęcie przy punkcie → przeładowanie →
    miniatura jest, plik zawiera tylko id zdjęcia; „Dodaj wydatek” w punkcie bez kosztorysu tworzy
    kosztorys i wydatek, suma etapu w panelu „Kosztorys” rośnie o kwotę, jedno „Cofnij” cofa oba; cena
    planowana punktu = `.ceny-oczekiwane.json`; wyłączony `kosztorys` → brak sekcji cen, dane
    zostają; usunięcie punktu własnego z wydatkiem + cofnij przywraca powiązanie; przy `zz` odbiór
    bez zdjęcia nie daje się odhaczyć, po zdjęciu — tak; plik z odbiorem odhaczonym bez zdjęcia
    (z innego urządzenia) wczytuje się bez błędu; test jednostkowy:
    sprzątanie nie usuwa zdjęcia punktu ani zdjęcia z migawki; na telefonie odhaczenie z notatką ≤ 3
    dotknięcia od otwarcia etapu; klawiatura i role; `index` bez zmian.
  - **E21-05c Pomoc i wskazówki list** (`projektant-ux`; zależy od: 03b) — `PANELE` += `listy`
    i `ustawienia` (`src/asystent/pomoc.ts`), pomoc panelu „Listy kontrolne” i „Funkcje” prostym
    językiem (`dane/scenariusze`), wskazówki „Co dalej?”: „Odhaczaj, co już zrobione” (gdy projekt
    bez `checks` i jest dom — tylko w zestawie Prosty, warunek kontekstu `zestaw`), „Dopasuj
    aplikację do siebie” (niski priorytet). _Gotowe, gdy:_ testy danych pomocy i wskazówek zielone
    (schemat, unikalność, panele istnieją); dotychczasowe wskazówki na wzorcach E12 bez zmian
    (test „co dalej” na wzorcach — oczekiwane bez zmian przy braku zestawu w kontekście).
  - **E21-05d Karta „Co teraz” i pomoc w panelu** (`inzynier-interfejsu`; zależy od: 05b, 05c) —
    leniwa karta „Co teraz” na pierwszym ekranie nad kartą „Co dalej” (ta jest już od E23-01a; ≤ 3 punkty z etapem, kratka,
    przejście do punktu w panelu; w Prostym zawsze przy domu w projekcie, w Pełnym tylko gdy projekt
    ma `checks`, w Ekspercie nigdy — ADR-049 p. 6; doczytanie przez `zaplanuj`), przyciski pomocy
    w panelu list i w oknie „Funkcje”, przekazanie `zestaw` do kontekstu wskazówek. _Gotowe, gdy:_
    e2e (desktop + telefon): „Prosty” na pustym projekcie z domem → karta z 3 punktami z etapu
    `finanse`; odhaczenie w karcie = jedna operacja, karta pokazuje następny punkt; „Pełny” bez
    `checks` → brak karty (istniejące e2e startu i „Co dalej?” bez zmian); `start-2d` — karta nie
    pobiera danych list przed pierwszym rysunkiem rzutu (pomiar sieci w limicie); klawiatura
    i role; `index` bez zmian.
- **E21-06 Eksport list**
  - **E21-06a PDF listy** (`inzynier-widoku-2d`; zależy od: 03b) — `src/widok2d/listyPdf.ts` wg
    ADR-049 p. 15 (etap albo całość, filtr, wersja „z wyjaśnieniami” / „ze szczegółami”, kratki,
    status, data, kto, notatka skrócona, postęp, plakietka wersji roboczej, zastrzeżenie). _Gotowe,
    gdy:_ test jednostkowy: PDF wzorca `listy-dom` ma oczekiwaną liczbę stron, tekst wyciągnięty
    z PDF zawiera tytuł każdego punktu wybranego etapu, postęp z `.listy-oczekiwane.json`,
    zastrzeżenie i polskie znaki; 300 punktów z notatkami — żaden wiersz nie jest ucięty na granicy
    strony; filtr „do zrobienia” pomija odhaczone.
  - **E21-06b Przyciski eksportu list** (`inzynier-interfejsu`; zależy od: 06a, 05d) — „Pobierz PDF”
    i „Udostępnij” (ADR-048) w panelu list (etap / całość, wersja), nazwa `listy-<projekt>-<RRRR-MM-DD>.pdf`,
    ostrzeżenie o danych osobowych jak przy „Zapisz plik”. _Gotowe, gdy:_ e2e (desktop + telefon):
    pobrany PDF zaczyna się od `%PDF-` i ma > 0 stron; „Udostępnij” tylko przy dostępnym share
    (podstawka w `addInitScript`); `index` bez zmian.
- **E21-06c Karta „Projekt” i tabliczka z nazwą** (`inzynier-interfejsu`, `inzynier-widoku-2d` — PDF;
  zależy od: 02b, 06b, E23-09a; z przeglądu UX 2026-11-18, p. 26) — leniwa karta „Projekt” w panelu
  (nazwa, inwestor, adres, autor, rewizja; jedno pole = jedna operacja `setProjectInfo` po
  zatwierdzeniu), nazwa w tytule karty przeglądarki i w nazwie pobieranego pliku (`<nazwa>-<RRRR-MM-DD>`,
  transliteracja polskich znaków, tylko gdy `info.name`), tabliczka PDF z E23-09a wypełniona na każdym
  arkuszu, `eksportRodo.ts` obejmuje `investor`, `address`, `author`. _Gotowe, gdy:_ e2e (desktop
  - telefon): wpisanie nazwy i inwestora → PDF: tekst każdej strony zawiera nazwę → przeładowanie →
    dane są → jedno „Cofnij” cofa pole; projekt bez `info` — nazwy plików i PDF jak po E23-09a; ostrzeżenie
    o danych osobowych przy „Zapisz plik” wymienia inwestora i adres; `index` +≤ 150 B.
- **E21-07 Test akceptacyjny etapu** (`tester`; zależy od: wszystkie powyżej) — wzorzec
  `listy-dom-pietrowy` (`ceny-dom-pietrowy` z E18-04 + `checks`: punkty odhaczone we wszystkich
  17 etapach, 6 „nie dotyczy”, 8 własnych (w tym 3 usterki `defect`), 10 zdjęć, 3 odbiory przed
  zakryciem ze zdjęciem i wpisem w dzienniku, 2 decyzje „najpóźniej do”, 5 terminów `due`, 8 wydatków z `checkItemId`,
  3 ceny planowane własne) z ręcznym `.oczekiwane.json` (postęp, „co teraz”, ceny punktów, budżet).
  _Gotowe (etap), gdy:_ e2e desktop + telefon: bez preferencji aplikacja jak przed etapem (zakładka
  „Harmonogram” domyślna) → „Ustawienia → Funkcje” → „Prosty” → karta „Co teraz” → odhaczenie
  z notatką i zdjęciem → wydatek przy punkcie → cena planowana → PDF listy → wyłączenie `listy`
  i `kosztorys` (UI znika, „Zapisz plik” bajt w bajt jak przed wyłączeniem) → włączenie (dane
  wracają) → „Ekspert” (skróty, szczegóły) → zapis/odczyt pliku schematu 18 bez zmian → cofnij → offline
  po instalacji SW (listy w precache); wyniki = oczekiwane; **pełne istniejące e2e zielone bez zmian
  testów (poza świadomymi zmianami opisanymi w dzienniku)**; JS startowy ≤ 487 088 B, pomiar sieci
  ≤ 490 000 B; pełne `weryfikuj` + `e2e` zielone przy spokojnej maszynie; recenzja etapu na Opus
  (`recenzent`: wyłączenie nigdy nie zmienia projektu, zależności funkcji, prywatność `who`/`notes`
  i zdjęć, dostępność; `straznik-przepisow`: brak liczb prawnych w `dane/budowa/listy`, `src/budowa`;
  `projektant-ux`: zrozumiałość dla nowicjusza — przegląd 3 etapów w poziomie prostym). **Pozycje 🟡
  dla właściciela** (nie blokują wpisu bramki): recenzja treści list przez osobę z uprawnieniami
  budowlanymi (do tego czasu „wersja robocza”); próba z 2–3 osobami bez doświadczenia (czas do
  pierwszego odhaczenia, zrozumiałość „Po co?”).

- **E21-08 Poprawki po recenzji etapu** (prowadzący; zależy od: recenzje E21-07) — ustalenia
  `recenzent`, `straznik-przepisow` i `projektant-ux` z E21-07 (lista w dzienniku), w rozłącznych katalogach:
  **08a** (`inzynier-geometrii`, `src/projekt`): `setChecks(null)` kaskadowo usuwa `checkItemId` punktów
  własnych z `costs`; `setCheckState(null)` dla osieroconego wpisu `moj-`. **08b** (`kierownik-budowy`,
  `src/budowa`): „Co teraz” — jedno miejsce dla krytycznego punktu `finanse`, dopóki niezrobiony.
  **08c** (`redaktor-poradnikow`, `dane/budowa/listy`, `dane/poradniki`): odwołania do reguł wg przeglądu
  strażnika, plakietka przy pustych regułach, `doPotwierdzenia` językiem użytkownika, krótsze listy
  w poziomie prostym, pojęcia. **08d** (`projektant-ux`, `dane/scenariusze`): wskazówki i pomoc.
  **08e** (`inzynier-interfejsu`, `src/app`): `doPotwierdzenia` jako plakietka, „Co teraz” tylko na
  własnej działce i z blokadą `zz`, wskazówki „Co dalej?” otwierają zakładkę/okno i respektują
  wyłączniki, licznik w poziomie prostym, nazwy przycisków, teksty okna „Funkcje”, odmiana liczebników.
  _Gotowe, gdy:_ każde ustalenie blokujące i ważne zamknięte albo opisane w dzienniku z powodem;
  testy na każdą poprawkę; budżet startu ≤ +300 B łącznie; potem E21-07 od nowa (wzorzec, e2e, pełne
  `weryfikuj` + `e2e`).

Ryzyka etapu: budżet startu (zapas ≥ 3 000 B po bramce 23, ADR-050 — 01a+01b ≤ 450 B, 02a+02b ≤ 1 350 B,
06c ≤ 150 B); ~150–250 punktów treści bez recenzji
osoby z uprawnieniami (plakietka, status `do-recenzji`); finanse i dotacje dezaktualizują się szybko
(źródło urzędowe, data dostępu, „sprawdź aktualne warunki”, odwołania do `reguly/`); lista mylona
z formalnym odbiorem (zastrzeżenie w panelu i PDF); nowicjusz przytłoczony liczbą punktów (poziom
prosty, zwijanie, „Co teraz” ≤ 3); użytkownik zapomina, że wyłączył moduł z danymi (plakietka w oknie
„Funkcje”); przebudowa paneli po przełączeniu (`key`) gubi stan rozwinięcia sekcji — akceptowane;
preferencja ginie przy czyszczeniu danych przeglądarki (wraca „Pełny”); dane osobowe w „kto”
i notatkach przy udostępnianiu pliku; historia rośnie z edycjami notatek; dwa źródła „zrobione” dla
kroków E4-09 rozwiązane jednym źródłem (`checklist`). Decyzje właściciela (rekomendacje jako decyzje
tymczasowe prowadzącego w ADR-049): preferencje per urządzenie (rekomendacja: tak, synchronizacja
z kontami); domyślny zestaw „Pełny” bez okna przy pierwszym uruchomieniu (rekomendacja: tak); etapy
„Finanse i przygotowanie” i „Po budowie” jako etapy list poza harmonogramem (rekomendacja: tak);
akceptacja wzoru treści `stan-zero` po E21-03a przed resztą treści (rekomendacja: tak — jedna runda
uwag taniej niż poprawki 17 etapów); załączniki PDF dopiero z etapem 10 (rekomendacja: tak); kto
recenzuje treść list (ta sama osoba co poradniki E19 — rekomendacja: tak); odblokowanie domen urzędowych
finansów dla WebFetch (gov.pl, BGK, NFOŚiGW — rekomendacja: tak).

## Etap 22 — Budowa dla profesjonalisty: przerwy technologiczne, transze, protokoły, energia, raporty (agenci: `inzynier-geometrii`, `kierownik-budowy`, `kosztorysant`, `inzynier-regul`, `inzynier-widoku-2d`, `inzynier-3d`, `inzynier-interfejsu`, `redaktor-poradnikow`, `tester`)

Cel (przegląd źródeł 2026-11-18, ADR-049 p. 17; przegląd UX 2026-11-18, ADR-050 p. 11): funkcje „dla
profesjonalisty”, które wymagają **nowej logiki lub schematu** — przerwy technologiczne w harmonogramie,
transze i rejestr zmian, protokoły prób z przypomnieniami, wpisy dla kierownika budowy, U przegród,
wskaźniki kosztów, postęp widoczny (3D wg list, zdjęcia, raport PDF), DXF, rysunek z wymiarami
wewnętrznymi i warstwami, warianty projektu. Nowicjusz ich nie widzi (zestaw „Prosty” — tylko raport
postępu).

Decyzje: **ADR-051** (schemat 19 jednym podbiciem: `costs.tranches`, `costs.loan`, `costs.changes`,
`construction.gaps`, `construction.weatherReserve`, `checks.state[*].protocols`/`repeat`/`period`,
`energy`; odwołania dowodów bez sprawdzania istnienia; U w mW/(m²·K) z λ w mW/(m·K) i grubości w mm —
arytmetyka wymierna na liczbach całkowitych; przerwy i wskaźniki jako dane ze źródłem albo puste —
bez wartości mechanizm daje wynik identyczny jak przed etapem; wynik protokołu wpisuje podpisujący,
aplikacja nie ocenia z norm; warianty projektu w przeglądarce (IndexedDB) + plik, **nie w pliku projektu**;
DXF R12 ASCII w `ANSI_1250`; 11 nowych funkcji w „Ustawienia → Funkcje” z polem `f: 2` w preferencji;
budżet startu z przydziałami per zadanie). Uzupełnia ADR-005, ADR-006, ADR-041, ADR-042, ADR-049,
ADR-050.

**Warunek startu: wpis bramki etapu 21 w dzienniku** (E21-07 powtórzone po E21-08, recenzja etapu).
Plan napisany przed tym wpisem na polecenie prowadzącego (2026-11-23) — jeśli bramka 21 zmieni schemat 18,
listy albo budżet, `architekt` aktualizuje ten plan przed E22-00a. **Etap 22 nie zależy od etapu 10**
(konta przesunięte na koniec): żadnej synchronizacji, serwera kont ani plików w chmurze; warianty i preferencje
— na urządzeniu.

**Źródła zablokowane (sieć: gov.pl, itb.pl, isap, api.sejm) — zadania zależne od właściciela, bez zgadywania.**
Mechanizm każdej funkcji powstaje na danych fikcyjnych w testach i na danych produkcyjnych **pustych**
(`doUzupelnienia`, uczciwy pusty stan); wartości wpisuje zadanie oznaczone **[właściciel]**, gdy właściciel
odblokuje domenę albo dostarczy tekst/kartę. Te zadania **nie są w bramce** (🟡). Dotyczy: progi U z tekstu
jednolitego WT (E22-06d), okresy rękojmi i przeglądów z KC/PB (wartości dla E22-04a — klucze istnieją od
E21-03d), przerwy technologiczne z kart technicznych/ITB (E22-01b), wskaźniki zł/m² (E22-07b), PN-ISO 9836
(E22-12, decyzja właściciela). Treść merytoryczna zawsze ze źródłem (URL + data dostępu) albo
z plakietką, status plików danych `do-recenzji`.

Poza etapem: konta i synchronizacja wariantów/preferencji (etap 10), kalkulator zdolności kredytowej
i oprocentowanie, dopłata zimowa jako kwota (wymaga źródła cen), automatyczna ocena wyników prób z norm,
eksport do formatu EDB (brak publicznej specyfikacji w dostępnych źródłach), poprawki ΔU (mostki,
łączniki) i charakterystyka energetyczna budynku (EP), DWG, import DXF.

**Kolejność:** **(bramka 21) → E22-00a → E22-02a ‖ E22-06a ‖ E22-09a → E22-02b ‖ E22-00b ‖ E22-01a ‖
E22-07a → E22-10a ‖ E22-03a ‖ E22-04a ‖ E22-06b → E22-01c ‖ E22-04b ‖ E22-05a ‖ E22-11a → E22-03b ‖
E22-05b ‖ E22-08a → E22-04c ‖ E22-08c → E22-06c → E22-09b → E22-08b → E22-10b → E22-08d → E22-11b →
E22-13 → E22-14 → E22-13 (powtórzenie).** Zadania **[właściciel]** (E22-01b, E22-06d, E22-07b, E22-12)
— w dowolnym momencie po swoich zależnościach, gdy jest źródło, nigdy równolegle z innym zadaniem w tym
samym pliku danych. Równolegle (‖) tylko rozłączne katalogi, najwyżej jedno zadanie z e2e w grupie, a podbicie
wzorców `*.planer.json` (02a) nigdy równolegle z e2e: 02a (`src/projekt/schemat.ts`, `src/zapis/migracje.ts`,
`tests/wzorcowe`) ‖ 06a (`src/geometria`) ‖ 09a (`src/widok2d/dxf.ts`) — bez e2e; 02b (`src/projekt`) ‖ 00b
(`src/app`, e2e) ‖ 01a (`src/budowa`, `dane/budowa/przerwy.json`) ‖ 07a (`src/koszty`, `dane/ceny`); 10a
(`src/widok2d`, e2e) ‖ 03a (`src/koszty`) ‖ 04a (`src/budowa`, `dane/budowa/protokoly.json`) ‖ 06b
(`src/reguly`, `reguly/`); 01c (`src/app`, e2e) ‖ 04b (`src/widok2d`) ‖ 05a (`src/budowa`) ‖ 11a
(`src/zapis`); 03b (`src/app`, e2e) ‖ 05b (`src/widok2d`) ‖ 08a (`src/budowa`); 04c (`src/app`, e2e) ‖ 08c
(`src/widok2d`); dalej po jednym (każde z e2e). **Wszystkie zadania `src/app` po kolei** (00b, 01c, 03b, 04c, 06c, 09b, 10b, 08d, 11b); `src/budowa` po kolei
(01a, 04a, 05a, 08a); `src/widok2d` po kolei (09a, 10a, 04b, 05b, 08c); `src/koszty` po kolei (07a, 03a).
Każdy wykonawca uruchamia tylko swoje spec; **przed każdym e2e `npm run build -- --mode e2e`** i sprawdzenie,
że na porcie 4173 nie wisi stary serwer (`reuseExistingServer` — osierocony serwer daje testy na starym
buildzie). Pełne `weryfikuj` + `e2e` raz po 00b (nowe wyłączniki), raz po 09b (okno „Eksport” zmienia
nagłówek panelu) i w E22-13 — przy spokojnej maszynie.

**Budżet startu (ADR-051 p. 12).** Przed etapem: suma `.js` z `dist/index.html` ≈ 478 600 B (limit 487 088 B,
zapas ≈ 8 500 B); pomiar sieci — limit **487 000 B** w `akceptacja-etap23.spec.ts` (ostrzejszy niż 490 000 B
w pozostałych — obowiązuje ostrzejszy). Przydziały (przyrost `dist/index.html` względem pomiaru przed zadaniem,
wartość w dzienniku przy **każdym** zadaniu, także spoza `src/app`): 00b ≤ 150 B, 02a ≤ 1 800 B, 02b ≤ 1 000 B,
**każde inne zadanie ≤ 100 B (cel 0)**; etap łącznie ≤ 4 000 B. Przekroczenie przydziału o > 100 B → wpis
w dzienniku i decyzja prowadzącego **przed** następnym zadaniem `src/app`. Wszystko nowe — leniwie
(dynamiczny `import()`); leniwe moduły biorą stałe wdrożenia z `src/app/funkcje.ts`, **nigdy nie importują
`kosztorysFlaga` ani innych `*Flaga.ts`** (wydzielony kawałek trafia do startu i łamie
`scena3d.spec.ts:139`). Zakazy statycznego importu z `index` (test `start.test.ts`, warunek wstępny E22-00a):
`src/budowa/{przerwy,protokoly,wpisyDziennika}.ts`, `src/koszty/{finanse,wskazniki}.ts`,
`src/geometria/przenikanie.ts`, `src/reguly/energia.ts`, `src/zapis/warianty.ts`,
`src/widok2d/{dxf,protokolPdf,wpisyPdf,raportPostepuPdf,warstwyRzutu}.ts`, `src/app/{PanelFinansow,
PanelEnergii,OknoEksportu,Protokol,Przerwy,RaportPostepu,Warianty,WarstwyRzutu}*.tsx`,
`@dane/budowa/{przerwy,protokoly}.json`, `@dane/ceny/{wskazniki,stany-budowy}.json`.

Warunki wstępne (prowadzący, w E22-00a): wpis o starcie etapu 22 w dzienniku; zakazy importów (wyżej);
`.claude/agents/redaktor-poradnikow.md` — pliki `dane/budowa/przerwy.json` i `dane/ceny/wskazniki.json`
(wspólne z `kierownik-budowy`/`kosztorysant`, zadania po kolei); `PowodMigawki` += `'przed-przywroceniem-wariantu'`
z etykietą „Przed przywróceniem wariantu” w Historii wersji (`src/zapis/autozapis.ts`, `HistoriaWersji.tsx`, test
etykiety — jak `przed-wyczyszczeniem-list`); katalogi `tests/jednostkowe/budowa/przerwy/`,
`tests/jednostkowe/koszty/finanse/`; `src/budowa/README.md`, `src/koszty/README.md`, `src/widok2d/README.md`
uzupełnione o nowe pliki. Warstwy bez zmian (ADR-003: `budowa` może czytać `reguly`, `koszty` — `budowa`,
`widok2d` — `budowa` i `koszty`).

- **E22-00a Bramka 21, budżet i warunki wstępne** (prowadzący; `inzynier-interfejsu` tylko w wariancie
  odzysku; zależy od: bramka 21) — pomiar `dist/index.html` (build produkcyjny) i sieci (`start-2d`,
  `akceptacja-etap23`, build `--mode e2e`, mediana 5 wczytań) na czystym drzewie. Gdy zapas `dist` ≥ 5 000 B
  **i** zapas sieci do 487 000 B ≥ 3 000 B — tylko wpis z wartościami; inaczej odzysk wg brzmienia E21-00
  (kandydaci z pomiaru kawałków, nie z góry). _Gotowe, gdy:_ wpis bramki 21 jest w dzienniku; wartości obu
  pomiarów w dzienniku; zapasy ≥ 5 000 B i ≥ 3 000 B (po ewentualnym odzysku — e2e przeniesionych sekcji
  zielone bez zmian testów); test `start.test.ts` z nowymi zakazami zielony (zakaz działa — próba
  statycznego importu w teście negatywnym); `PowodMigawki` z etykietą i testem; README warstw uzupełnione.
- **E22-00c Odzysk budżetu startu** (`inzynier-interfejsu`; zależy od: 02b) — po przyjęciu przekroczenia E22-02a
  (dziennik): brzmienie zapasowe E21-00 — przeniesienie rzadkich sekcji startu do leniwych kawałków (kandydaci
  z pomiaru kawałków i sieci, nie z góry). _Gotowe, gdy:_ suma `.js` z `dist/index.html` i pomiar sieci
  `start-2d` niższe o ≥ 3 500 B niż po 02b (wartości w dzienniku); e2e przeniesionych sekcji zielone bez zmian
  testów; czas startu 2D nie gorszy.
- **E22-00b Funkcje etapu 22 w „Ustawienia → Funkcje”** (`inzynier-interfejsu`; zależy od: 02a) —
  `FunkcjaId` += `przerwy`, `finanse-budowy`, `zmiany`, `protokoly`, `wpisy-kierownika`, `energia`,
  `wskazniki`, `raport-postepu`, `eksport-cad`, `rysunek-pro`, `warianty` (ADR-051 p. 11); zależności
  w leniwym `funkcjeZestawy.ts` (`finanse-budowy`, `zmiany`, `wskazniki` wymagają `kosztorys`; `przerwy`,
  `wpisy-kierownika` — `plan-budowy`; `protokoly` — `listy`); zestawy: Prosty — tylko `raport-postepu`,
  Pełny — wszystkie poza `energia`, Ekspert — wszystkie; preferencja `f: 2` (ADR-051 p. 11: id spoza listy
  znanej zapisanej preferencji przyjmuje domyślną wartość jej zestawu); w `funkcje.ts` tylko tablica
  domyślnie wyłączonych nowych id per zestaw. Interfejsy funkcji powstają w dalszych zadaniach; tu
  przełączniki z opisem „co zniknie” i plakietka „w tym projekcie są dane” liczona z pól schematu 19.
  _Gotowe, gdy:_ testy jednostkowe: preferencja bez `f` z `z: 'prosty'` → nowe funkcje poza `raport-postepu` wyłączone, z `z: 'pelny'` → włączone poza `energia`, `z: 'wlasny'` →
  jak Pełny; preferencja `f: 2` → tylko `wyl`; nieznane `f` → jak brak `f`; zależności (`kosztorys`
  wyłączony → `finanse-budowy`, `zmiany`, `wskazniki` wyłączone z komunikatem); e2e `funkcje-okno.spec.ts`
  rozszerzone (desktop + telefon): 11 nowych przełączników z opisem i zależnością, „Prosty”/„Pełny”/„Ekspert”
  ustawiają je wg tabeli, zapis zawiera `f: 2`; **istniejące e2e zielone bez zmian testów**; JS startowy
  +≤ 150 B.
- **E22-02 Schemat 19 i operacje** (ADR-051 p. 1–5).
  - **E22-02a Schemat 19 i migracja** (`inzynier-geometrii`; zależy od: 00a) — pola i limity wg ADR-051
    p. 2 (`TranszaSchemat`, `KredytSchemat`, `ZmianaZakresuSchemat`, `PrzerwaProjektuSchemat`,
    `ProtokolSchemat`, `PowtarzanieSchemat`, `OkresSchemat`, `PrzegrodaSchemat`, `WarstwaPrzegrodySchemat`),
    `WERSJA_SCHEMATU = 19`, migracja 18 → 19 tylko numer, wzorzec `stary-format-v18-listy` (kopia
    `listy-dom-pietrowy` w v18 — `checks` z `custom`, `info`, wydatki z `checkItemId`, historia
    z `setCheckState` i `batch`). _Gotowe, gdy:_ wzorzec v18 migruje do ręcznego `.oczekiwane.json`;
    wszystkie wzorce przechodzą schemat 19 (podbite świadomie, wpis w dzienniku); test właściwości:
    dowolny poprawny v18 → poprawny v19; testy graniczne (50/51 transz, 20/21 etapów transzy, 50/51 dowodów
    każdego rodzaju, powtórzony dowód, `amount` 0, `paidOn` bez `planOn` dozwolone, 200/201 zmian, `delta` 0
    odrzucone i ±(2⁵³−1) przyjęte, `status` spoza listy, 200/201 przerw, `days` 365/366, `url` http
    odrzucony, `weatherReserve` 0 odrzucone, 1 i 365 przyjęte, 366 odrzucone, 10/11 protokołów punktu, 500/501 protokołów w projekcie,
    30/31 wartości, wartość ułamkowa odrzucona, `everyMonths` 0/1/120/121, `months` 0/1/600/601, 20/21
    przegród, 12/13 warstw, `thickness` 0/1/2000/2001, `lambda` 0/1/5000/5001, przegroda okna bez
    `uValue` odrzucona, warstwy w oknie odrzucone, pusta `energy` odrzucona, znak sterujący
    w nazwie odrzucony); pokrycie `schemat.ts`, `migracje.ts` bez spadku; `index` +≤ 1 800 B.
  - **E22-02b Operacje schematu 19** (`inzynier-geometrii`; zależy od: 02a) — `setTranche`,
    `removeTranche`, `setLoan`, `setScopeChange`, `removeScopeChange`, `setTechGap`,
    `setWeatherReserve`, `setPartition`, `removePartition`, `setEnergy` (tylko `null`) wg ADR-051 p. 3;
    protokoły, powtarzanie i okresy przez istniejące `setCheckState`; puste kontenery usuwane. _Gotowe,
    gdy:_ każda operacja — test wykonania, odrzucenia (limit z przyczyną po polsku, np. „Najwyżej 50
    transz”; `setTranche` bez `costs` → `brak-kosztorysu`; `setTechGap` bez `construction` →
    `brak-planu-budowy`) i cofnięcia (`toEqual`, także powrót do braku pola); dodaj + usuń → projekt
    `toEqual` wyjściowy (bez pustych list); `removeExpense`, `removeJournalEntry`, `removeCustomCheck`,
    `removeContractor` **nie** zmieniają transz ani zmian (ADR-051 p. 4 — odwołania bez kaskady; test);
    `setCostPlan(null)` usuwa transze, kredyt i zmiany, cofnij przywraca; `setConstructionPlan(null)` usuwa
    przerwy i rezerwę, nie rusza `energy` ani `checks`; `batch` [`setCostPlan`, `setTranche`] — jedno
    cofnięcie; `batch` z 500 `setCheckState` z protokołem < 100 ms (spokojna maszyna); `index` +≤ 1 000 B
    (razem z 02a ≤ 2 800 B).
- **E22-01 Przerwy technologiczne w harmonogramie** (ADR-051 p. 6) — funkcja `przerwy`.
  - **E22-01a Format przerw i harmonogram** (`kierownik-budowy`; zależy od: 02a) — `dane/budowa/przerwy.json`
    (`{ wersja, data, status: 'do-recenzji', przerwy: [{ id, po: idKroku, przed: idKroku, rodzaj:
'schniecie' | 'dojrzewanie' | 'osiadanie' | 'inne', opis ≤ 300, dni?: int 0…365, zrodla?, doUzupelnienia?,
warunekTemperatury?: { zrodla?, doUzupelnienia? } }] }`; **wszystkie `dni` puste z `doUzupelnienia`**,
    dopóki nie ma źródła — E22-01b), `src/budowa/przerwy.ts` (`wczytajPrzerwy`, `przerwyObowiazujace(dane,
projekt) → Map<id, { po, przed, dni, zrodlo: 'dane' | 'karta' }>` — przerwa z projektu nadpisuje dane,
    przerwa bez `dni` pominięta), opcja `przerwy?: ReadonlyMap<…>` i `rezerwaDni?` w
    `OpcjeHarmonogramu` / `planPrzejsciemWPrzod` (krok `przed` zaczyna najwcześniej `koniec(po) + dni`;
    rezerwa pogodowa dodawana do końca ostatniego kroku, nie przesuwa kroków), ostrzeżenie
    `lamie-przerwe` przy datach ręcznych/faktycznych (start `przed` < koniec `po` + dni), informacja
    `sezon-zimowy` tylko gdy przerwa ma `warunekTemperatury` ze źródłem (bez miesięcy na sztywno).
    _Gotowe, gdy:_ test danych (`po`/`przed` istnieją w `proces.json` i `przed` zależy pośrednio od `po`;
    id unikalne; `dni` tylko przy `zrodla` z `url` https i datą dostępu albo karcie technicznej; brak liczb
    w `opis` — lista wzorców jak E17-04a); **wzorce `budowa-plan`, `budowa-dom-pietrowy`, `kosztorys-dom`
    i oś czasu — wyniki bez zmian przy danych produkcyjnych** (przerwy bez wartości) — dotychczasowe
    `.oczekiwane.json` nietknięte; na danych fikcyjnych `tests/wzorcowe/przerwy-fikcyjne.json`
    i wzorcu `przerwy-plan` (`budowa-plan` + 3 przerwy z karty w `construction.gaps` + rezerwa 14 dni)
    harmonogram = ręczny `przerwy-plan.oczekiwane.json` (niezależny skrypt, bez kodu aplikacji); przerwa
    z karty wygrywa z danymi; test właściwości: przerwy nigdy nie skracają harmonogramu, 0 dni = brak
    przerwy; 90 kroków × 200 przerw < 10 ms; `proces.json` bez zmian (suma kontrolna); pokrycie
    `src/budowa/**` w progach.
  - **E22-01d Przerwy we wszystkich widokach** (`kierownik-budowy` → `inzynier-interfejsu`; zależy od: 01c) — po
    E22-01c (dziennik): opcjonalne `opcje` (przerwy, rezerwa) w `operacjeZaplanuj` (`src/budowa/operacje.ts`)
    i usunięcie opakowania `operacjeZaplanujZPrzerwami` z `src/app/przerwyDane.ts`; wspólny sposób liczenia
    harmonogramu z przerwami w `SuwakBudowy`, `KartaCoTeraz`, `PanelList`, `notatnikUi`. _Gotowe, gdy:_ te same daty
    kroków we wszystkich widokach przy wpisanej przerwie i rezerwie (e2e); bez przerw wyniki jak dotąd (wzorce
    E16/E17 bez zmian); budżet startu ≤ 60 B.
- **E22-01b Źródła wartości przerw [właściciel]** (`redaktor-poradnikow`, recenzja `kierownik-budowy`;
  zależy od: 01a i dostęp do kart technicznych producentów / publikacji ITB albo pliki od właściciela) —
  wartości `dni` i warunku temperatury tylko ze źródłem (URL + data dostępu, rodzaj materiału, nie marka
  w opisie), rozbieżne źródła → `doUzupelnienia` z opisem rozbieżności, „karta techniczna Twojego materiału
  ma pierwszeństwo” w opisie. _Gotowe, gdy:_ test danych zielony; każda wartość ze źródłem; wzorce
  produkcyjne z nowym `.oczekiwane.json` **świadomie** (lista zmienionych dat w dzienniku); recenzja
  `kierownik-budowy`. Poza bramką.
  - **E22-01c Przerwy w interfejsie** (`inzynier-interfejsu`; zależy od: 01a, 02b, 00b) — leniwa sekcja
    „Przerwy technologiczne” w kroku planu budowy (przerwa z danych: opis, źródło albo plakietka „brak
    potwierdzonej wartości — wpisz z karty technicznej”; „Wpisz z karty” = `setTechGap` z dniami i odnośnikiem
    https), pole „Rezerwa pogodowa” w planie (`setWeatherReserve`), ostrzeżenie `lamie-przerwe` przy kroku
    i na osi czasu, „Zaplanuj od daty” liczy przerwy. _Gotowe, gdy:_ e2e `przerwy.spec.ts` (desktop + telefon)
    na wzorcu `przerwy-plan` z danymi fikcyjnymi (`window.__PLANER_PRZERWY__` tylko w trybie e2e, jak
    `__PLANER_LISTY__`): daty kroków = `.oczekiwane.json`; wpisanie przerwy z karty przesuwa następny krok
    o oczekiwaną liczbę dni, jedno „Cofnij” przywraca; ręczna data łamiąca przerwę → ostrzeżenie przy kroku;
    rezerwa widoczna w podsumowaniu; wyłączone `przerwy` → brak sekcji, plik bajt w bajt bez zmian, daty
    harmonogramu **dalej liczone z przerwami** (wyłączenie chowa tylko interfejs); bez danych przerw (dane
    produkcyjne) — istniejące e2e planu budowy, osi czasu i suwaka 3D zielone bez zmian; klawiatura, role,
    cele ≥ 44 px, `mobilne-uklad` zielony; `index` +≤ 100 B.
- **E22-03 Finanse budowy: transze, harmonogram rzeczowo-finansowy, rejestr zmian** (ADR-051 p. 7) —
  funkcje `finanse-budowy`, `zmiany`.
  - **E22-03a Logika finansów** (`kosztorysant`; zależy od: 02b, 07a) — `src/koszty/finanse.ts`:
    `harmonogramRzeczowoFinansowy(kosztorys, budzet, harmonogram | null, projekt) → WierszHRF[]` (na transzę:
    etapy, plan kosztu etapów z budżetu w gr, kwota transzy, data planu z końca ostatniego etapu
    w harmonogramie albo `planOn`, wydatki etapów do dziś, różnica), `kompletnoscTranszy(transza, projekt,
listy | null) → { brakuje: { faktury, zdjecia, wpisy, punkty: id[] }, usuniete: id[], komplet }` (faktura
    = wydatek z `document.kind: 'invoice'`; punkty wymagane muszą być `done`; dowód usunięty z projektu
    liczony jako brak), `propozycjaTransz(stanyBudowy, proces)` (z `dane/ceny/stany-budowy.json` — tylko
    propozycja do edycji), `rataInformacyjna(kredyt, transze, dzien) → { odDnia, liczbaRat, sumaGr } | null`
    (kwota raty wpisana przez użytkownika × pełne miesiące od wypłaty pierwszej transzy, **bez
    oprocentowania**), `wplywZmian(zmiany) → { przyjeteGr, proponowaneGr, odrzuconeGr, wgEtapu }`,
    `csvFinansow(…)` (separator i format kwot jak CSV kosztorysu). Budżet, tabela i CSV/PDF kosztorysu
    **nie** uwzględniają zmian ani transz (ADR-051 p. 7). _Gotowe, gdy:_ wzorzec `finanse-dom`
    (`listy-dom-pietrowy` + 4 transze z dowodami, w tym 1 usunięty wydatek i 1 punkt własny, kredyt z ratą,
    6 zmian: 3 przyjęte (w tym ujemna), 2 proponowane, 1 odrzucona) — HRF, kompletność, rata na 3 dni
    wzorcowe, wpływ zmian = ręczny `finanse-dom.oczekiwane.json` z niezależnego skryptu
    `finanse-dom-licz.py` (bez kodu aplikacji); CSV = `finanse-dom.oczekiwane.csv` bajt w bajt; **budżet,
    CSV i PDF kosztorysu wszystkich wzorców bajt w bajt bez zmian**; test właściwości: suma `wgEtapu` =
    suma przyjętych, rata 0 przed pierwszą wypłatą, kwoty w `bigint` ograniczone do ±(2⁵³−1); 50 transz
    × 2000 wydatków < 10 ms; pokrycie `src/koszty/**` w progach.
  - **E22-03b Panel „Finanse budowy”** (`inzynier-interfejsu`; zależy od: 03a, 01c, 07a) — leniwa zakładka
    „Finanse” w panelu „Kosztorys” (domyślnie dotychczasowa zakładka): transze (dodaj z propozycji albo
    ręcznie, etapy, kwota, daty, dowody — wybór z wydatków, zdjęć, punktów list i wpisów notatnika,
    lista „do wniosku o transzę brakuje: …” z odmianą `odmien`), rata informacyjna z dopiskiem „bez
    oprocentowania — kwotę raty podaje bank”, rejestr zmian (aneks / zmiana zakresu, wykonawca, różnica,
    status, zdjęcie, suma wpływu), „Pobierz CSV”, przy wskaźnikach z danymi — linia porównania z E22-07a
    (bez danych — nic); ostrzeżenie o danych finansowych przy „Udostępnij” (`eksportRodo.ts`). Bez
    kosztorysu dodanie transzy = `batch` [`setCostPlan`, `setTranche`]. _Gotowe, gdy:_ e2e
    `finanse-budowy.spec.ts` (desktop + telefon) na wzorcu `finanse-dom`: HRF i braki = `.oczekiwane.json`;
    dołączenie faktury zmniejsza „brakuje” o 1, jedno „Cofnij” przywraca; transza na pustym projekcie tworzy
    kosztorys, jedno „Cofnij” cofa oba; zmiana przyjęta zmienia sumę wpływu, **suma budżetu w zakładce
    „Kosztorys” bez zmian**; pobrany CSV = `.oczekiwane.csv`; wyłączone `zmiany` → brak rejestru, transze
    zostają; wyłączone `kosztorys` → brak zakładki, plik bajt w bajt; istniejące e2e kosztorysu, wydatków
    i cen zielone bez zmian; klawiatura, role, kontrast AA, cele ≥ 44 px; `index` +≤ 100 B.
- **E22-04 Protokoły prób i przypomnienia okresowe** (ADR-051 p. 8) — funkcja `protokoly`.
  - **E22-04a Rodzaje protokołów, okresy i przypomnienia** (`kierownik-budowy`; zależy od: 02a, 01a) —
    `dane/budowa/protokoly.json` (`{ wersja, status: 'do-recenzji', rodzaje: [{ id, nazwa, opis, punkty:
idPunktuList[], pola: [{ id, nazwa, jednostka: JednostkaPomiaru, rodzaj: 'liczba' | 'tak-nie', min?, max? }],
zrodla?, doUzupelnienia? }] }` — woda, c.o., gaz, kanalizacja, instalacja elektryczna (rezystancja izolacji,
    impedancja pętli, ciągłość połączeń wyrównawczych, RCD: prąd i czas zadziałania), kominiarski; **bez
    wymaganych wartości z norm** — „wymagana wartość wg projektu / normy — wpisuje wykonujący próbę”; `min`/`max`
    to tylko granice wiarygodności wpisu), `src/budowa/protokoly.ts` (`wczytajProtokoly`, `rodzajeDlaPunktu`,
    `walidujProtokol(rodzaj, protokol) → Wynik`), `src/budowa/daty.ts` += `dodajMiesiace(dzien, n)` (koniec
    miesiąca przycinany: 2027-01-31 + 1 → 2027-02-28), `src/budowa/przypomnienia.ts` += `przypomnieniaOkresowe(projekt,
widokList, zestawy, dzien) → Przypomnienie[]` (`repeat`: następny termin `from` + k·`everyMonths`;
    `period`: koniec = `from` + `months`, a bez `months` — wartość z `reguly/` przez odwołanie punktu
    `okres?: { zestaw, klucz }`; pusty próg → przypomnienie „sprawdź okres w umowie / u prawnika” bez daty).
    Nowe pole punktu list `okres?` w `src/budowa/listy.ts` i w punktach rękojmi/gwarancji/przeglądów
    (`po-budowie`, odwołania do istniejących kluczy E21-03d). _Gotowe, gdy:_ test danych (pola z jednostką
    z listy ADR-051 p. 8, `punkty` istnieją w listach, brak liczb poza `min`/`max`, `straznik-przepisow`
    potwierdza brak wymaganych wartości z pamięci); `dodajMiesiace` — tablica przypadków (31.01, 29.02 w roku
    przestępnym i nie, grudzień → styczeń) i własność monotoniczności; przypomnienia na wzorcu `protokoly-dom`
    (`listy-dom-pietrowy` + 4 protokoły, 3 `repeat`, 2 `period` — jeden z `months`, jeden z odwołaniem)
    z regułami fikcyjnymi (`protokoly-dom.reguly-fikcyjne.json`, okres z wartością) i bez nich (produkcyjne
    puste) = ręczny `protokoly-dom.oczekiwane.json` na 3 dni; dotychczasowe przypomnienia wzorców E16 bez
    zmian; pokrycie `src/budowa/**` w progach.
  - **E22-04b PDF protokołu** (`inzynier-widoku-2d`; zależy od: 04a, 10a) — `src/widok2d/protokolPdf.ts`
    (leniwie, `pdf-lib` i fonty ADR-034): rodzaj, data, punkt listy i etap, tabela pól z wartością i jednostką,
    wynik „pozytywny / negatywny” wpisany przez podpisującego, podpisujący, pola na podpisy odręczne, notatka,
    zastrzeżenie „Formularz pomocniczy — nie zastępuje protokołu wymaganego przepisami ani projektem; wymagane
    wartości wg projektu i norm”. _Gotowe, gdy:_ test jednostkowy na `protokoly-dom`: tekst z PDF zawiera
    nazwy pól, wartości z jednostkami, wynik, zastrzeżenie i polskie znaki; 30 pól — jedna strona albo podział
    bez ucięcia wiersza; nazwa `protokol-<rodzaj>-<RRRR-MM-DD>.pdf` (z `info.name`, jak E21-06c).
  - **E22-04c Protokoły i przypomnienia w interfejsie** (`inzynier-interfejsu`; zależy od: 04a, 04b, 03b) —
    w „Termin, zdjęcie, notatka” punktu z rodzajem protokołu: „Dodaj protokół” (formularz pól z danych,
    wartości całkowite w jednostce z etykietą, wynik, podpisujący, notatka — jedno zatwierdzenie = jedna
    `setCheckState`), lista protokołów punktu, „Pobierz PDF”; „Powtarzaj co … miesięcy” i „Okres rękojmi /
    gwarancji od …” (z wartością z reguł albo wpisaną z umowy, plakietka „okres z przepisów — do
    potwierdzenia”, gdy reguła pusta); przypomnienia okresowe w istniejącej sekcji przypomnień planu budowy
    i w karcie „Co teraz” (zaległe). `eksportRodo.ts` obejmuje `signedBy`. _Gotowe, gdy:_ e2e
    `protokoly.spec.ts` (desktop + telefon) na `protokoly-dom`: dodanie protokołu → przeładowanie → jest,
    plik zawiera wartości całkowite; wartość ułamkowa w polu → komunikat przy polu, bez operacji; PDF zaczyna
    się od `%PDF-`, tekst zawiera wartości; przypomnienia = `.oczekiwane.json` na dzień wzorcowy (zegar
    podstawiony); wyłączone `protokoly` → brak przycisków, plik bajt w bajt, dane wracają po włączeniu;
    ostrzeżenie RODO wymienia podpisującego; istniejące e2e list i planu budowy zielone bez zmian;
    klawiatura, role, cele ≥ 44 px; `index` +≤ 100 B.
- **E22-05 Wpisy dla kierownika budowy** (ADR-051 p. 9) — funkcja `wpisy-kierownika`; **nazwa w interfejsie
  bez „EDB”**, dopóki układ wpisów EDB nie jest potwierdzony źródłem [właściciel].
  - **E22-05a Zestawienie wpisów** (`kierownik-budowy`; zależy od: 04a) — `src/budowa/wpisyDziennika.ts`:
    `zestawienieWpisow(projekt, proces, listy | null, protokoly | null, { od?, do?, etapy? }) → WpisZestawienia[]`
    (wpisy notatnika, odbiory list ze statusem `done` i datą `on`, protokoły; kolejność: data, potem rodzaj,
    potem id — stabilna), `csvWpisow` (UTF-8 z BOM jak CSV kosztorysu), informacja o obowiązku dziennika
    z istniejących odwołań do `reguly/` (puste → plakietka „sprawdź u kierownika budowy, czy obowiązuje
    dziennik elektroniczny”). _Gotowe, gdy:_ wzorzec `protokoly-dom` + notatnik `budowa-dom-pietrowy` —
    zestawienie (pełne i z filtrem etapów/dat) = ręczny `wpisy-dom.oczekiwane.json`; CSV = `wpisy-dom.oczekiwane.csv`
    bajt w bajt; test właściwości: zestawienie posortowane, bez duplikatów, filtr ⊆ pełne; 2000 wpisów < 10 ms.
  - **E22-05b PDF wpisów** (`inzynier-widoku-2d`; zależy od: 05a, 04b) — `src/widok2d/wpisyPdf.ts`: tabela
    (data, etap, krok, rodzaj, treść, zdjęcia — liczba i id skrócone, kto), nagłówek z `info.name` i adresem
    tylko przy zgodzie z okna eksportu, stopka „Zestawienie pomocnicze — nie zastępuje dziennika budowy”,
    numeracja stron. _Gotowe, gdy:_ test jednostkowy na `wpisy-dom`: liczba stron i tekst każdego wpisu
    w PDF; wpis 2000 znaków dzielony między strony bez utraty tekstu (suma tekstu = wejście); polskie znaki;
    zastrzeżenie na każdej stronie.
- **E22-06 Energia: U przegród vs WT** (ADR-051 p. 10) — funkcja `energia` (domyślnie tylko Ekspert).
  - **E22-06a U na liczbach całkowitych** (`inzynier-geometrii`; zależy od: 00a) — `src/geometria/przenikanie.ts`
    (czysty, bez typów projektu): `oporWarstwy(gruboscMm, lambdaMW) → Ulamek`, `wspolczynnikU(warstwy, rs?)
→ { uMW: number, rDziesiecioTysiecznych: number } | null` (R = Σ d/λ + Rs w arytmetyce wymiernej `bigint`,
    jedno zaokrąglenie połówkowe w górę do 1 mW/(m²·K); brak `rs` → `null` dla U, sama suma R warstw),
    jednostki ADR-051 p. 10. _Gotowe, gdy:_ tablica przypadków policzona niezależnie (skrypt
    `przenikanie-licz.py` z `fractions.Fraction`, bez kodu aplikacji) — 30 przegród, w tym warstwa 1 mm, λ 1
    i 5000, 12 warstw; własności fast-check: dodanie warstwy nigdy nie zwiększa U, U > 0, wynik całkowity,
    kolejność warstw nie zmienia U; pokrycie 100 %.
  - **E22-06b Ocena U wg reguł** (`inzynier-regul`; zależy od: 06a, 02a) — jednostka progu `mW-m2K`
    w `src/reguly/schemat.ts` (całkowite 1…10 000), klucze `doUzupelnienia` w `reguly/WT-2024.json` dla
    wartości granicznych U wg rodzaju przegrody (bez wartości i cytatów — opis „załącznik do WT, tekst
    jednolity”), `src/reguly/energia.ts`: `ocenPrzegrody(projekt, zestawy) → WynikPrzegrody[]` (status
    `spelnia` / `nie-spelnia` / `brak-danych` — reguła pusta albo brak `rs`; podstawa: akt, paragraf,
    załącznik — jak `porownajZPlanem`). _Gotowe, gdy:_ testy schematu reguł (ułamek, 0, 10 001 odrzucone);
    na wzorcu `energia-dom` (dom z 5 przegrodami o fikcyjnych λ i `rs`) z regułami fikcyjnymi
    `energia-dom.reguly-fikcyjne.json` wyniki = ręczny `energia-dom.oczekiwane.json`; z zestawem
    produkcyjnym — wszystkie `brak-danych` z opisem „czeka na tekst jednolity”; zestaw WT-2024 przechodzi
    schemat, inne zestawy bez zmian; `straznik-przepisow` — brak wartości U z pamięci.
  - **E22-06c Panel „Energia”** (`inzynier-interfejsu`; zależy od: 06b, 04c) — leniwa sekcja w panelu
    „Zgodność”: przegrody domu (dodaj: ściana zewnętrzna, dach, podłoga na gruncie, strop pod nieogrzewanym,
    okno, drzwi), warstwy (nazwa, grubość w mm — pole z wyrażeniami ADR-050 p. 8, λ w W/(m·K) z trzema
    miejscami po przecinku zamieniana na mW/(m·K) całkowite, źródło — odnośnik do karty technicznej),
    `rs` „opory przejmowania z projektu” w m²·K/W, U w W/(m²·K) z dwoma miejscami, wynik vs WT albo „brak
    wartości granicznej — czeka na tekst przepisów”, plakietka „orientacyjnie — bez mostków i poprawek”.
    _Gotowe, gdy:_ e2e `energia.spec.ts` (desktop + telefon) na `energia-dom`: U każdej przegrody =
    `.oczekiwane.json`; dodanie warstwy = jedna operacja, „Cofnij” przywraca; λ `0,0315` → komunikat
    „najwyżej trzy miejsca po przecinku”, bez operacji; zestaw „Pełny” → sekcji brak, „Ekspert” → jest;
    plik bajt w bajt przy wyłączeniu; istniejące e2e panelu zgodności zielone bez zmian; klawiatura, role,
    cele ≥ 44 px; `index` +≤ 100 B.
  - **E22-06d Wartości graniczne U z tekstu jednolitego WT [właściciel]** (`inzynier-regul`, recenzja
    `straznik-przepisow`; zależy od: 06b i źródło tekstu jednolitego — odblokowanie `isap.sejm.gov.pl` /
    `api.sejm.gov.pl` albo PDF od właściciela) — wartości, cytaty i Dz.U. w kluczach z 06b. _Gotowe, gdy:_
    zestaw z `tekstyJednolite` i `stanPrawnyNa`; test cytatów; wyniki `energia-dom` z zestawem produkcyjnym
    w nowym `.oczekiwane.json` świadomie. Poza bramką.
- **E22-07 Wskaźniki kosztów** (ADR-051 p. 7) — funkcja `wskazniki`.
  - **E22-07a Format wskaźników i porównanie** (`kosztorysant`; zależy od: 00a) — `dane/ceny/stany-budowy.json`
    (stany `sso`, `ssz`, `deweloperski` → etapy procesu; `status: 'do-recenzji'`, opis „podział umowny, banki
    i wykonawcy mogą liczyć inaczej”), `dane/ceny/wskazniki.json` (`{ wersja, wskazniki: [] , doUzupelnienia }`
    — rekord: `{ id, stan, grNaM2: int ≥ 1, podstawa: 'uzytkowa' | 'zabudowy', region?, data, zrodlo: { opis,
url https, dostep } }`), `src/koszty/wskazniki.ts`: `kosztStanu(budzet, stany, stan)`,
    `porownajZeWskaznikiem(kosztGr, powierzchniaMm2, wskaznik) → { odchylenieBp, opis } | null` (brak
    wskaźnika, brak powierzchni podstawy albo wskaźnik starszy niż 24 miesiące → `null` z przyczyną).
    Powierzchnia podstawy z istniejących funkcji (`wskaznikiProjektu`, powierzchnie pomieszczeń) z plakietką
    „orientacyjnie”. _Gotowe, gdy:_ test danych (stany pokrywają rozłącznie etapy procesu; wskaźnik bez
    `zrodlo.url` https i daty odrzucony); na danych fikcyjnych `wskazniki-fikcyjne.json` i wzorcu
    `kosztorys-dom-pietrowy` porównanie = ręczny `wskazniki.oczekiwane.json`; z danymi produkcyjnymi
    (pusto) — `null` „brak wskaźnika ze źródłem”; tabela i CSV kosztorysu bez zmian.
  - **E22-07b Źródła wskaźników [właściciel]** (`kosztorysant`, źródła `redaktor-poradnikow`; zależy od: 07a
    i decyzja właściciela o źródle z licencją) — wpisy z URL, datą, regionem, podstawą. _Gotowe, gdy:_ test
    danych zielony; licencja źródła w dzienniku. Poza bramką.
- **E22-08 Postęp widoczny i raport** (ADR-051 p. 9) — funkcja `raport-postepu`.
  - **E22-08a Model 3D wg list** (`kierownik-budowy`; zależy od: 05a) — `src/budowa/model3dWCzasie.ts`
    += tryb `'wg-list'`: krok modelu jest „zbudowany”, gdy krok planu jest `done` **albo** wszystkie
    obowiązujące punkty list z tym `krok` są zrobione (bez nowego mapowania — punkt → krok z danych list,
    krok → część z `model-3d.json`); działa **także bez planu budowy**; `galeriaEtapu(projekt, widokList,
etapId) → { przed: Zdjecie[], po: Zdjecie[] }` (przed = `coveredPhotos` i zdjęcia wpisów `acceptance`,
    po = `photos` punktów i wpisów; po dacie). _Gotowe, gdy:_ na `listy-dom-pietrowy` bez `construction` widok
    `wg-list` = ręczny `model-wg-list.oczekiwane.json` (części, kondygnacje); tryby `plan`/`faktyczny` na wzorcach
    E16 bez zmian; test właściwości: odhaczenie punktu nigdy nie odbiera części; galeria — kolejność i podział
    = oczekiwane.
  - **E22-08b Scena „na dziś wg list”** (`inzynier-3d`; zależy od: 08a; w kolejności po 09b — oba z e2e) — trzeci przycisk trybu suwaka
    budowy „Wg list” (dostępny bez planu budowy przy `checks`), scena z widoku `wg-list`. _Gotowe, gdy:_ e2e
    `budowa-3d.spec.ts` rozszerzone (desktop + telefon): na `listy-dom-pietrowy` liczba siatek części
    (`__scena`) = oczekiwane; odhaczenie punktu kroku muru piętra (przez operację z testu) dokłada kondygnację;
    istniejące e2e suwaka i sceny zielone bez zmian; łańcuch wydajności w progach.
  - **E22-08c Raport postępu PDF** (`inzynier-widoku-2d`; zależy od: 08a, 05b, 03a) —
    `src/widok2d/raportPostepuPdf.ts`: strona tytułowa (`info.name`, data, postęp całości), postęp etapów
    (paski), zdjęcia „przed/po” wybranych etapów (miniatury przekazane jako bajty przez wywołującego,
    ≤ 24, zmniejszone), wydatki vs plan wg etapów (z `budzet`), transze i braki (z `finanse.ts`, gdy są),
    zastrzeżenie „raport informacyjny — nie jest protokołem odbioru ani dokumentem dla banku”; wersje „dla
    rodziny” (bez kwot) i „dla banku” (z kwotami). _Gotowe, gdy:_ test jednostkowy na `finanse-dom`: tekst
    zawiera postęp z `.listy`/`finanse` oczekiwanych, wersja „dla rodziny” nie zawiera „zł”; 24 zdjęcia — PDF
    < 3 MB; polskie znaki; zastrzeżenie.
  - **E22-08d Galeria i raport w interfejsie** (`inzynier-interfejsu`; zależy od: 08b, 08c, 09b) — na osi
    czasu etapu „Zdjęcia przed / po” (galeria z `galeriaEtapu`, zastępnik „zdjęcie na innym urządzeniu”),
    „Raport postępu” w oknie „Eksport” (wersja, etapy, liczba zdjęć) z „Pobierz” i „Udostępnij” (ADR-048,
    ostrzeżenie o danych osobowych i finansowych). _Gotowe, gdy:_ e2e `raport-postepu.spec.ts` (desktop +
    telefon): galeria etapu pokazuje oczekiwaną liczbę miniatur w kolejności; pobrany PDF zaczyna się od
    `%PDF-`, wersja „dla rodziny” bez kwot (tekst z PDF); „Udostępnij” tylko przy share (podstawka);
    zestaw „Prosty” → raport dostępny, finanse w raporcie tylko przy `finanse-budowy`; `index` +≤ 100 B.
- **E22-09 Eksport DXF i okno „Eksport”** (ADR-051 p. 13) — funkcja `eksport-cad`.
  - **E22-09a Generator DXF** (`inzynier-widoku-2d`; zależy od: 00a) — `src/widok2d/dxf.ts` (leniwy, czysty):
    `zbudujDxf(projekt, { kondygnacje?, warstwy?: WarstwaDxf[] }) → Uint8Array` — DXF R12 (AC1009) ASCII,
    `$DWGCODEPAGE ANSI_1250`, współrzędne całkowite mm z projektu (oś Y odwrócona tak, by rzut nie był
    lustrzany — jedna funkcja `doDxf(punkt)`), `LINE`/`POLYLINE`/`ARC`/`TEXT`, warstwy `DZIALKA`,
    `BUDYNKI`, `SCIANY_K<n>`, `OTWORY_K<n>`, `WYMIARY`, `OPISY`, `MEBLE_K<n>` (n = numer kondygnacji od 0,
    nie id), tekst w CP1250 (znaki spoza CP1250 → `?`), opis „Jednostki: mm” w `OPISY`; `nazwaPlikuDxf`.
    _Gotowe, gdy:_ test jednostkowy: własny parser DXF (w teście) czyta plik wzorców `dom-pietrowy-pokoje-schody`,
    `dzialka-L-dom-i-garaz`, `ogrodzenie-z-brama-i-furtka` — współrzędne = współrzędne z projektu (lista
    punktów w `dxf.oczekiwane.json` z niezależnego skryptu), każda warstwa niepusta tam, gdzie są obiekty,
    `ąćęłńóśźż` po dekodowaniu CP1250 = wejście; plik kończy się `0\nEOF`; brak liczb ułamkowych we współrzędnych;
    1000 obiektów < 100 ms; **[właściciel 🟡]** otwarcie 3 plików w 2 darmowych przeglądarkach DXF (zrzuty
    w dzienniku) — poza bramką.
  - **E22-09b Okno „Eksport”** (`inzynier-interfejsu`; zależy od: 09a, 05b, 06c) — jedno leniwe okno
    „Eksport” z przycisku w nagłówku (zastępuje rozproszone wejścia; dotychczasowe przyciski PDF/glTF/
    „Zapisz plik” zostają jako skróty, żeby istniejące e2e się nie zmieniły): PDF rzutu, DXF (kondygnacje,
    warstwy), glTF (dziś w „Zdjęcie”), plik projektu, wpisy dla kierownika budowy (PDF/CSV, zakres dat),
    z ostrzeżeniami RODO jak dotąd. _Gotowe, gdy:_ e2e `okno-eksportu.spec.ts` (desktop + telefon): każdy
    format pobiera plik z oczekiwaną nazwą i nagłówkiem (`%PDF-`, `  0\nSECTION`, glTF JSON/GLB, `{"schemaVersion":19`);
    DXF pobrany = `zbudujDxf` dla tego projektu (bajt w bajt); wyłączone `eksport-cad` → brak DXF, reszta
    jest; wyłączone `wpisy-kierownika` → brak wpisów; Esc zamyka, fokus wraca; **istniejące e2e eksportu
    (PDF, glTF, plik, kosztorys, listy) zielone bez zmian**; axe bez `serious/critical`; `index` +≤ 100 B.
- **E22-10 Rysunek dla profesjonalisty** (ADR-051 p. 14) — funkcja `rysunek-pro`.
  - **E22-10a Wymiary wewnętrzne, kreskowanie, legenda, warstwy rzutu** (`inzynier-widoku-2d`; zależy od: 09a)
    — `src/widok2d/lancuchWymiarow.ts` += łańcuchy wewnętrzne pomieszczeń (wzdłuż ścian, od lica do lica
    ściany działowej, otwory w łańcuchu), `src/widok2d/warstwyRzutu.ts` (`WarstwaRzutu = 'meble' |
'wymiary' | 'wymiary-wewnetrzne' | 'siatka' | 'strefy' | 'podklad' | 'opisy'`, odczyt/zapis
    `planer-dzialki:warstwy-rzutu` — preferencja urządzenia), kreskowanie ścian nośnych i działowych (wzór
    wg rodzaju, nie materiału z pamięci) z legendą w PDF i warstwą w DXF; wybór warstw przekazywany do PDF
    rzutu i DXF. _Gotowe, gdy:_ test jednostkowy łańcuchów wewnętrznych na `pomieszczenia-L-z-korytarzem`,
    `pomieszczenia-prostokat-3-pokoje`, `dom-pietrowy-pokoje-schody` = ręczne `.wymiary-wewnetrzne.oczekiwane.json`
    (suma odcinków łańcucha = wymiar wewnętrzny pomieszczenia, w mm całkowitych); PDF rzutu bez wybranych
    warstw = dotychczasowy (zrzut/tekst bez zmian — e2e `eksport-pdf` zielone bez zmian); rzut z domyślnymi
    warstwami wygląda jak dziś (zrzuty `rzut` bez zmian); e2e `rzut-warstwy.spec.ts` (desktop): ukrycie
    warstwy „meble” usuwa ich elementy z SVG; pokrycie `src/widok2d/**` w progach.
  - **E22-10b Warstwy rzutu w interfejsie** (`inzynier-interfejsu`; zależy od: 10a, 09b) — przycisk
    „Warstwy” przy rzucie (lista przełączników, `role="switch"`), wybór warstw w oknie „Eksport” dla PDF
    i DXF, przy wyłączonym `rysunek-pro` — rzut jak dziś (wszystkie dotychczasowe warstwy, bez wymiarów
    wewnętrznych). _Gotowe, gdy:_ e2e (desktop + telefon): ukrycie mebli → przeładowanie → dalej ukryte,
    projekt bez zmian (plik bajt w bajt, historia bez wpisów); PDF z wymiarami wewnętrznymi zawiera
    wymiar pomieszczenia z oczekiwanego; na telefonie przy 360 px bez poziomego przewijania; `mobilne-uklad`
    zielony; `index` +≤ 100 B.
- **E22-11 Warianty projektu** (ADR-051 p. 5) — funkcja `warianty`.
  - **E22-11a Magazyn wariantów** (`inzynier-geometrii`; zależy od: 00a) — `src/zapis/warianty.ts`:
    `zapiszWariant(projekt, { name 1…80, note ≤ 500 }) → Wynik<IdWariantu>` (projekt **bez historii** —
    `bezHistorii`, klucz `wariant:<id>` + `warianty:indeks` w tej samej bazie IndexedDB co migawki, jedna
    transakcja, ≤ 10 — jedenasty odrzucony z komunikatem, bez cichego usuwania), `listaWariantow()`,
    `wczytajWariant(id)` (migracja przy odczycie jak plik), `usunWariant(id)`, `zmienOpisWariantu`. _Gotowe,
    gdy:_ testy na `fake-indexeddb`: zapis/odczyt `toEqual` (bez historii), limit 10/11, przerwana transakcja
    nie zostawia indeksu bez wariantu, wariant v18 (wstawiony ręcznie) migruje przy odczycie; „Usuń wszystkie
    dane” obejmuje warianty (test zgodności listy kluczy/baz); migawki bez zmian.
  - **E22-11b Warianty w interfejsie i porównanie** (`inzynier-interfejsu`; zależy od: 11a, 03a, 08d) —
    sekcja „Warianty” w karcie „Projekt”: „Zapisz jako wariant” (nazwa, notatka rewizji), lista, „Pobierz jako
    plik”, „Przywróć” (migawka `przed-przywroceniem-wariantu`, potem podmiana projektu — ADR-050 p. 4),
    „Porównaj z bieżącym” — leniwy `src/app/porownanieWariantow.ts` (czysty: wskaźniki z `wskaznikiProjektu`,
    powierzchnie pomieszczeń, liczba kondygnacji, koszt planowany z kosztorysu przy włączonym `kosztorys`;
    różnice ze znakiem U+2212). _Gotowe, gdy:_ test jednostkowy `porownanieWariantow` na parze
    `dom-pietrowy-pokoje-schody` / `dom-3-kondygnacje` = ręczny `porownanie-wariantow.oczekiwane.json`;
    e2e `warianty.spec.ts` (desktop + telefon): zapis → zmiana projektu → porównanie pokazuje oczekiwane
    różnice → „Przywróć” → projekt `toEqual` wariant (bez historii), migawka w Historii wersji, przywrócenie
    migawki wraca do stanu sprzed; 11. wariant → komunikat; wyłączone `warianty` → brak sekcji, warianty
    zostają w przeglądarce; `index` +≤ 100 B.
- **E22-12 Powierzchnie wg PN-ISO 9836 [właściciel — decyzja]** (`inzynier-regul`, `inzynier-geometrii`;
  zależy od: decyzja właściciela o tekście normy) — bez tekstu normy zadanie **nie rusza** (dzisiejsza
  plakietka „orientacyjnie”); po decyzji `architekt` rozpisuje je osobno (progi wysokości jako dane ze
  źródłem: norma, punkt, wydanie). Poza bramką.
- **E22-13 Test akceptacyjny etapu** (`tester`; zależy od: wszystkie powyżej poza [właściciel]) — wzorzec
  `profesjonalista-dom` (`listy-dom-pietrowy` + schemat 19: 4 transze z dowodami, kredyt, 6 zmian, 3 przerwy
  z karty i rezerwa, 6 protokołów, 3 `repeat`, 2 `period`, 5 przegród z `rs`) z ręcznym `.oczekiwane.json`
  z niezależnego skryptu (harmonogram z przerwami na danych fikcyjnych, HRF, braki, rata, wpływ zmian,
  przypomnienia, U, widok `wg-list`). _Gotowe (etap), gdy:_ e2e desktop + telefon: bez preferencji aplikacja
  jak przed etapem (zestaw „Pełny” z nowymi funkcjami poza „Energia” — istniejące e2e zielone) → „Ekspert” →
  przerwa z karty przesuwa krok → transza z propozycji, faktura jako dowód, braki maleją → zmiana przyjęta →
  protokół próby z PDF → przypomnienie okresowe → przegroda z U → DXF i wpisy z okna „Eksport” → warstwy
  rzutu → raport postępu „dla banku” → wariant zapisany, porównany, przywrócony → „Prosty” (nowe funkcje
  znikają poza raportem, „Zapisz plik” bajt w bajt) → zapis/odczyt pliku schematu 19 → cofnij → offline po
  instalacji SW (nowe dane w precache); wyniki = oczekiwane; **pełne istniejące e2e zielone bez zmian testów
  (poza świadomymi zmianami w dzienniku)**; JS startowy ≤ 487 088 B i przyrost etapu ≤ 4 000 B, pomiar sieci
  ≤ 487 000 B; pełne `weryfikuj` + `e2e` zielone przy spokojnej maszynie; recenzja etapu na Opus (`recenzent`:
  wyłączenie nie zmienia projektu, odwołania bez kaskady pokazane uczciwie, RODO `signedBy`/finanse/warianty,
  arytmetyka całkowita; `straznik-przepisow`: brak wartości U, okresów, przerw i wymaganych wyników prób
  z pamięci; `projektant-ux`: zestaw „Prosty” nie pokazuje nowych funkcji poza raportem, okno „Eksport”
  zrozumiałe). **Pozycje 🟡 dla właściciela** (nie blokują wpisu bramki): E22-01b, E22-06d, E22-07b, E22-12;
  DXF w 2 przeglądarkach; recenzja protokołów i przerw przez osobę z uprawnieniami (do tego czasu „wersja robocza”).
- **E22-14 Poprawki po recenzji etapu** (prowadzący; zależy od: recenzje E22-13) — ustalenia w rozłącznych
  katalogach (jak E21-08: litery a…e per wykonawca, lista w dzienniku). _Gotowe, gdy:_ każde ustalenie
  blokujące i ważne zamknięte albo opisane w dzienniku z powodem; test na każdą poprawkę; budżet startu
  ≤ +300 B łącznie; potem E22-13 od nowa.

Ryzyka etapu: budżet startu (schemat 19 to jedyny planowany przyrost — w etapie 21 schemat i operacje
kosztowały 2 751 B zamiast 1 350 B, stąd przydział 2 800 B i zakaz `*Flaga.ts` w leniwych modułach); większość
wartości merytorycznych zablokowana źródłami — funkcje startują puste (uczciwy pusty stan, zadania
[właściciel] poza bramką), ryzyko „funkcja bez treści” akceptowane; przerwy zmieniają daty wzorców E16/E17
dopiero z wartościami (E22-01b — świadoma zmiana oczekiwanych); wynik próby wpisany przez użytkownika może
być błędny (aplikacja nie ocenia — zastrzeżenie w PDF); odwołania dowodów bez kaskady pokazują „usunięty”
zamiast znikać (świadomie — dowód do banku nie może zniknąć po cichu); dane finansowe i podpisujący
w pliku (RODO — ostrzeżenie przy udostępnieniu); rozmiar pliku (limity ADR-051 p. 2 — przy wszystkich
maksimach +≤ 1,5 MB); warianty tylko na tym urządzeniu (do etapu 10 — „Pobierz jako plik”); DXF —
zgodność z programami CAD (R12 + CP1250, 🟡 sprawdzenie w 2 przeglądarkach); oś Y DXF (test współrzędnych);
dziewięć zadań `src/app` po kolei — najdłuższa ścieżka etapu; zestaw „Pełny” z nowymi funkcjami nie może
zmienić istniejących e2e (nowe wejścia tylko w nowych zakładkach i sekcjach); pole `okres?` w punktach list
zmienia format danych list (wersja minor, migawka id bez zmian). **Decyzje właściciela** (rekomendacje jako
decyzje tymczasowe w ADR-051): start planu przed wpisem bramki 21 (rekomendacja: plan teraz, realizacja po
wpisie); źródło tekstów jednolitych (odblokować `isap.sejm.gov.pl`/`api.sejm.gov.pl` — jedno odblokowanie
daje WT, KC i PB); karty techniczne dla przerw (domeny producentów i `itb.pl` dla WebFetch albo pliki —
rekomendacja: domeny); źródło wskaźników zł/m² z licencją (rekomendacja: odłożyć, mechanizm pusty); PN-ISO
9836 (rekomendacja: nie kupować teraz, E22-12 poza etapem); warianty w przeglądarce + plik, nie w pliku
projektu (rekomendacja: tak); zestaw „Pełny” z nowymi funkcjami poza „Energia” (rekomendacja: tak);
DXF R12 w CP1250 (rekomendacja: tak); nazwa „Wpisy dla kierownika budowy” zamiast „EDB” (rekomendacja: tak).

## Etap 23 — Dopracowanie i pierwsze wrażenie (agenci: `inzynier-interfejsu`, `inzynier-geometrii`, `projektant-ux`, `inzynier-widoku-2d`, `inzynier-3d`, `inzynier-serwera`, `inzynier-regul`, `inzynier-wnetrz`, `kosztorysant`, `tester`, `architekt`; konfiguracja wdrożenia i budowania — prowadzący)

Cel właściciela (2026-11-18): „sprawdź jeszcze raz wszystko i zobacz, co możemy dodać, by dojść do
perfekcji — dla nowicjusza i dla profesjonalisty”. Zakres: dwa przeglądy z 2026-11-18 — jakość
(odporność, bezpieczeństwo, dostępność, testy, dokumentacja, RODO) i UX (nowicjusz i profesjonalista,
zrzuty na komputerze, telefonie i tablecie). Oba „TOP 15” połączone bez dubli z etapami 21 i 22.

**Numer 23, ale wykonywany przed etapem 21** (ADR-050 p. 1): bramka etapu 20 spełniona; zadania są
krótkie, prawie bez zależności zewnętrznych i poprawiają to, co użytkownik widzi pierwsze. E23-00
odzyskuje budżet startu — **zastępuje E21-00** i daje etapowi 21 zapas ≥ 3 000 B. Etap 21 rusza po
wpisie bramki 23. Etap **bez zmiany schematu pliku** (pole „Projekt” z nazwą i inwestorem trafia do
schematu 18 w E21-02a — jedno podbicie, ADR-050 p. 9).

Decyzje: **ADR-050** — kolejność 23 → 21 i rozdział odzyskanego budżetu startu (tabela niżej);
`zod/mini` w kawałku startowym przy niezmienionych komunikatach; czyszczenie historii zmian jako
**podmiana projektu po migawce, nie operacja** (jak „Otwórz plik” i „Przywróć wersję”); migawki
w IndexedDB pod osobnymi kluczami z indeksem, stary klucz tylko do odczytu; `storage.persist()` po
pierwszej zmianie użytkownika; granica błędu aplikacji z kopią projektu; nagłówki bezpieczeństwa
z jednego źródła z hashami skryptów wbudowanych; mapy źródeł ukryte; „Usuń wszystkie dane z tej
przeglądarki”; wyrażenia w polach liczbowych liczone na liczbach całkowitych (ADR-001); odmiana
liczebników regułą bez `Intl`.

**Budżet JS startowego (ADR-050 p. 2).** Przed etapem: 487 075 B przy limicie 487 088 B. E23-00
schodzi do **≤ 477 088 B** (`B0` — wartość w dzienniku). Zadania dotykające startu mają limity
przyrostu względem `B0`: 01a ≤ 1 500 B, 01b ≤ 800 B, 02b ≤ 300 B, 03a ≤ 400 B, 03b ≤ 300 B,
04a ≤ 300 B, 05 ≤ 800 B, 06b ≤ 300 B, 09b ≤ 900 B — razem ≤ 5 600 B; pozostałe zadania **zero netto**
(leniwe kawałki). **Bramka 23: `dist/index.html` ≤ 484 088 B** (zapas ≥ 3 000 B dla etapu 21)
i pomiar sieci `start-2d` ≤ 487 000 B; próg testu 520 kB i 490 000 B bez zmian. Każdy wykonawca
wpisuje w dzienniku wartość przed i po.

**Co gdzie (bez dubli):** karta „Co dalej” na pierwszym ekranie — **przesunięta z E21-05d do
E23-01a** (E21-05d dokłada nad nią kartę „Co teraz” z list); zestawy Prosty/Ekspert chowające sekcje
eksperckie — E21-01; nazwa projektu, inwestor, adres, autor, rewizja — schemat 18 (E21-02a/02b),
karta „Projekt” i wypełnienie tabliczki — **nowe E21-06c**; DXF, wymiarowanie wewnętrzne, warstwy,
warianty, PN-ISO 9836 — **etap 22 (E22-09…E22-12)**; teksty prawne (WT, PB art. 29, VAT), cennik
bazowy i plan ogólny gminy w poradnikach — po decyzjach właściciela (tabela „Decyzje właściciela”),
zadania dopisze `architekt` po otrzymaniu źródła. Poza etapem (kandydaci po bramce 22): osobny kawałek
efektów TSL dla słabszych urządzeń, podzbiór fontu PDF, strony docelowe SEO z poradników (po recenzji
poradników), `file_handlers`/`share_target` w manifeście, progi pokrycia per plik dla `src/app/*.ts`,
animacje przejść, łagodniejsze wypełnienia ciemnego motywu, miniatury 3D gotowych układów, globalny
licznik zgłoszeń w Upstash.

Kolejność (szybkie zwycięstwa najpierw, najwyżej jedno zadanie z e2e w parze): **E23-00 ‖ E23-08 →
E23-07 ‖ E23-06b → E23-02a → E23-03a → E23-03b ‖ E23-09a → E23-01a → E23-01b → E23-04b → E23-02b →
E23-04a → E23-05 → E23-06a → E23-09b → E23-10a ‖ E23-10b → E23-11.** Równolegle tylko rozłączne
katalogi: 00 (`src/projekt`, `src/reguly`, `src/zapis` — schematy w starcie) ‖ 08 (`.github/workflows`,
`playwright.config.ts` — bez e2e, sprawdzenie `--list`); 07 (konfiguracja, `api/`, spec CSP) ‖ 06b
(`src/zapis/autozapis.ts` — tylko jednostkowe); 03b (`src/app`) ‖ 09a (`src/widok2d` — jednostkowe
PDF); 10a (`src/app`) ‖ 10b (`README.md`, `docs/`). Zadania `src/app` (03a, 03b, 01a, 01b, 02b, 04a,
05, 06a, 09b, 10a) idą po kolei. Pełne `weryfikuj` + `e2e` po 01b (zmiana panelu i nagłówka), po 05
(start i `main.tsx`) i w E23-11 — przy spokojnej maszynie.

Warunki wstępne (prowadzący, przed E23-00): wpis w dzienniku o rozpoczęciu etapu 23 i zmianie
kolejności; `PowodMigawki` += `'przed-wyczyszczeniem-historii'` z etykietą „Przed wyczyszczeniem historii
zmian” (jak `przed-importem-cen`); `@axe-core/playwright` w `devDependencies` (`package.json`,
prowadzący); test budżetu (`start.test.ts`) — zakaz statycznego importu z `index`:
`src/app/GranicaBledu*.tsx` poza minimalnym ekranem, `src/app/UsunDane*.tsx`,
`src/app/Przypomnienie*.tsx`, `src/app/trwalosc.ts`, `src/zapis/bezHistorii.ts`.

Rozbicie po recenzjach E22-13 (dziennik): **14a** `src/budowa`, `dane/budowa`, `tests/wzorcowe/przerwy-*` —
okres cykliczny vs koniec (`okres.typ`), okres z reguł na dzień `from`, „okres minął” z horyzontem, rozdzielenie
punktu gaz/elektryka, kalendarz rękojmi (roboty budowlane), `protokoly.json` (osoba uprawniona, `szt`), wzorzec
`przerwy-plan` + skrypt + `przerwy-fikcyjne.json`; **14b** `src/projekt` — `wykonajSchemat19` po nazwach pól;
**14c** `src/widok2d` — transliteracja nazw plików, kopia `procentPostepu`, zastrzeżenie raportu „nie zastępuje
dokumentów wymaganych przez bank”, szybszy `zbudujDxf`; **14d** `src/reguly`, `reguly`, `tests/wzorcowe/energia-*` —
fikcyjne progi wyraźnie nierealne, opis rozbieżności stropów (rozdział rodzaju → E22-06d); **14e**
`dane/scenariusze`, `dane/poradniki` — pomoc nowych paneli, hasła słownika; **14f1** `src/app` (funkcje) —
„Eksport” na tablecie, zależności funkcji przy starej preferencji, przerwa z karty po zaplanowaniu, lista dowodów

> 100, nazwa wariantu w pliku, axe nowych paneli, sekcja glTF w „Eksport”, podpowiedź `doUzupelnienia` w przerwach,
> zakazy startu dla nowych plików; **14f2** `src/app` (teksty i układ) — ustalenia `projektant-ux`. Potem E22-13 od nowa.

- **E23-00 Odzyskanie budżetu startu: `zod/mini`** (`inzynier-geometrii` — `src/projekt`, `src/zapis`;
  `inzynier-regul` — `src/reguly`, gdy pomiar pokaże je w starcie; zależy od: —; **zastępuje E21-00**) —
  najpierw pomiar: które moduły ze schematami Zod są w kawałku startowym (`npm run build`, mapa kawałków);
  te i tylko te przechodzą na `zod/mini` (API funkcyjne: `z.optional(...)`, `.check(...)`), z polskimi
  komunikatami (`z.config` z lokalizacją `pl`) i tymi samymi tekstami własnych błędów; moduły leniwe
  zostają przy `zod` (nie mogą wciągnąć klasycznej warstwy do startu — test budżetu: z `index` nie ma
  statycznego importu `'zod'`, tylko `'zod/mini'`). Jeśli `zod/mini` da < 10 000 B — dalsze przeniesienia
  rzadkich sekcji do leniwych kawałków jak w E21-00 (kandydaci z pomiaru, np. `ZnajdzDzialke`,
  `PrzyciskPomocy`). _Gotowe, gdy:_ `dist/index.html` ≤ 477 088 B i pomiar sieci `start-2d` niższy
  o ≥ 10 000 B niż przed zadaniem (obie wartości w dzienniku); **wszystkie testy jednostkowe schematu,
  migracji, operacji i wzorców zielone bez zmian testów**; test porównawczy: dla każdego pliku
  `tests/wzorcowe/` i 200 losowych mutacji (fast-check: usunięte pole, ułamek, zły typ, `__proto__`)
  wynik walidacji (sukces/porażka i lista komunikatów) identyczny jak przed zmianą (migawka komunikatów
  zapisana przed zadaniem); czas walidacji wzorca `budowa-dom-pietrowy` nie gorszy niż +10 %; `start-2d`
  (mediana) nie gorszy; `mobilne-wydajnosc` w progach.

- **E23-01 Pierwszy ekran i nawigacja** (UX p. 4, 5, 13, 14, 17, 24, 25)
  - **E23-01a Karta „Zacznij tutaj”, „Co dalej” i porządek panelu** (`inzynier-interfejsu`; zależy od:
    00, 03b) — karta „Zacznij tutaj” na samej górze panelu, dopóki projekt jest przykładowy (bez zmian
    użytkownika): jedno zdanie „To przykład — możesz go obejrzeć w 3D” i trzy duże przyciski
    „Poprowadź mnie (10 pytań)” (asystent), „Mam numer działki” (wyszukiwanie ULDK), „Otwórz plik
    projektu”; stała, zwijana karta **„Co dalej”** (≤ 3 wskazówki z `co-dalej.json` przez istniejący
    `CoDalej`, doczytanie przez `zaplanuj` — przeniesione z E21-05d) pod kartą startu, chowana przez
    `pomocWlaczona()`; sekcja „Schowek” (zaznacz wiele, kopiuj, wklej) przeniesiona niżej (pod obiekty);
    przycisk „?” w linii nagłówka sekcji, wyrównany do prawej; **spis sekcji** na górze panelu
    (kotwice „Działka · Dom · Przepisy · Budowa i koszty”, `nav` z `aria-label`, przewinięcie z
    fokusem do nagłówka sekcji); w trybie 3D panel otwiera się na sekcji widoku, nie na wierzchołkach
    działki. _Gotowe, gdy:_ e2e (desktop + telefon): pierwszy start → karta „Zacznij tutaj” w pierwszym
    ekranie panelu bez przewijania, każdy z 3 przycisków otwiera właściwe okno/sekcję; po pierwszej
    zmianie projektu karta znika, po „Cofnij” do stanu przykładu nie wraca (projekt już zmieniony
    w tej sesji — reguła w ADR-050 p. 3); karta „Co dalej” pokazuje wskazówki wzorca E12 równe
    oczekiwanym z `co-dalej` (te same co w pomocy); spis: kliknięcie „Przepisy” przewija do sekcji
    i przenosi fokus; „?” w tym samym wierszu co nagłówek (pozycja `y` przycisku = nagłówka ± 4 px);
    istniejące e2e paneli zielone (zmiany lokatorów tylko świadome, opisane w dzienniku); cele ≥ 44 px,
    `mobilne-uklad` zielony; JS startowy +≤ 1 500 B.
  - **E23-01b Nagłówek na telefonie i okna** (`inzynier-interfejsu`; zależy od: 01a) — telefon pionowo:
    w pasku tylko 2D/3D, Cofnij i „Menu”; reszta (plik, PDF, historia, motyw, zdjęcie, pomoc) w arkuszu
    „Menu” **z podpisami**; bez ikony skrótów klawiszowych na urządzeniach dotykowych bez klawiatury;
    tablet: motyw jednym przyciskiem (cykl jasny/ciemny/systemowy z podpisem stanu), pasek w jednym
    rzędzie przy 810 px; okna „Skróty”, „Eksport PDF”, „Historia wersji” jako jedno okno naraz —
    otwarcie kolejnego zamyka poprzednie, **Esc zamyka**, fokus wraca do przycisku, który je otworzył
    (`useOknoModalne`). _Gotowe, gdy:_ e2e: telefon 360 i 412 px — pasek w jednym rzędzie, bez poziomego
    przewijania, każda pozycja „Menu” ma widoczny podpis i działa (lista lokatorów w spec); tablet 810 px
    — pasek w jednym rzędzie; desktop: otwarcie Skrótów, PDF, Historii po kolei → widoczne tylko
    ostatnie; Esc zamyka i fokus wraca; dotychczasowe e2e przycisków nagłówka zielone (lokatory po roli
    i nazwie bez zmian); `mobilne-uklad` zielony; JS startowy +≤ 800 B.

- **E23-02 Koniec asystenta i język scenariuszy** (UX p. 6–12, 22)
  - **E23-02a Treść scenariuszy i układów** (`projektant-ux` — `dane/scenariusze`, `src/asystent`;
    `inzynier-wnetrz` — opisy w `dane/gotowce`; zależy od: —) — bez powtórzonego zdania w pytaniu 1;
    „Ostatnie pytanie” zamiast „zostało najwyżej 0”; jeden tekst zakończenia (bez podwójnego
    „Gotowe.”); numer działki: „Numer działki z wypisu, np. 146501_8.0101.12 (gmina, obręb, numer)”
    i domyślna zakładka „Obręb i numer”; opisy układów bez „na siatce 100 mm” w tekście dla laika
    (zostaje w szczegółach), kryteria z odmianą („2 sypialnie”, „5 sypialni”); w pomocy pytania
    o budżet — skąd wziąć koszt 1 m² (oferta wykonawcy, kosztorys; bez liczb). _Gotowe, gdy:_ testy
    danych scenariusza i gotowców zielone; test językowy danych (lista wzorców: „najwyżej 0”,
    „\d+ sypialni” przy 2–4, „siatce 100 mm” w opisie dla laika, powtórzone zdania w opisie i ramce
    kroku); e2e asystenta zielone (zmiany tekstów w spec — świadome, w dzienniku); wskazówki „co dalej”
    na wzorcach E12 bez zmian.
  - **E23-02b Koniec asystenta: „wow”** (`inzynier-interfejsu`, `inzynier-widoku-2d` — rzut; zależy od:
    02a, 04b) — po „Wstaw” dopasowanie widoku 2D do domu (kamera rzutu), główny przycisk „Obejrzyj
    w 3D” jako pierwsza wskazówka (kadr z poziomu oczu od strony drogi — `ustawKadrOdDrogi` z E23-04b,
    przelot dookoła przy jakości ≥ średniej i bez `prefers-reduced-motion`); komunikat „Wstawiono
    układ…” z „Cofnij”, znikający po 8 s (bez „OK”, `role="status"`); jedna kolejność przycisków we
    wszystkich krokach („Wstecz” po lewej, główny po prawej; na telefonie przypięte na dole); karty
    układów w panelu < 600 px — jedna w wierszu (miniatura z lewej); uwagi informacyjne w stylu
    neutralnym (pomarańcz tylko dla ostrzeżeń); w kroku boku drogi — najechanie/wybór opcji podświetla
    bok na rzucie, numery wierzchołków widoczne w tym kroku i w panelu działki (nie na stałe — zrzuty
    wzorcowe 2D bez zmian). _Gotowe, gdy:_ e2e (desktop + telefon): asystent od zera → po „Wstaw” dom
    zajmuje ≥ 40 % szerokości lub wysokości widoku rzutu (hak kamery); „Obejrzyj w 3D” otwiera 3D
    z kamerą na wysokości 1 600 mm ± 200 mm od strony boku drogi (hak `__scena`); komunikat znika
    sam, „Cofnij” w nim cofa wstawienie jedną operacją; kolejność przycisków w każdym kroku taka sama
    (test po rolach); wybór boku podświetla bok (atrybut na elemencie boku); zrzuty wzorcowe 2D i 3D
    bez zmian; JS startowy +≤ 300 B.

- **E23-03 Liczby po polsku i puste stany** (jakość 8.1–8.4, 1.4; UX p. 2b, 15, 16)
  - **E23-03a Odmiana liczebników i separatory** (`inzynier-geometrii` — `src/wspolne`; zastosowanie:
    `inzynier-interfejsu` — `src/app`, `inzynier-widoku-2d` — PDF, `kosztorysant` — `src/koszty`;
    zależy od: 00) — `src/wspolne/liczebniki.ts`: `odmien(n: number, formy: readonly [jeden: string,
kilka: string, wiele: string]): string` (reguła: 1 → jeden; 2–4 poza 12–14 → kilka; reszta, 0
    i ułamki → wiele; bez `Intl`) i `zLiczba(n, formy)` („3 zdjęcia”); wszystkie miejsca z przeglądu
    („1 dni”, „1 zdjęć”, „3 pozycji ma cenę”, „43 pozycji bez ceny”) i wyszukane wzorcem
    `\d+ (dni|zdjęć|pozycji|punktów|wydatków|obiektów)`; grupowanie tysięcy spacją nierozdzielającą
    w `formatujPole` i wyświetlanym `formatujM` od 10 000 (pola edycji przez `formatujMDokladnie` bez
    grupowania — parser bez zmian); kwoty bez zmian; minus U+2212 tylko w tekstach interfejsu (CSV
    i PDF kosztorysu bez zmian); drugi `theme-color` dla ciemnego motywu (`index.html`, prowadzący).
    _Gotowe, gdy:_ `liczebniki.ts` pokrycie 100 %, test tablicowy 0–30, 100–130, 1 000 001, 12–14,
    22–24, 112, ułamek; test źródeł: brak wzorca „\d+ ”/„{n} ” przed formą „dni|zdjęć|pozycji” bez
    `odmien` (lista plików w teście); `formatujPole(12 500 000 000)` → „12 500,00 m²”, 9 999,99 bez
    grupowania; CSV i PDF kosztorysu wzorców bajt w bajt bez zmian (PDF raportu działki — świadoma
    zmiana tekstu, w dzienniku); JS startowy +≤ 400 B.
  - **E23-03b Puste stany i drobne usterki** (`inzynier-interfejsu`; zależy od: 03a) — kosztorys bez
    żadnej ceny: zamiast „Razem brutto 0,00 zł” pusty stan „Nie mamy jeszcze cen. Wpisz ceny z oferty
    wykonawcy albo wczytaj plik cen” z dwoma przyciskami; przy części cen „Razem (12 z 43 pozycji
    z ceną)”; VAT pusty — „stawka VAT: wpisz z oferty lub faktury” bez czerwieni; warianty bez opisu
    — puste pola ukryte; zgodność z zestawem bez reguł: neutralny komunikat (`role="status"`, bez
    czerwieni): „Sprawdzanie przepisów jest w przygotowaniu. Na razie pokazujemy wskaźniki z Twojego
    planu miejscowego. Odległości i wymagania potwierdzi projektant lub urząd.” — czerwony tylko dla
    rzeczywistej niezgodności; to samo w ocenie ustawienia domu; drobne: „Pojęcia: a, b” (spacje),
    natywne pole pliku w Podkładzie → przycisk „Wybierz zdjęcie…”, wysokość z 2 miejscami po przecinku
    (wyświetlanie), nazwa obiektu w panelu „Dom” (rodzaj + numer, gdy jest ich kilka) zamiast
    identyfikatora. _Gotowe, gdy:_ e2e: nowy kosztorys na wzorcu bez cen → brak tekstu „0,00 zł”, pusty
    stan z 2 działającymi przyciskami; `kosztorys-dom` (cennik fikcyjny) — kwoty jak dotąd; panel
    zgodności z pustym zestawem: brak `role="alert"` i klasy błędu, komunikat neutralny; wzorzec
    z fikcyjnym zestawem testowym — niezgodność nadal czerwona; Podkład bez tekstu „Choose File”
    w żadnym języku przeglądarki; zmienione lokatory e2e (np. „Zestaw przepisów niekompletny”) —
    świadoma zmiana w dzienniku; kontrast AA; JS startowy +≤ 300 B.

- **E23-04 Dostępność** (jakość 3.1–3.3, 3.5–3.7; UX p. 21, 23)
  - **E23-04a Kontrast, fokus i axe w e2e** (`inzynier-interfejsu`, `inzynier-widoku-2d` — streszczenie
    rzutu; `tester` — spec; zależy od: 01b, 03b) — token `--color-obramowanie-pola` ≥ 3:1 do tła
    w obu motywach dla `input`, `select`, `textarea` i przycisków drugorzędnych (dekoracyjne linie bez
    zmian); `scroll-margin` dla pól w arkuszu panelu na telefonie (2.4.11); przyciski „węższy/szerszy”
    przy `Rozdzielacz` (2.5.7); ukryte streszczenie rzutu przez `aria-describedby` (pole działki,
    liczba obiektów, zaznaczony obiekt z wymiarami i najmniejszą odległością od granicy, liczba
    niezgodności); `tests/e2e/dostepnosc-axe.spec.ts` (`@axe-core/playwright`): widok główny, każdy
    panel, każde okno modalne, motyw jasny i ciemny, desktop + telefon. _Gotowe, gdy:_ axe — **zero
    naruszeń `serious` i `critical`** (bez wyjątków w konfiguracji poza regułami nieobsługiwanymi dla
    `canvas`, lista w spec z uzasadnieniem); test jednostkowy kontrastu tokenów (obliczenie z wartości
    CSS) ≥ 3:1 obramowań pól i ≥ 4,5:1 tekstu; e2e: Tab przez panel na telefonie — element z fokusem
    w całości widoczny nad arkuszem i klawiaturą (`boundingBox` w `visualViewport`); rozdzielacz
    zmienia szerokość przyciskami; streszczenie rzutu zmienia się po zaznaczeniu obiektu; zrzuty
    wzorcowe — świadoma zmiana obramowań (w dzienniku); JS startowy +≤ 300 B.
  - **E23-04b Sterowanie 3D z klawiatury i przycisków, ładowanie** (`inzynier-3d`; zależy od: 00) —
    w orbicie przyciski „Obróć w lewo/w prawo”, „Przybliż/Oddal”, „Z góry/Z boku” i fokusowalny
    kontener z obsługą strzałek, `+`/`−`, `Home` (dopasuj); widoczny fokus w spacerze
    (`focus-visible:ring` zamiast `outline-none`); `ustawKadrOdDrogi(projekt)` dla E23-02b (domyślny
    kadr bez zmian); podgląd w czasie ładowania sceny: ostatni kadr albo rzut z napisem „Przygotowuję
    widok 3D — to może potrwać kilka sekund” i postępem etapów (moduły, tekstury, model); na telefonie
    pionowo i przy wysokości < 500 px sterowanie zwinięte do „⋯ Widok”, „Słońce” zwinięte, etykieta
    „Godzina” nie nachodzi na suwak w 2D + 3D. _Gotowe, gdy:_ e2e (desktop + telefon): strzałka w prawo
    na kontenerze zmienia azymut kamery o stały krok (hak `__scena`), `+` zmniejsza odległość, przyciski
    robią to samo, ≥ 44 px; fokus w spacerze ma obrys (styl obliczony ≠ `none`); scena zasłonięta
    przez sterowanie na telefonie pionowo ≤ 25 % powierzchni (pomiar prostokątów); w czasie ładowania
    widać podgląd, nie pustą biel; axe dla widoku 3D bez `serious/critical`; zrzuty wzorcowe 3D bez
    zmian; `mobilne-wydajnosc` w progach; `index` bez zmian.

- **E23-05 Trwałość danych** (jakość 1.1, 1.3, 1.4, 1.6–1.8) (`inzynier-interfejsu` — `src/app`;
  `inzynier-geometrii` — `src/zapis`, testy odporności; `<noscript>` w `index.html` — prowadzący;
  zależy od: 04a) — leniwy `src/app/trwalosc.ts`: `navigator.storage.persist()` **raz** po pierwszej
  operacji użytkownika (subskrypcja magazynu; nie przy wczytaniu przykładu ani pliku), wynik w
  `planer-dzialki:trwalosc`; przypomnienie „Projekt nie był zapisany do pliku od N dni — Zapisz plik”
  (data ostatniego „Zapisz plik”/„Udostępnij” w `planer-dzialki:zapis-pliku`; pojawia się, gdy są
  zmiany od tej daty i minęło ≥ 7 dni, „Przypomnij później” = +7 dni; Safari bez instalacji PWA
  i bez trwałości — zdanie, że przeglądarka może usunąć dane strony nieodwiedzanej przez 7 dni);
  `GranicaBleduAplikacji` w `main.tsx` i `try/catch` wokół startu: ekran „Coś poszło nie tak. Twój
  projekt jest zapisany w tej przeglądarce.” z „Pobierz kopię projektu” (z magazynu, a gdy nie działa —
  surowy tekst autozapisu z IndexedDB bez parsowania), „Odśwież” i „Zgłoś błąd”; `<noscript>`
  z wyjaśnieniem po polsku; data **lokalna** w nazwie pobieranego pliku (`plikLekki.ts`, jak
  `app/dzien.ts`); `window.confirm` przy nieudanej migawce (7 miejsc) zastąpione wspólnym
  `Potwierdzenie`; testy odporności: fast-check „`wczytajTekst` nigdy nie rzuca” (mutacje wzorców)
  i meta-test „dla każdej wersji `v < WERSJA_SCHEMATU` istnieje wzorzec z `schemaVersion: v`”.
  _Gotowe, gdy:_ e2e: pierwsza zmiana → `persist` wywołane raz (podstawka w `addInitScript`), wczytanie
  przykładu — nie; zegar przesunięty o 8 dni ze zmianą → przypomnienie, „Zapisz plik” je chowa,
  „Przypomnij później” chowa na 7 dni; wyjątek w renderze (hak testowy tylko w trybie testowym, jak
  `__PLANER_*__`, brak w `dist/` — istniejący test) → ekran granicy, „Pobierz kopię projektu” daje plik
  przechodzący schemat równy projektowi przed błędem; uszkodzony autozapis + błąd startu → kopia z
  surowego tekstu; JS wyłączony → treść `<noscript>`; test na 00:30 Europe/Warsaw — data dzisiejsza;
  migawka nieudana → okno `Potwierdzenie` (brak `dialog` przeglądarki); fast-check 1 000 przypadków
  bez wyjątku; meta-test zielony; JS startowy +≤ 800 B.

- **E23-06 Historia zmian i migawki** (jakość 1.2, 4.4, 9.3; UX p. 32; ADR-050 p. 4–5)
  - **E23-06a Wyczyść historię zmian, plik bez historii** (`inzynier-geometrii` — `src/zapis/bezHistorii.ts`;
    `inzynier-interfejsu` — Historia wersji, zapis, udostępnianie; zależy od: 05, 06b) — w Historii
    wersji licznik wpisów historii i rozmiar projektu, „Wyczyść historię zmian” (potwierdzenie; migawka
    `przed-wyczyszczeniem-historii`; projekt podmieniony na ten sam z `history: []`; stos cofania
    wyczyszczony — jak po „Otwórz plik”); propozycja przy > 2 000 wpisów albo > 2 MB tekstu; „Zapisz
    plik” z opcją „bez historii zmian” (domyślnie z historią — plik jak dziś); „Udostępnij” domyślnie
    **bez historii** z wyborem; ostrzeżenie RODO (`eksportRodo.ts`) wskazuje dane w historii
    i proponuje wyczyszczenie; zdanie w Historii wersji „Po odświeżeniu strony zmiany przywrócisz
    z Historii wersji, nie przyciskiem Cofnij”. _Gotowe, gdy:_ test jednostkowy: `bezHistorii(p)`
    `toEqual` `{ ...p, history: [] }`, wynik przechodzi schemat, wczytanie i zapis bez zmian treści;
    e2e (desktop + telefon) na wzorcu `dluga-historia` (3 000 wpisów, > 2 MB, nowy wzorzec
    `tests/wzorcowe/`): propozycja widoczna → wyczyść → w Historii wersji migawka „Przed wyczyszczeniem
    historii zmian” → przywrócenie oddaje 3 000 wpisów; „Cofnij” nieaktywne po wyczyszczeniu; „Zapisz
    plik” domyślnie bajt w bajt jak przed zadaniem (wzorce); udostępniony plik bez historii (podstawka
    share); zapis awaryjny w `localStorage` działa po wyczyszczeniu dla projektu, który przed nim
    przekraczał 5 MB; `index` bez zmian.
  - **E23-06b Migawki pod osobnymi kluczami** (`inzynier-geometrii`; zależy od: 00) — w
    `src/zapis/autozapis.ts`: migawka = klucz `migawka:<id>`, indeks `migawki:indeks` (id, czas, powód,
    rozmiar; ≤ 20); dopisanie = jedna transakcja (nowy klucz + indeks + usunięcie najstarszego); przy
    pierwszym dopisaniu po aktualizacji stary klucz `migawki` przepisany do nowego formatu w tej samej
    transakcji i **zostawiony bez zmian** (tylko odczyt, dla wycofania wdrożenia — usunięcie w osobnym
    zadaniu po bramce 21, otwarta sprawa w dzienniku); tekst autozapisu w IndexedDB bez wcięć
    (wcięcia tylko w pobieranym pliku). _Gotowe, gdy:_ testy jednostkowe (`fake-indexeddb`): dopisanie
    migawki zapisuje ≤ 3 wartości, a liczba zapisanych bajtów ≤ rozmiar projektu + 2 kB (nie 20 kopii);
    stary format z 20 migawkami → lista migawek `toEqual` przed przepisaniem; przerwana transakcja →
    stan sprzed dopisania; przywrócenie z migawki starego i nowego formatu; limit 20 zachowany;
    istniejące testy autozapisu, konfliktu kart i zapisu awaryjnego zielone; e2e Historii wersji bez
    zmian (uruchamia prowadzący w kroku 06a); JS startowy +≤ 300 B.

- **E23-07 Bezpieczeństwo wdrożenia i strona produktu** (jakość 2.1–2.3, 2.5, 1.5, 10.1, 10.2;
  prowadzący — `vite.config.ts`, `vercel.json`, `netlify.toml`, `index.html`, `public/404.html`,
  `strony.ts`, `naglowki.json`; `inzynier-serwera` — `api/`; `tester` — spec; zależy od: —) —
  `sourcemap: 'hidden'` (mapy jako artefakt CI, nie w `dist/` do publikacji); **jedno źródło nagłówków**
  `naglowki.json` → wtyczka Vite generuje `dist/_headers` (Netlify) i sprawdza zgodność z
  `vercel.json`: CSP `default-src 'self'; script-src 'self' 'sha256-…'` (hashe skryptów wbudowanych
  z `index.html` liczone przy budowaniu) `; worker-src 'self' blob:; img-src 'self' data: blob:;
connect-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none';
form-action 'self'; object-src 'none'; manifest-src 'self'` (rozszerzenia tylko z dowodem naruszenia
  w teście), HSTS `max-age=63072000` (bez `preload`; `includeSubDomains` po decyzji o domenie),
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
  `Permissions-Policy` wg użycia w kodzie (`camera=(self)`, reszta pusta); `vercel.json` z blokadą
  `*.map`, regułą 404 i nagłówkami pamięci podręcznej jak `netlify.toml`; `public/404.html` po polsku
  z odnośnikiem do aplikacji; wspólny zestaw nagłówków odpowiedzi wszystkich funkcji `api/`
  (`nosniff` także w ULDK i analityce), limit odpowiedzi ULDK 256 kB tym samym czytnikiem co GIS,
  `czytajJson` w analityce strumieniowo z przerwaniem po 8 kB; budowanie na hostingu (`VERCEL=1` albo
  `NETLIFY=true`) **kończy się błędem** bez `VITE_ADRES_STRONY` lub z `.example` (lokalnie i w CI —
  ostrzeżenie); `og:image` 1200×630 z `public/zrzuty/szeroki.png`, `twitter:card`, JSON-LD
  `SoftwareApplication`, `lastmod` w `sitemap.xml`. _Gotowe, gdy:_ `tests/e2e/naglowki-csp.spec.ts`
  na buildzie produkcyjnym (`vite preview` z nagłówkami z `naglowki.json`): start, edycja, 3D,
  eksport PDF, zdjęcie, offline — **zero zdarzeń `securitypolicyviolation`** i błędów CSP w konsoli;
  test jednostkowy: nagłówki `vercel.json` = `naglowki.json` = `dist/_headers`, hashe = skrypty
  wbudowane w `dist/index.html`; `dist/` bez plików `*.map`; testy `api/` (ULDK > 256 kB → błąd
  z komunikatem, `nosniff` we wszystkich odpowiedziach, ciało chunked > 8 kB przerwane); test decyzji
  budowania (bez zmiennej na hostingu → błąd, lokalnie → ostrzeżenie); `sitemap.xml` z `lastmod`,
  `og:image` istnieje i ma 1200×630; `index` bez zmian.

- **E23-08 CI: shardy, noc, dymne WebKit i Firefox** (jakość 5.1–5.3, 5.5; `inzynier-serwera` —
  `.github/workflows`; prowadzący — `playwright.config.ts`, `vitest.config.ts`; `tester` — spec dymne;
  zależy od: —; **CI stoi na płatności GitHub — decyzja właściciela**) — w PR: `weryfikuj` + e2e desktop
  i telefon w macierzy `--shard=i/4` (każdy shard ≤ 20 min); osobny workflow nocny (`schedule`):
  wydajność, tablet, pełne e2e; projekty `webkit-telefon` (iPhone 15) i `firefox` ze spec dymnym
  `dymne.spec.ts` (start, edycja, autozapis + przeładowanie, offline, „Zapisz plik”/„Otwórz plik”);
  `sw/**/*.js` i `strony.ts` w `coverage.include` z progiem. _Gotowe, gdy:_ `npx playwright test --list
--shard=1/4…4/4` dzieli wszystkie testy bez powtórzeń i pominięć (test skryptem); YAML przechodzi
  `actionlint`; dymne zielone lokalnie w WebKit i Firefox (gdy przeglądarki dają się zainstalować —
  inaczej pozycja 🟡); pokrycie `sw/` i `strony.ts` w progach bez obniżania innych; **🟡 dla
  właściciela (nie blokuje bramki 23): pierwszy zielony przebieg CI po odblokowaniu rozliczeń**
  (wpis w dzienniku); do tego czasu jedyną kontrolą jest `pre-push` (zapis w „Otwartych sprawach”).

- **E23-09 Dla profesjonalisty** (UX p. 18–20, 26, 27; jakość 3.4)
  - **E23-09a PDF: tabliczka na każdym arkuszu i wymiary rzutów** (`inzynier-widoku-2d`; zależy od:
    03a) — tabliczka na **każdym** arkuszu (działka, rzuty kondygnacji, raport): numer działki,
    skala, data, „Arkusz n z m”, wersja aplikacji, miejsce na nazwę projektu (wypełnia E21-06c; do tego
    czasu bez „Działka: —” — pole pominięte); na rzutach kondygnacji zewnętrzne łańcuchy wymiarów
    (2 linie: otwory i całość) z `lancuchWymiarow(sciana, otwory): Mm[]`, oznaczenia stolarki (O1…,
    D1…) i tabela stolarki (oznaczenie, rodzaj, szerokość × wysokość, kondygnacja); etykiety małych
    pomieszczeń w rzucie i PDF — numer z legendą, gdy pełna etykieta się nie mieści, nigdy na schodach.
    _Gotowe, gdy:_ test właściwości: suma odcinków łańcucha = długość ściany (mm, całkowite) dla losowych
    otworów; test PDF wzorca `dom-pietrowy`: tekst każdej strony zawiera „Arkusz n z m” i numer działki,
    rzut parteru zawiera oznaczenia wszystkich otworów i wymiar całkowity każdej ściany zewnętrznej,
    tabela stolarki = ręczne `.stolarka-oczekiwane.json`; etykieta pomieszczenia nie przecina obrysu
    schodów (test geometrii etykiet); polskie znaki; `index` bez zmian.
  - **E23-09b Wyrażenia w polach, menu pod prawym przyciskiem, strzałki** (`inzynier-geometrii` —
    `src/wspolne/wyrazenia.ts`; `inzynier-interfejsu` — `src/ui`; `inzynier-widoku-2d` — rzut; zależy od:
    06a, 09a) — `obliczDlugosc(tekst, jednostkaDomyslna): Wynik<Mm>`: `+ − × * / :` i nawiasy, przecinek
    dziesiętny, jednostka przy składniku (m, cm, mm), parser zstępujący bez `eval`, ≤ 64 znaki, liczony
    na liczbach całkowitych (ułamki jako licznik/mianownik), wynik zaokrąglany jak `parsujDlugosc`
    (ADR-001), błędy po polsku z przykładem; `PoleDlugosci`/`PoleLiczbowe` liczą po Enter/opuszczeniu
    pola; podpis położenia „x, y — narożnik domu przy obrocie 0° (ADR-004)” z podświetleniem narożnika
    na rzucie przy fokusie pola; `contextmenu` na obiekcie w rzucie na komputerze otwiera istniejące
    `MenuKontekstowe` (Shift+F10 i klawisz menu z klawiatury, Esc zamyka); strzałki przesuwają
    zaznaczony obiekt o 10 mm (Shift ×10, Alt 1 mm) — **jedna operacja `moveObject` na puszczenie
    klawisza**, `aria-live` z odległością od granicy. _Gotowe, gdy:_ test właściwości: `a+b`, `a−b`,
    `a×n` dla losowych mm = wynik całkowity; tablica: „22+3” (m) → 25 000, „9,00+0,25” → 9 250,
    „2 m + 30 cm” → 2 300, „(4+2)/3” → 2 000, „1/0”, „2+”, „alert(1)”, 65 znaków → błąd z komunikatem;
    pokrycie 100 %; e2e: „22+3” w szerokości → 25,00 m i jedno „Cofnij”; prawy przycisk na domu → menu
    z dotychczasowymi pozycjami, Esc zamyka; trzy naciśnięcia strzałki → jeden wpis historii, +30 mm;
    istniejące e2e menu dotykowego zielone; JS startowy +≤ 900 B.

- **E23-10 Prywatność i dokumentacja** (jakość 9.1, 9.2, 7.1–7.4)
  - **E23-10a „Usuń wszystkie dane z tej przeglądarki” i szkic polityki** (`inzynier-interfejsu` —
    leniwe okno w pomocy / „O Planerze”; prowadzący — `strony.ts`, `define __WERSJA__` w
    `vite.config.ts`; zależy od: 09b) — okno z listą tego, co zniknie (projekt, migawki, zdjęcia,
    pamięć map, preferencje, kopie awaryjne, pamięć offline), przycisk „Najpierw pobierz kopię
    projektu”, potwierdzenie; usuwa wszystkie bazy IndexedDB aplikacji (lista nazw jako stała, test
    zgodności z miejscami otwierania baz), klucze `localStorage` z prefiksem `planer-`, `caches`
    aplikacji (service worker zostaje), potem przeładowanie z przykładem; numer wersji i data
    budowania w „O Planerze” i w zgłoszeniu błędu; `/prywatnosc/` — **szkic do prawnika** z plakietką
    „szkic — do weryfikacji przez prawnika”: zapytania do ULDK i geoportalu przez serwer (współrzędne
    działki), zdjęcia w IndexedDB, kopia awaryjna w `localStorage`, pamięć offline, analityka bez
    identyfikatorów, zgłoszenia błędów (GitHub), Upstash, logi hostingu, pamięć CDN odpowiedzi
    ULDK/GIS, prawo do usunięcia (przycisk wyżej, czyszczenie historii z E23-06a); pola administratora,
    podstaw, okresów i kontaktu jako „[do uzupełnienia]”. _Gotowe, gdy:_ e2e (desktop + telefon): po
    usunięciu `indexedDB.databases()` bez baz aplikacji, `localStorage` bez `planer-`, `caches.keys()`
    puste, po przeładowaniu przykład i pusta Historia wersji; „Anuluj” nic nie usuwa; kopia pobrana
    przed usunięciem przechodzi schemat; test strony: `/prywatnosc/` zawiera każdą pozycję z listy
    (lista w teście) i plakietkę szkicu; wersja widoczna w „O Planerze”; `index` bez zmian.
  - **E23-10b README i WDROZENIE** (prowadzący — `README.md`; `architekt` — `docs/WDROZENIE.md`,
    porządek „Stanu zadań” w `docs/DZIENNIK.md`; zależy od: 07, 08) — README: co działa dziś, czego
    brakuje (dane prawne, ceny), mapa katalogów z warstwami (ADR-003), aliasy `@dane`/`@reguly-dane`,
    szybki start, trzy przepisy („dodaj operację / migrację / regułę”), odnośniki do `PLAN-V2.md`
    i `api/README.md`, bez obietnicy sprawdzania WT, dopóki zestawy są puste; WDROZENIE: pełna lista
    zmiennych (`UPSTASH_*`, `PLANER_PANEL_TOKEN`, `GITHUB_TOKEN`, `GITHUB_REPO`, `PLANER_ORIGIN`,
    `VITE_ADRES_STRONY`), bez nieistniejącego „doradcy”, nagłówki i mapy źródeł, stan CI i czas e2e,
    lista kontrolna „przed publikacją” (domena, zmienne, nagłówki, test na telefonie, polityka
    prywatności po prawniku). _Gotowe, gdy:_ test `tests/jednostkowe/architektura/dokumentacja.test.ts`:
    każda zmienna `process.env.X` z `api/` i `import.meta.env.VITE_X` z `src/` jest wymieniona
    w `docs/WDROZENIE.md`; każdy lokalny odnośnik w `README.md` wskazuje istniejący plik; tabela
    „Stan zadań” obejmuje etapy 9–23.

- **E23-11 Test akceptacyjny etapu** (`tester`; zależy od: wszystkie powyżej) — _Gotowe (etap), gdy:_
  e2e **nowicjusz na telefonie**: pierwszy start → „Zacznij tutaj” → „Poprowadź mnie” → 10 pytań
  („Ostatnie pytanie”) → „Wstaw” (widok na dom, komunikat z „Cofnij”) → „Obejrzyj w 3D” (kadr z poziomu
  oczu, podgląd ładowania) → „Menu” z podpisami → kosztorys (pusty stan, bez „0,00 zł”) → przepisy
  (komunikat neutralny) → „Zapisz plik” → przypomnienie po 8 dniach → „Usuń wszystkie dane” (po
  pobraniu kopii); e2e **profesjonalista na komputerze**: spis sekcji → wyrażenie „9,00+0,25” →
  strzałki → menu pod prawym przyciskiem → Esc zamyka okna → PDF z tabliczką na każdym arkuszu,
  łańcuchami i tabelą stolarki → „Wyczyść historię zmian” → przywrócenie z migawki → plik bez historii;
  axe bez `serious/critical` w obu przejściach i motywach; `naglowki-csp` zielone; **pełne istniejące
  e2e zielone (zmiany testów tylko świadome, każda opisana w dzienniku)**; JS startowy ≤ 484 088 B,
  pomiar sieci ≤ 487 000 B; pełne `weryfikuj` + `e2e` zielone przy spokojnej maszynie; recenzja etapu
  na Opus (`recenzent`: CSP i nagłówki, granica błędu nie gubi danych, usuwanie danych kompletne,
  czyszczenie historii tylko po migawce, `zod/mini` bez zmiany komunikatów; `projektant-ux`: powtórzenie
  przejść A i B z przeglądu UX ze zrzutami — każdy punkt obu „TOP 15” zamknięty albo przypisany do
  zadania z ID). **Pozycje 🟡 dla właściciela** (nie blokują wpisu bramki): zielony przebieg CI po
  odblokowaniu rozliczeń GitHub; przegląd polityki prywatności przez prawnika; próba z 2–3 osobami bez
  doświadczenia (czas do domu na działce, czy „Zacznij tutaj” jest zrozumiałe); dymne WebKit/Firefox,
  jeśli przeglądarek nie dało się zainstalować w środowisku.

Ryzyka etapu: `zod/mini` zmienia kolejność lub treść komunikatów walidacji (test porównawczy
z migawką komunikatów przed zmianą); klasyczny `zod` wciągnięty do startu przez wspólny kawałek
(test budżetu na import `'zod'`); CSP blokuje coś, czego testy nie dotykają (przejście po wszystkich
panelach w spec, rozszerzenia CSP tylko z dowodem); hash skryptów wbudowanych zmienia się przy edycji
`index.html` (test zgodności przypomina); czyszczenie historii omija zasadę „tylko operacje” —
dozwolone wyłącznie jako podmiana projektu po migawce (ADR-050 p. 4), jak wczytanie pliku; zmiana
formatu migawek w IndexedDB a wycofanie wdrożenia (stary klucz zostaje do odczytu); przypomnienie
o zapisie irytuje (raz na 7 dni, „Przypomnij później”); wiele świadomych zmian lokatorów e2e (każda
w dzienniku); budżet startu (limity per zadanie, wartości w dzienniku); CI nadal martwe bez decyzji
właściciela.

---

**Pozostałości etapu 23 (z recenzji etapu, 2026-11-18)** — poza bramką 23, przed bramką 21 albo w etapie 22:

- **E23-12 „Zgłoś błąd” na ekranie granicy błędu** (`inzynier-interfejsu` + `inzynier-serwera`) — ogólny kanał
  zgłoszeń (dziś jest tylko zgłoszenie błędu przepisu, `api/zgloszenie`) z wersją aplikacji i bez danych projektu
  (zgoda na dołączenie). _Gotowe, gdy:_ e2e: ekran błędu → „Zgłoś błąd” → zgłoszenie z wersją, bez treści projektu.
- **E23-13 Podpis położenia z podświetleniem narożnika** (`inzynier-interfejsu`, `inzynier-widoku-2d`) — przy fokusie
  pola „x, y” w panelu obiektu podpis „narożnik domu przy obrocie 0° (ADR-004)” i podświetlony narożnik na rzucie.
  _Gotowe, gdy:_ e2e fokus pola → znacznik narożnika widoczny; JS startowy zero netto.
- **E23-14 Minus typograficzny (U+2212) w tekstach interfejsu** (`inzynier-geometrii`) — liczby ujemne w UI z „−”,
  CSV i pliki bez zmian. _Gotowe, gdy:_ test formaterów; CSV/PDF kosztorysu bajt w bajt jak dotąd.
- **E23-15 Wersja w zgłoszeniu błędu przepisu** (`inzynier-serwera`) — `WERSJA_APLIKACJI` w treści zgłoszenia.
  _Gotowe, gdy:_ test jednostkowy zgłoszenia.
- **E23-16 Przelot dookoła po „Obejrzyj w 3D”** (`inzynier-3d`) — krótki przelot przy jakości ≥ średnia i bez
  `prefers-reduced-motion`. _Gotowe, gdy:_ e2e z `reducedMotion` — brak przelotu; bez — przelot kończy się kadrem
  od drogi.
- **E23-17 „Zainstaluj aplikację” w „Menu”, „Skróty” ukryte na dotyku** (`inzynier-interfejsu`) — odstępstwo z
  E23-01b. _Gotowe, gdy:_ `mobilne-instalacja` zielone z nową lokalizacją przycisku.
- **E23-18 Usunięcie starego klucza `migawki`** (`inzynier-geometrii`) — po bramce 21 (okno wycofania), z
  migracją ewentualnych migawek dopisanych przez stary kod po wycofaniu (`wczytajIndeks` je dziś pomija).
  _Gotowe, gdy:_ test: migawki spoza indeksu scalone, potem klucz usunięty.
- **E23-19 Spis sekcji panelu w starcie** (`inzynier-interfejsu`) — 4 przyciski spisu bez doczytywania (kolejność
  Tab stała od pierwszej klatki), leniwa tylko treść „Co dalej”. _Gotowe, gdy:_ `uklad.spec` bez czekania na spis;
  JS startowy ≤ +250 B.
- **E23-20 Strona nie przewija się w pustkę** (`inzynier-interfejsu`; **przed bramką 21**) — ukryte napisy `sr-only`
  w palecie i `legend` wystają poza przewijany panel (dokument 2847 px przy oknie 839 px). _Gotowe, gdy:_ e2e na
  telefonie, tablecie i komputerze: `document.scrollingElement.scrollHeight === innerHeight` na starcie i po otwarciu
  paneli; przeciągnięcie palcem po stopce nie przewija strony.
- **E23-21 Kadr „Obejrzyj w 3D” pokazuje cały dom z niebem** (`inzynier-3d`; **przed bramką 21**) — dziś kamera 2 m
  za bokiem drogi widzi z bliska ścianę. _Gotowe, gdy:_ e2e: w kadrze cała obwiednia domu i pas nieba (piksele u
  góry kadru jaśniejsze od ściany), kamera na wysokości oczu.
- **E23-22 Komunikat „Cofnij wstawienie” widoczny na telefonie** (`inzynier-interfejsu`) — nad dolnym paskiem, czas
  ≥ 12 s albo do zamknięcia. _Gotowe, gdy:_ e2e telefon: komunikat w `visualViewport`.
- **E23-23 Pasek asystenta w jednym rzędzie na telefonie** (`inzynier-interfejsu`) — nie zasłania odpowiedzi.
- **E23-24 Telefon poziomo: pasek z „Menu” i podpisami** (`inzynier-interfejsu`; razem z E23-17).
- **E23-25 Drobiazgi asystenta** (`projektant-ux`) — stała uwaga bez ramki ostrzeżenia, kryteria raz, „Co dalej” raz,
  karta startowa chowana przy otwartym asystencie.
- **E23-26 Nazwy obiektów dla ludzi wszędzie** (`inzynier-interfejsu`, `inzynier-widoku-2d`) — lista obiektów i PDF
  bez „dom-1” (lokatory e2e przez `data-obiekt-id`), „Działka: —” w raporcie zgodności, pełna lista granic w panelu.
- **E23-27 Etykiety małych pomieszczeń na rzucie ekranowym** (`inzynier-widoku-2d`) — numer z legendą jak w PDF.
- **E23-28 Teksty prawne i plan ogólny gminy** (`inzynier-regul`, `redaktor-poradnikow`) — **zablokowane decyzją
  właściciela** (źródła tekstów jednolitych).
- **E23-29 Ceny bazowe kosztorysu** (`kosztorysant`) — **zablokowane decyzją właściciela** (źródło i zgoda).
  Drobne do istniejących zadań: spis sekcji przewija nagłówek na górę panelu (E23-19); „Wyrównaj do granicy” w menu
  kontekstowym (kandydat do etapu 22); format daty w panelu „Słońce” i pasek nad sceną w ciemnym motywie — do
  sprawdzenia na urządzeniu (pozycja 🟡).

## Agenci

Istniejący (bez zmian): `architekt`, `inzynier-geometrii`, `inzynier-widoku-2d`,
`inzynier-3d`, `inzynier-interfejsu`, `inzynier-regul`, `inzynier-serwera`,
`straznik-przepisow`, `tester`, `recenzent`.

Nowi (pliki w `.claude/agents/`):

| Agent                 | Obszar                                                         | Katalogi                                                       |
| --------------------- | -------------------------------------------------------------- | -------------------------------------------------------------- |
| `grafik-3d`           | materiały PBR, światło, postprocessing, LOD, wydajność grafiki | `src/scena3d/grafika/`, `public/tekstury/`                     |
| `inzynier-gis`        | geoportal: WMTS, NMT, KIMPZP, układy współrzędnych             | `src/gis/`, `api/_gis/`, `api/gis.ts`, `dane/gis/`             |
| `inzynier-backendu`   | konta, baza, synchronizacja, RODO                              | `src/konta/`, `api/_konta/`, `supabase/`                       |
| `inzynier-wnetrz`     | kondygnacje, pomieszczenia, schody, meble, gotowce             | `src/wnetrza/`, `src/gotowce/`, `dane/meble/`, `dane/gotowce/` |
| `projektant-ux`       | przepływy, asystent (scenariusze), prostota dla laika          | `src/asystent/`, `dane/scenariusze/`                           |
| `kierownik-budowy`    | proces budowy A–Z, harmonogram, dziennik, kod wiedzy (E19)     | `src/budowa/`, `src/wiedza/`, `dane/budowa/`                   |
| `kosztorysant`        | przedmiar, ceny, budżet, warianty                              | `src/koszty/`, `dane/ceny/`                                    |
| `redaktor-poradnikow` | poradniki, słownik, źródła (WebFetch), recenzja tez wariantów  | `dane/poradniki/`                                              |
| `inzynier-mobilny`    | Capacitor, natywne funkcje (E20-02, poza bramką 20)            | `mobile/`                                                      |

## Proces — szybko, tanio, bezpiecznie

1. **Plan bez architekta dla małych zadań** — prowadzący pisze plan w 5–10 liniach; architekt
   tylko dla zmian schematu, nowego backendu, decyzji kosztownych do cofnięcia.
2. **Jeden wykonawca na zadanie**, równolegle tylko na rozłącznych katalogach.
3. **Tester** pisze testy kryterium „Gotowe, gdy”; **recenzent zwięzły** (≤ 15 linii, tylko
   ważne) po każdym zadaniu; pełna recenzja na koniec etapu.
4. **Agenci uruchamiają tylko swoje testy**; pełne `weryfikuj` + `e2e` raz, przed pushem.
5. **Drobne poprawki prowadzący robi sam**; wznawia tego samego agenta zamiast nowego
   (ma kontekst — taniej).
6. **Dane zamiast kodu**: scenariusze asystenta, etapy budowy, ceny, poradniki, meble, gotowce —
   pliki danych ze schematem Zod (jak reguły). Łatwo dopisywać bez programisty.
7. **Wycofywanie (rollback)**: jedno zadanie = commity z ID → `git revert`; nowe funkcje z
   wyłącznikiem bez wdrożenia (scena 3D: tabela poziomów jakości; reszta: parametr adresu/stała); migracje schematu nieodwracalne
   w danych, ale stary plik wzorcowy + migawka przed każdą zmianą projektu (już jest); Netlify —
   „Publish deploy” poprzedniej wersji jednym kliknięciem.
8. **Budżety jakości w CI**: JS startowy ≤ 520 kB, kl./s (pomiar zastępczy), zrzuty 3D,
   pokrycie per plik, Lighthouse ≥ 90.

## Decyzje właściciela (blokują etapy)

| Decyzja / akcja                                                                                                 | Blokuje                                                                                                                                   | Rekomendacja                |
| --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| Backend kont: Supabase (darmowy plan, UE)                                                                       | 10, 12 (AI), 18-03, 19-03                                                                                                                 | Supabase                    |
| Odblokować hosty GUGiK w środowisku „Planer” (lista w ADR-045)                                                  | E11-08 (poza bramką 11), E4 na żywo, geoportal w produkcji                                                                                | tak                         |
| Hosting z funkcjami `api/` (Vercel) albo przeniesienie `api/` na Netlify Functions                              | ULDK i geoportal w produkcji (etapy 4, 11)                                                                                                | Vercel                      |
| Odblokować `ambientcg.com`, `polyhaven.com`, `dl.polyhaven.org` (tekstury i HDRI CC0)                           | E9-09, HDRI w E9-02 (bez tego: niebo proceduralne jako źródło odbić)                                                                      | tak                         |
| Klucz API Claude (serwer, limit kosztów)                                                                        | 12-02 (poza bramką 12; wymaga też etapu 10)                                                                                               | po etapie 10                |
| Test asystenta z 2–3 osobami bez doświadczenia (czas, liczba pytań, zrozumiałość)                               | ocena etapu 12 (pozycja 🟡 bramki)                                                                                                        | tak                         |
| Model biznesowy cen (partnerzy sklepów)                                                                         | 18-03 (poza bramką 18)                                                                                                                    | później                     |
| Szablony linków „sprawdź w sklepie” dla konkretnych sklepów w `dane/ceny/sklepy.json`                           | lista sklepów w danych w E18-02a (bez tego wpisuje użytkownik)                                                                            | na start pusto              |
| Źródła norm zużycia materiałów (domeny producentów dla WebFetch, ADR-047)                                       | normy w `dane/ceny/materialy.json` (bez tego „wpisz zużycie”)                                                                             | tak                         |
| Hosting z podglądami PR (HTTPS) — test na telefonie, PWA na iPhonie (ADR-048)                                   | 🟡 pomiar na urządzeniu w bramce 20 (bez tego tylko emulacja i USB)                                                                       | Vercel, od razu             |
| Konta deweloperskie Google Play / App Store, Capacitor czy TWA, podpisywanie, macOS                             | 20-02 (poza bramką 20)                                                                                                                    | na końcu                    |
| **Odblokować CI**: rozliczenia / limit wydatków w GitHub Billing                                                | każda bramka „zielone CI” (przebiegi padają po 2–4 s — płatność); 🟡 E23-08; dziś tylko `pre-push`                                        | od razu (5 min)             |
| **Źródło tekstów prawnych**: odblokować `api.sejm.gov.pl`/`isap.sejm.gov.pl` albo wgrać PDF tekstów jednolitych | zestawy `reguly/` (dziś 0 reguł — zgodność, procedura, VAT, terminy puste), bramka 4, E21-03d, E22-04/06, plan ogólny gminy w poradnikach | odblokować                  |
| **Ceny bazowe kosztorysu** (cennik: 0 z 37 pozycji z ceną) — skąd i za zgodą; próg aktualności 90 dni           | kosztorys z liczbami, podpowiedź budżetu w asystencie, E22-07; do tego czasu pusty stan (E23-03b)                                         | źródło publiczne z licencją |
| **Domena produkcyjna** (`VITE_ADRES_STRONY`, `PLANER_ORIGIN`)                                                   | publikację, `canonical`/`sitemap`, HSTS `includeSubDomains` (E23-07: build na hostingu bez niej — błąd)                                   | przed publikacją            |
| Tekst normy PN-ISO 9836 (płatny: zakup albo rezygnacja)                                                         | E22-12 (bez tekstu — plakietka „orientacyjnie”)                                                                                           | przy etapie 22              |
| Etap 22 (ADR-051): karty techniczne / `itb.pl` dla przerw technologicznych (WebFetch albo pliki)                | E22-01b (bez tego przerwy puste — harmonogram jak dziś, „wpisz z karty technicznej”)                                                      | odblokować domeny           |
| Etap 22: źródło wskaźników kosztów zł/m² z licencją                                                             | E22-07b (bez tego brak porównania ze wskaźnikiem)                                                                                         | odłożyć                     |
| Etap 22: warianty projektu w przeglądarce + plik (nie w pliku projektu), zestaw „Pełny” z nowymi funkcjami      | E22-11, E22-00b (decyzje tymczasowe prowadzącego w ADR-051)                                                                               | tak                         |
| Prawnik: regulamin, prywatność (szkic z E23-10a), treści z forów                                                | publikację, 19                                                                                                                            | przed publikacją            |
| Recenzent treści poradników i słownika (osoba z uprawnieniami budowlanymi)                                      | status `gotowy` w E19 (do tego czasu plakietka „wersja robocza”)                                                                          | tak                         |
| Akceptacja wzoru treści list (`stan-zero`, E21-03a) i recenzja list przez osobę z uprawnieniami                 | treść E21-04b…04d; status `gotowy` list (do tego czasu „wersja robocza”)                                                                  | tak                         |
| Odblokować dla WebFetch domeny urzędowe finansów i programów (gov.pl, BGK, NFOŚiGW)                             | źródła etapu `finanse` w E21-04a/04d (bez tego `doUzupelnienia`)                                                                          | tak                         |
| Preferencje funkcji per urządzenie, domyślny zestaw „Pełny” (ADR-049)                                           | E21-01 (decyzja tymczasowa prowadzącego)                                                                                                  | tak                         |
| Odblokować dla WebFetch domeny źródeł poradników (lista w ADR-044)                                              | treść E19-01c…01e, E19-02b (bez tego `doUzupelnienia`)                                                                                    | tak                         |

## Szacunek

Każdy etap 9–19 to 3–5 zadań; przy obecnym tempie (zadanie ≈ 1 sesja agentów + recenzja)
etap ≈ 1–2 dni pracy agentów. Najszybsza ścieżka do „wow” dla właściciela: **9 (grafika) →
13 (piętra i pokoje) → 15 (meble)** — wszystko bez zewnętrznych zależności.
