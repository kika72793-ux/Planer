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

| Etap | Nazwa                       | Wynik dla użytkownika                                          | Zależy od                      |
| ---- | --------------------------- | -------------------------------------------------------------- | ------------------------------ |
| 9    | Grafika 3D „premium”        | dom i działka wyglądają jak wizualizacja, płynnie              | —                              |
| 10   | Konta i pulpit projektów    | logowanie, lista projektów, synchronizacja między urządzeniami | hosting + backend              |
| 11   | Działka z geoportalu        | ortofotomapa, granice, ukształtowanie terenu (NMT), warstwice  | 10 (opcjonalnie), dostęp sieci |
| 12   | Asystent prowadzący         | rozmowa krok po kroku: działka → dom → budowa                  | 11, 13                         |
| 13   | Kondygnacje i pomieszczenia | piętra, pokoje, schody, stropy, podłogi, sufity                | —                              |
| 14   | Kreator domu i gotowce      | wybór gotowego projektu i dopasowanie, generowanie bryły       | 13                             |
| 15   | Wnętrza i meble             | katalog mebli 3D, ustawianie, kolizje, style                   | 13                             |
| 16   | Plan budowy A–Z             | harmonogram etapów od formalności po meble, checklisty         | 13                             |
| 17   | Kosztorys i budżet          | przedmiar z modelu, ceny, budżet vs wydatki, oszczędności      | 16                             |
| 18   | Ceny i porównywarka         | ceny materiałów z wielu źródeł, historia cen                   | 17                             |
| 19   | Wiedza i społeczność        | poradniki per etap, plusy/minusy, sprawdzone źródła            | 16                             |
| 20   | Aplikacje mobilne           | PWA → telefon/tablet (Capacitor), tryb budowy                  | 10                             |

Kolejność realizacji (najwięcej wartości najszybciej, najmniej zależności z zewnątrz):
**9 → 13 → 15 → 16 → 17 → 14 → 19 → 11 → 10 → 12 → 18 → 20.**
Etapy 10, 11, 12, 18 wymagają rzeczy spoza kodu (hosting, klucze, dostęp do usług) — patrz
„Decyzje właściciela”.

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

## Etap 11 — Działka z geoportalu (agent: `inzynier-gis`)

Źródła publiczne GUGiK (bezpłatne): **ULDK** (granice), **ortofotomapa** (WMTS), **NMT**
(numeryczny model terenu, siatka 1 m), **KIMPZP** (plany miejscowe, WMS). Wymagają odblokowania
domen w środowisku i proxy po stronie serwera (CORS).

- **E11-01 Ortofotomapa pod działką** — kafelki WMTS w EPSG:2180 jako podkład 2D i tekstura
  terenu 3D, z atrybucją. _Gotowe, gdy:_ działka z ULDK leży na zdjęciu z dokładnością ≤ 0,5 m.
- **E11-02 Ukształtowanie terenu (NMT)** — siatka wysokości w obrębie działki + 20 m, teren 3D,
  warstwice w 2D, spadek i różnica wysokości; schemat: wysokości w mm. _Gotowe, gdy:_ teren 3D
  z NMT; kolizje i spacer po terenie; budynek „posadowiony” (poziom ±0,00).
- **E11-03 Plan miejscowy z mapy** — warstwa KIMPZP, odczyt symbolu przeznaczenia; podpowiedź do
  formularza MPZP (E4-08). _Gotowe, gdy:_ dla działki z planem pokazuje symbol i link do uchwały.
- **E11-04 Pomiar działki** — narzędzie „zmierz” na ortofotomapie (odcinek, pole), porównanie
  z ewidencją. _Gotowe, gdy:_ pomiar boku zgodny z ULDK ±1%.

## Etap 12 — Asystent prowadzący (agenci: `projektant-ux`, `inzynier-serwera`)

- **E12-01 Kreator rozmowy bez AI** — okno dialogowe z pytaniami i odpowiedziami do wyboru
  (scenariusze jako dane JSON): „masz numer działki?” → ULDK → „ile osób w domu?” → propozycja
  metrażu → … Każda odpowiedź = operacje na projekcie (jedno „cofnij” na krok).
  _Gotowe, gdy:_ od zera do domu na działce w ≤ 10 pytaniach (e2e).
- **E12-02 Asystent AI (opcjonalnie)** — Claude przez nasz serwer (klucz tylko w env), odpowiada
  z kontekstem projektu, **proponuje operacje**, które użytkownik zatwierdza (AI nie zmienia
  projektu samo). Odpowiedzi prawne tylko z podstawą (etap 6). _Gotowe, gdy:_ propozycje
  przechodzą walidację schematu; koszt rozmowy liczony i ograniczony.
- **E12-03 Podpowiedzi kontekstowe** — „co dalej?” na każdym ekranie, wyjaśnienia pojęć
  (słownik budowlany). _Gotowe, gdy:_ każdy panel ma pomoc w ≤ 1 kliknięciu.

## Etap 13 — Kondygnacje i pomieszczenia (agenci: `inzynier-geometrii`, `inzynier-wnetrz`)

- **E13-01 Kondygnacje** — parter, piętro, poddasze, piwnica; wysokości, strop; przełączanie
  piętra w 2D, przekrój w 3D. Schemat + migracja (dom bez kondygnacji = parter).
- **E13-02 Pomieszczenia** — automatyczne wykrywanie pokoi ze ścian zewnętrznych i działowych,
  nazwy, metraż (powierzchnia użytkowa wg normy — do weryfikacji), funkcja pokoju.
- **E13-03 Stolarka i schody** — drzwi wewnętrzne z kierunkiem otwierania, okna na piętrze,
  schody (proste, L, zabiegowe) z kontrolą wymiarów stopni (wzór 2h+s).
- **E13-04 Podłogi, sufity, ściany** — wykończenie per pomieszczenie (materiał, kolor) widoczne
  w 3D i liczone w przedmiarze (etap 17).
  _Gotowe (etap), gdy:_ dom dwukondygnacyjny z pokojami i schodami w 2D/3D, metraże zgodne
  z ręcznym wyliczeniem na wzorcach.

## Etap 14 — Kreator domu i gotowce (agenci: `inzynier-wnetrz`, `projektant-ux`)

- **E14-01 Biblioteka gotowych układów** — 20–30 własnych układów (parterówka 100 m², z poddaszem,
  piętrowy, bliźniak) jako dane; **nie** kopiujemy projektów komercyjnych biur. Podkład obrazu
  (E8-02) zostaje do odwzorowania kupionego projektu.
- **E14-02 Dopasowanie do działki** — gotowiec obracany, przesuwany, odbijany; kontrola
  odległości od granicy (silnik reguł).
- **E14-03 Kreator „od pytań”** — liczba osób, pokoje, garaż, budżet → 3 propozycje układu.
  _Gotowe, gdy:_ wybór gotowca i ustawienie na działce w ≤ 2 min (test z użytkownikiem).

## Etap 15 — Wnętrza i meble (agent: `inzynier-wnetrz`, `grafik-3d`)

- **E15-01 Katalog mebli** — kuchnia, łazienka, sypialnia, salon; modele GLB CC0 lub proceduralne,
  wymiary realne w mm, ładowane leniwie. Licencje zapisane przy modelu.
- **E15-02 Ustawianie mebli** — przeciąganie, obrót, przyciąganie do ścian, kolizje, minimalne
  odstępy (np. przejście 60 cm) jako podpowiedzi.
- **E15-03 Style i kolory** — palety wnętrz, materiały podłóg i ścian, podgląd w 3D.
  _Gotowe, gdy:_ urządzona kuchnia i łazienka na wzorcu; spacer po wnętrzu ≥ 30 kl./s.

## Etap 16 — Plan budowy od A do Z (agenci: `kierownik-budowy`, `redaktor-poradnikow`)

- **E16-01 Szablon procesu** — ~15 etapów: działka i formalności → projekt → pozwolenie/zgłoszenie
  (etap 4) → przyłącza → stan zero (fundamenty) → stan surowy otwarty → dach → stan surowy
  zamknięty → instalacje → tynki i wylewki → elewacja → wykończenie → odbiór → przeprowadzka
  i meble. Każdy etap: kroki, czas typowy, kolejność, zależności, dokumenty. Dane, nie kod.
- **E16-02 Harmonogram** — daty, wykonawca, status, przypomnienia; widok osi czasu; „co blokuje”.
- **E16-03 Model 3D w czasie** — podgląd budowy „na dzień X” (fundamenty → mury → dach).
- **E16-04 Dziennik budowy** — zdjęcia, notatki, decyzje, z datą i etapem.
  _Gotowe, gdy:_ pełny proces dla domu ze wzorca z datami i statusami; podgląd 3D per etap.

## Etap 17 — Kosztorys i budżet (agent: `kosztorysant`)

- **E17-01 Przedmiar z modelu** — m² ścian, m³ betonu fundamentów, m² dachu, liczba okien,
  m² podłóg (z etapów 13, 15); jednostki całkowite (mm², mm³ → wyświetlanie w m², m³).
- **E17-02 Kosztorys uproszczony** — ceny jednostkowe z bazy (wersjonowanej jak reguły:
  źródło, data, region), robocizna vs materiał, wariant tańszy/droższy.
- **E17-03 Budżet vs wydatki** — wpisywanie faktur/paragonów per etap, odchylenia, „gdzie
  zaoszczędziłem”, wykres.
- **E17-04 Plusy i minusy wariantów** — porównanie np. bloczek vs cegła, dachówka vs blacha
  (koszt, czas, trwałość) z podanym źródłem.
  _Gotowe, gdy:_ kosztorys domu ze wzorca zgodny z ręcznym wyliczeniem przedmiaru; ceny z datą.

## Etap 18 — Ceny i porównywarka (agent: `inzynier-serwera`, `kosztorysant`)

Uczciwie: sklepy nie dają publicznych API, a automatyczne pobieranie stron może naruszać
regulaminy. Plan: (1) ceny wpisywane i udostępniane przez użytkowników, (2) programy
partnerskie / feedy produktowe tam, gdzie są (umowa), (3) linki „sprawdź w sklepie”.

- **E18-01 Baza cen z historią** — cena, sklep, data, źródło, region.
- **E18-02 Porównanie i lista zakupów** — lista materiałów z przedmiaru → koszyk w kilku sklepach.
- **E18-03 Partnerzy** — feedy cen (po umowie). _Gotowe, gdy:_ ≥ 2 źródła cen z datą dla 50 pozycji.

## Etap 19 — Wiedza i społeczność (agent: `redaktor-poradnikow`)

- **E19-01 Poradnik per etap** — krótko i po ludzku: co, po co, ile trwa, ile kosztuje, częste
  błędy, plusy/minusy, pytania do wykonawcy. Każdy tekst z **źródłami (linki)** — nie kopiujemy
  treści z forów; streszczamy własnymi słowami i linkujemy (prawo autorskie).
- **E19-02 Słownik budowlany** — pojęcia w tooltipach (SSO, SSZ, NMT, MPZP…).
- **E19-03 Doświadczenia użytkowników** — anonimowe wpisy „ile mnie to kosztowało”, moderacja.
  _Gotowe, gdy:_ każdy etap z E16 ma poradnik z ≥ 3 źródłami i sekcją plusy/minusy.

## Etap 20 — Telefon i tablet (agent: `inzynier-mobilny`)

- **E20-01 Interfejs dotykowy pełny** — tablet jako główne urządzenie na budowie.
- **E20-02 Aplikacja (Capacitor)** — Android/iOS z tej samej bazy kodu, aparat do dziennika budowy.
  _Gotowe, gdy:_ aplikacja w sklepach (konta deweloperskie właściciela).

---

## Agenci

Istniejący (bez zmian): `architekt`, `inzynier-geometrii`, `inzynier-widoku-2d`,
`inzynier-3d`, `inzynier-interfejsu`, `inzynier-regul`, `inzynier-serwera`,
`straznik-przepisow`, `tester`, `recenzent`.

Nowi (pliki w `.claude/agents/`):

| Agent                 | Obszar                                                         | Katalogi                                       |
| --------------------- | -------------------------------------------------------------- | ---------------------------------------------- |
| `grafik-3d`           | materiały PBR, światło, postprocessing, LOD, wydajność grafiki | `src/scena3d/grafika/`, `public/tekstury/`     |
| `inzynier-gis`        | geoportal: WMTS, NMT, KIMPZP, układy współrzędnych             | `src/gis/`, `api/_gis/`                        |
| `inzynier-backendu`   | konta, baza, synchronizacja, RODO                              | `src/konta/`, `api/_konta/`, `supabase/`       |
| `inzynier-wnetrz`     | kondygnacje, pomieszczenia, schody, meble, gotowce             | `src/wnetrza/`, `dane/meble/`, `dane/gotowce/` |
| `projektant-ux`       | przepływy, asystent (scenariusze), prostota dla laika          | `src/asystent/`, `dane/scenariusze/`           |
| `kierownik-budowy`    | proces budowy A–Z, harmonogram, dziennik                       | `src/budowa/`, `dane/budowa/`                  |
| `kosztorysant`        | przedmiar, ceny, budżet, warianty                              | `src/koszty/`, `dane/ceny/`                    |
| `redaktor-poradnikow` | poradniki, słownik, źródła, plusy/minusy                       | `dane/poradniki/`                              |
| `inzynier-mobilny`    | Capacitor, natywne funkcje (etap 20)                           | `mobile/`                                      |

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

| Decyzja / akcja                                                                       | Blokuje                                                              | Rekomendacja     |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ---------------- |
| Backend kont: Supabase (darmowy plan, UE)                                             | 10, 12 (AI), 18, 19-03                                               | Supabase         |
| Odblokować domeny GUGiK (`uldk`, `mapy.geoportal.gov.pl`, `integracja.gugik.gov.pl`)  | 11, E4 na żywo                                                       | tak              |
| Odblokować `ambientcg.com`, `polyhaven.com`, `dl.polyhaven.org` (tekstury i HDRI CC0) | E9-09, HDRI w E9-02 (bez tego: niebo proceduralne jako źródło odbić) | tak              |
| Klucz API Claude (serwer, limit kosztów)                                              | 12-02                                                                | po etapie 12-01  |
| Model biznesowy cen (partnerzy sklepów)                                               | 18-03                                                                | później          |
| Konta deweloperskie Google Play / App Store                                           | 20-02                                                                | na końcu         |
| Prawnik: regulamin, prywatność, treści z forów                                        | publikację, 19                                                       | przed publikacją |

## Szacunek

Każdy etap 9–19 to 3–5 zadań; przy obecnym tempie (zadanie ≈ 1 sesja agentów + recenzja)
etap ≈ 1–2 dni pracy agentów. Najszybsza ścieżka do „wow” dla właściciela: **9 (grafika) →
13 (piętra i pokoje) → 15 (meble)** — wszystko bez zewnętrznych zależności.
