# Planer Działki — plan realizacji

Plan zadań dla etapów 0–7 na podstawie [specyfikacji i roadmapy](SPECYFIKACJA-I-ROADMAPA.md). Każde zadanie ma właściciela (agenta), zakres i kryteria ukończenia. Etap kończy się **bramką** — działającą, opublikowaną wersją. Nie zaczynamy kolejnego etapu, dopóki bramka nie jest spełniona.

## Jak czytać ten plan

- **ID** — `E<etap>-<nr>`, np. `E2-04`. Używamy go w commitach i w dzienniku (`docs/DZIENNIK.md`).
- **Agent** — kto implementuje. Testy pisze zawsze `tester`, recenzję robi zawsze `recenzent` — budujący nie ocenia własnej pracy.
- **Zależy od** — zadania, które muszą być ukończone wcześniej.
- **Gotowe, gdy** — sprawdzalne kryteria. Zadanie bez spełnionych kryteriów nie jest ukończone, nawet jeśli kod „działa”.

## Cykl każdego zadania

1. `architekt` — krótki plan w opisie zadania: pliki, typy, decyzje, ryzyka.
2. Agent-właściciel — implementacja tylko w swoich katalogach.
3. `tester` — testy jednostkowe i/lub e2e według kryteriów „Gotowe, gdy”.
4. Agent-właściciel — poprawki do zielonych testów.
5. `recenzent` — precyzja (mm, brak floatów w danych), granice warstw, bezpieczeństwo, zgodność z zasadami.
6. Wpis w `docs/DZIENNIK.md` (ID, data, co zrobiono, decyzje).
7. Commit z ID zadania w tytule.

## Zasady obowiązujące we wszystkich etapach

- Dane projektu: **liczby całkowite w milimetrach**. Metry tylko w interfejsie i w scenie 3D.
- Każda zmiana projektu to **operacja** w historii; widoki tylko czytają projekt i wysyłają operacje.
- `src/geometria` i `src/reguly` **nie importują** React ani Three.js.
- Przepisy to **dane** w `reguly/` z paragrafem, datą wersji aktu i polami „obowiązuje od/do” — nigdy liczby na sztywno w kodzie.
- Progi z omówień prasowych są tylko spisem — do pliku reguł wpisujemy wartość **według tekstu jednolitego z Dziennika Ustaw**, z cytatem.
- Klucze API tylko w zmiennych środowiskowych serwera, nigdy w kodzie klienta ani w repozytorium.

## Przegląd etapów

| Etap | Nazwa                               | Bramka (publikacja)                                                              | Zadań |
| ---- | ----------------------------------- | -------------------------------------------------------------------------------- | ----- |
| 0    | Fundamenty                          | Pusta aplikacja w internecie, CI zielone, model danych z testami                 | 8     |
| 1    | Działka i widok 2D                  | Działka demo w 2D z wymiarami, edycja wierzchołków liczbowo                      | 8     |
| 2    | Obiekty i edytor                    | Dom ze ścianami i otworami, wiata, garaż; wpisywanie odległości; zapis/odczyt    | 10    |
| 3    | Scena 3D i spacer                   | Podgląd 3D i spacer z kolizjami, 30 kl./s na telefonie                           | 7     |
| 4    | Reguły, ULDK, procedury             | Import działki z ULDK, strefy i ostrzeżenia z podstawą prawną, kreator procedury | 10    |
| 5    | Eksport i publikacja                | PDF w skali, PWA offline, strona produktu, analityka                             | 6     |
| 6    | Doradca AI i aktualizacja przepisów | Rozmowa z doradcą z cytatami (ELI), automat zmian przepisów                      | 8     |
| 7    | Katalog firm i projektów            | „Przymierz dom do działki”, zapytania, abonamenty                                | 8     |

---

## Etap 0 — Fundamenty

Cel: szkielet, narzędzia i rdzeń danych, na którym stoi wszystko inne.

### E0-01 Szkielet aplikacji

- **Agent:** inzynier-interfejsu
- **Zakres:** Vite + React + TypeScript (strict), Tailwind, struktura katalogów: `src/app`, `src/ui`, `src/projekt`, `src/geometria`, `src/zapis`, `src/wspolne`, `src/reguly`, `src/widok2d`, `src/scena3d`, `src/doradca`, `src/katalog`, `api/`, `reguly/`, `tests/`.
- **Gotowe, gdy:** `npm run dev` i `npm run build` działają; ESLint i Prettier skonfigurowane; reguła ESLint blokuje import `react`/`three` w `src/geometria` i `src/reguly`.

### E0-02 Narzędzia testowe

- **Agent:** tester
- **Zależy od:** E0-01
- **Zakres:** Vitest (jednostkowe), Playwright (e2e, profil desktop i telefon), katalog `tests/wzorcowe/` na projekty wzorcowe.
- **Gotowe, gdy:** `npm test` i `npm run e2e` przechodzą na przykładowym teście; raport pokrycia generuje się lokalnie.

### E0-03 CI i podgląd wdrożeń

- **Agent:** inzynier-serwera
- **Zależy od:** E0-02
- **Zakres:** GitHub Actions: lint, typecheck, testy, build przy każdym pushu i PR. Wdrożenie podglądowe (Vercel lub Netlify) dla każdego PR, produkcja z `main`.
- **Gotowe, gdy:** PR z błędem typów jest czerwony; scalony PR jest dostępny pod publicznym adresem aplikacji (kod pozostaje prywatny).

### E0-04 Typy jednostek i konwersje

- **Agent:** inzynier-geometrii
- **Zakres:** `src/wspolne/jednostki.ts`: typ `Mm` (liczba całkowita), konwersje `mmNaM`, `mNaMm` z zaokrągleniem do 1 mm, formatowanie „4,00 m” po polsku, parsowanie wpisów „4,00”, „4.00”, „400 cm”, „4000 mm”.
- **Gotowe, gdy:** `mNaMm(0.1) + mNaMm(0.2) === mNaMm(0.3)`; parsowanie odrzuca wartości niecałkowite po konwersji na mm z czytelnym błędem; 100% pokrycia testami.

### E0-05 Schemat projektu (Zod)

- **Agent:** inzynier-geometrii
- **Zależy od:** E0-04
- **Zakres:** `src/projekt/schemat.ts` według modelu danych ze specyfikacji: `schemaVersion`, `units: "mm"`, `site`, `objects` (house z `walls[].openings[]`, `roof`), `history`. Wszystkie wymiary jako `z.number().int()`.
- **Gotowe, gdy:** projekt demo z dokumentacji przechodzi walidację; projekt z wartością `20.8` zamiast `20800` jest odrzucany z wskazaniem ścieżki pola.

### E0-06 Operacje i historia (cofnij/ponów)

- **Agent:** inzynier-geometrii
- **Zależy od:** E0-05
- **Zakres:** `src/projekt/operacje.ts`: operacje jako dane (`move`, `rotate`, `resize`, `addObject`, `removeObject`, `setVertex`, `setOpening`, `removeOpening`, `setRoof`), funkcja `zastosuj(projekt, op)` na Immer, walidacja każdej operacji Zod. Magazyn Zustand z `wykonaj`, `cofnij`, `ponow`.
- **Gotowe, gdy:** 100 losowych operacji + 100 cofnięć daje projekt identyczny z wyjściowym (test własności); niepoprawna operacja nie zmienia stanu i zwraca błąd.

### E0-07 Zapis, odczyt i migracje

- **Agent:** inzynier-geometrii
- **Zależy od:** E0-05
- **Zakres:** `src/zapis/`: eksport/import pliku `.planer.json`, autozapis w IndexedDB, rejestr migracji `schemaVersion n → n+1`.
- **Gotowe, gdy:** zapis → odczyt daje identyczny projekt (porównanie głębokie); test migracji z fikcyjnej wersji 0 przechodzi; uszkodzony plik daje komunikat zamiast awarii.

### E0-08 Dziennik, szablon zadań i reguły repozytorium

- **Agent:** architekt
- **Zakres:** `docs/DZIENNIK.md`, `docs/DECYZJE.md` (ADR: mm, 2D jako główny widok, warstwy), szablon zgłoszenia zadania, ochrona gałęzi `main` (wymagane zielone CI).
- **Gotowe, gdy:** pierwsze wpisy ADR istnieją; bezpośredni push do `main` jest zablokowany.

**Bramka etapu 0:** pusta aplikacja pod publicznym adresem, CI zielone, testy modelu danych, operacji i zapisu przechodzą.

---

## Etap 1 — Działka i widok 2D

Cel: precyzyjny rzut z góry — podstawa pracy „co do centymetra”.

### E1-01 Geometria 2D — podstawy

- **Agent:** inzynier-geometrii
- **Zakres:** `src/geometria/`: pole wielokąta, obwód, orientacja, odległość punkt–odcinek, odcinek–odcinek, wielokąt–wielokąt, zawieranie, przecięcia. Wyniki w mm jako liczby rzeczywiste; zaokrąglenie dopiero przy wyświetlaniu lub zapisie (ADR-009).
- **Gotowe, gdy:** pole działki demo 20800 × 48100 = 1 000,48 m²; testy przypadków brzegowych (punkt na krawędzi, wielokąt wklęsły, wierzchołki współliniowe).

### E1-02 Bufory i strefy

- **Agent:** inzynier-geometrii
- **Zależy od:** E1-01
- **Zakres:** bufor wewnętrzny granicy (np. strefa 3 m / 4 m) i bufor wokół obiektu, na bibliotece clipper2 (lub turf) z obsługą działek wklęsłych.
- **Gotowe, gdy:** bufor 4000 mm działki prostokątnej daje prostokąt 12800 × 40100; działka w kształcie „L” daje poprawny wielokąt (test wzorcowy).

### E1-03 Działka demo z północą i drogą

- **Agent:** inzynier-geometrii
- **Zależy od:** E0-05
- **Zakres:** projekt demo 20,8 × 48,1 m z polami `north` i `road.edge`; nazwy granic (N/E/S/W lub „od drogi”, „od sąsiada”).
- **Gotowe, gdy:** demo ładuje się przy pierwszym uruchomieniu i przechodzi walidację schematu.

### E1-04 Widok 2D — rzut działki

- **Agent:** inzynier-widoku-2d
- **Zależy od:** E1-03
- **Zakres:** `src/widok2d/`: rzut w SVG, przesuwanie i zoom (mysz, gest dwoma palcami), siatka skalowana do zoomu, strzałka północy, oznaczenie drogi, podziałka liniowa.
- **Gotowe, gdy:** zoom od całej działki do 1 cm na ekranie bez utraty ostrości; działa na telefonie (e2e w profilu mobilnym).

### E1-05 Linie wymiarowe granic

- **Agent:** inzynier-widoku-2d
- **Zależy od:** E1-04
- **Zakres:** wymiary boków działki („20,80 m”), kąty w narożnikach, pole działki w panelu.
- **Gotowe, gdy:** każdy bok ma wymiar z dokładnością 0,01 m; tekst nie nachodzi na linie przy żadnym zoomie (test wizualny Playwright).

### E1-06 Edycja wierzchołków liczbowo

- **Agent:** inzynier-interfejsu
- **Zależy od:** E1-05, E0-06
- **Zakres:** panel działki: lista wierzchołków, edycja długości boku i kąta, dodawanie/usuwanie wierzchołka; każda zmiana jako operacja `setVertex`.
- **Gotowe, gdy:** zmiana boku z 20,80 na 21,00 m daje dokładnie 21000 mm w JSON; cofnij przywraca 20800.

### E1-07 Rysowanie działki ręcznie

- **Agent:** inzynier-widoku-2d
- **Zależy od:** E1-06
- **Zakres:** tryb „narysuj granicę”: klikanie narożników z przyciąganiem do 5 cm (Shift: 1 cm), wpisywanie długości kolejnego boku z klawiatury. Zawsze dostępne jako zapas, gdy ULDK nie działa.
- **Gotowe, gdy:** narysowanie prostokąta 15,00 × 30,00 m z klawiatury daje dokładne wartości w mm.

### E1-08 Układ aplikacji 2D + panel

- **Agent:** inzynier-interfejsu
- **Zależy od:** E1-04
- **Zakres:** główny układ: rzut 2D, panel właściwości, pasek narzędzi, miejsce na podgląd 3D; wersja na telefon (panel jako arkusz od dołu).
- **Gotowe, gdy:** układ działa od 360 px szerokości bez poziomego przewijania; nawigacja klawiaturą po panelu.

**Bramka etapu 1:** opublikowana aplikacja z działką demo w 2D, wymiarami boków i polem; edycja liczbowa i ręczne rysowanie granicy działają i przechodzą testy precyzji.

---

## Etap 2 — Obiekty i edytor

Cel: obiekty z prawdziwym modelem ścian i edycja z dokładnością 1 cm (dawne etapy 2 i 4 połączone).

### E2-01 Dom z modelem ścian

- **Agent:** inzynier-geometrii
- **Zakres:** obiekt `house`: obrys (prostokąt, potem wielokąt), wysokość, ściany wyliczane z obrysu z identyfikatorami, lista otworów na ścianie (`kind`, `at`, `width`, `height`, `sill`).
- **Gotowe, gdy:** otwór wychodzący poza ścianę lub nachodzący na inny jest odrzucany przez walidację operacji.

### E2-02 Dach z okapem

- **Agent:** inzynier-geometrii
- **Zależy od:** E2-01
- **Zakres:** `roof`: typ (płaski, jednospadowy, dwuspadowy, czterospadowy), kąt, kierunek kalenicy, wysięg okapu; obrys okapu jako wielokąt; okna dachowe na połaci.
- **Gotowe, gdy:** obrys okapu domu 10 × 10 m z okapem 500 mm ma 11 × 11 m; połać, na której leży okno dachowe, jest wyznaczalna (potrzebne do reguły 4 m).

### E2-03 Pozostałe obiekty

- **Agent:** inzynier-geometrii
- **Zakres:** garaż, budynek gospodarczy, wiata (z flagą „miejsce postojowe”), altana, podjazd, miejsce postojowe, szambo/oczyszczalnia, studnia, ogrodzenie z bramą, taras.
- **Gotowe, gdy:** każdy typ ma schemat Zod, wartości domyślne i powierzchnię zabudowy liczoną przez geometrię.

### E2-04 Rysowanie obiektów w 2D

- **Agent:** inzynier-widoku-2d
- **Zależy od:** E2-01, E2-03
- **Zakres:** obiekty na rzucie: obrys, okap linią przerywaną, otwory na ścianach, symbole (studnia, szambo), etykiety.
- **Gotowe, gdy:** wszystkie typy z E2-03 są widoczne i rozróżnialne; zaznaczenie obiektu podświetla go i otwiera panel.

### E2-05 Przesuwanie i obracanie z przyciąganiem

- **Agent:** inzynier-widoku-2d
- **Zależy od:** E2-04
- **Zakres:** przeciąganie z przyciąganiem do siatki 5 cm (Shift: 1 cm), do krawędzi i narożników innych obiektów i granicy; obrót z przyciąganiem do 1° i do kierunku najbliższej granicy.
- **Gotowe, gdy:** przesunięcie o 1 cm zmienia pozycję w JSON dokładnie o 10 mm; jedno przeciągnięcie = jedna operacja w historii.

### E2-06 Wpisywanie odległości z klawiatury

- **Agent:** inzynier-interfejsu
- **Zależy od:** E2-05
- **Zakres:** dla zaznaczonego obiektu: „odległość od granicy [wybór] = 4,00 m”; edycja pozycji, wymiarów, kąta w panelu; wpis podczas przeciągania (zaczynasz pisać liczbę → pole odległości).
- **Gotowe, gdy:** **test kontrolny:** dom ustawiony na 4,00 m od granicy pokazuje 4,00 m w 2D i w panelu, a po zapisie i wczytaniu w JSON jest 4000 mm.

### E2-07 Linie wymiarowe między obiektami

- **Agent:** inzynier-widoku-2d
- **Zależy od:** E2-05
- **Zakres:** wymiary od zaznaczonego obiektu do najbliższych granic (wszystkie 4 kierunki) i do sąsiednich obiektów, łańcuchy wymiarów, ręczne dodawanie wymiaru między dwoma punktami.
- **Gotowe, gdy:** wymiary aktualizują się na żywo podczas przeciągania (≥ 30 kl./s na desktopie przy 30 obiektach).

### E2-08 Edycja otworów

- **Agent:** inzynier-interfejsu
- **Zależy od:** E2-01, E2-04
- **Zakres:** dodawanie okna/drzwi na wybranej ścianie (kliknięciem w 2D lub z panelu), położenie od narożnika wpisywane liczbowo, szerokość, wysokość, parapet.
- **Gotowe, gdy:** usunięcie ostatniego otworu ze ściany zmienia flagę „ściana z otworami” na `false` (dane gotowe dla reguły 3 m / 4 m).

### E2-09 Biblioteka obiektów i szablony

- **Agent:** inzynier-interfejsu
- **Zależy od:** E2-03
- **Zakres:** paleta obiektów z typowymi wymiarami (dom 10 × 10, garaż 3 × 6, wiata 3 × 5, szambo 10 m³ itd.), kopiowanie i wklejanie, zaznaczanie wielu.
- **Gotowe, gdy:** dodanie obiektu z palety wymaga jednego kliknięcia lub przeciągnięcia; skróty klawiaturowe opisane w pomocy.

### E2-10 Projekty wzorcowe — pierwsza partia

- **Agent:** tester
- **Zależy od:** E2-06
- **Zakres:** 20 projektów wzorcowych w `tests/wzorcowe/` (wąskie działki, działka w „L”, dom przy granicy, wiata z samochodem, szambo + studnia) z oczekiwanymi wymiarami.
- **Gotowe, gdy:** wszystkie wczytują się, przechodzą walidację i test „zapis = odczyt”.

### E2-11 Obrys domu wielokątny

- **Agent:** inzynier-geometrii
- **Zależy od:** E2-01, E2-08
- **Zakres:** obrys domu jako wielokąt (np. „L”); ściany numerowane bokami obrysu (ADR-012); nowa `schemaVersion` z migracją S/E/N/W → 0–3 i plikiem wzorcowym w starym formacie; otwory na ścianach wielokąta.
- **Gotowe, gdy:** dom w kształcie „L” ma 6 ścian z identyfikatorami; projekt z prostokątnym domem w starym formacie wczytuje się z tymi samymi otworami na tych samych ścianach.

**Bramka etapu 2:** opublikowany edytor 2D z domem (ściany, otwory, dach), wiatą i garażem; testy precyzji z sekcji „Testy akceptacyjne” 1 i 2 przechodzą.

---

## Etap 3 — Scena 3D i spacer

Cel: oglądanie i spacer — 3D tylko czyta projekt.

### E3-01 Scena 3D projektu

- **Agent:** inzynier-3d
- **Zakres:** `src/scena3d/`: R3F + drei; teren działki z granicą, konwersja mm → m tylko w warstwie sceny, kamera orbitalna, oświetlenie, cienie.
- **Gotowe, gdy:** zmiana w 2D jest widoczna w 3D w tej samej klatce; scena nie zapisuje niczego do projektu poza operacjami.
- **Decyzje:** ADR-021 (biblioteki, układ osi, teren, kamera, cienie, ładowanie leniwe, hak testowy); w zakresie także przełącznik 2D / 3D (od 1024 px również 2D + 3D) i bryły zastępcze obiektów.

### E3-02 Modele proceduralne budynków

- **Agent:** inzynier-3d
- **Zależy od:** E3-01, E2-02
- **Zakres:** dom ze ścianami i otworami (wycięcia), dach według typu i okapu, okna dachowe; garaż, wiata, altana, ogrodzenie z bramą.
- **Gotowe, gdy:** wymiary w 3D zgadzają się z 2D (test: odczyt bounding boxa w metrach = wymiary w mm / 1000).
- **Decyzje:** ADR-022 (znaczenie `height`, wysokości dachu w `src/projekt/dach.ts`, grubość ścian jako stała sceny, ściany z cięciem ukośnym i otworami przelotowymi, okna dachowe jako wycięcia, słupy, ogrodzenie z zamkniętą bramą, jedna siatka na obiekt); w zakresie także etykiety „Wysokość ścian” / „Wysokość słupów” i „Wysokość całkowita” w panelu. Taras, podjazd, szambo, studnia — nadal bryły zastępcze (E3-03).

### E3-03 Pozostałe obiekty i zieleń

- **Agent:** inzynier-3d
- **Zależy od:** E3-01
- **Zakres:** podjazd, taras, szambo, studnia, proste drzewa i krzewy, samochód na miejscu postojowym.
- **Gotowe, gdy:** każdy typ obiektu ma reprezentację 3D.
- **Decyzje:** ADR-023 (drzewo `tree` i krzew `shrub` jako nowe typy obiektów — schemat 8, migracja 7 → 8 tylko numer; korona = koło `size`, `height` całkowita, pień z `src/projekt/obiekty.ts`; zieleń nie wlicza się do zabudowy; samochód bez pola w danych — na każdym miejscu postojowym i pod wiatą z `parking: true`, gdy się mieści; płyty bez spodu z wierzchami co ≥ 20 mm; koniec brył zastępczych); w zakresie także rysunek zieleni w 2D, paleta i panel (średnica korony, wysokość, rodzaj drzewa).

### E3-04 Spacer z kolizjami

- **Agent:** inzynier-3d
- **Zależy od:** E3-02
- **Zakres:** tryb pieszego (wysokość oczu 1,65 m), sterowanie WASD + mysz i joystick dotykowy na telefonie; kolizje od razu: test prostokątów/wielokątów 2D z `src/geometria` (ściany, ogrodzenie, granica).
- **Gotowe, gdy:** nie da się przejść przez ścianę ani zamkniętą bramę; przez otwór drzwi o szerokości ≥ 0,8 m da się przejść.

### E3-05 Wydajność na telefonie

- **Agent:** inzynier-3d
- **Zależy od:** E3-04
- **Zakres:** instancjonowanie, uproszczone cienie na telefonie, ograniczenie DPR, pomiar klatek w trybie diagnostycznym.
- **Gotowe, gdy:** spacer ≥ 30 kl./s na średnim telefonie z Androidem (pomiar na urządzeniu, wynik w dzienniku).
- **Decyzje:** ADR-025 (własny licznik klatek ciągłych zamiast `StatsGl`, tryb diagnostyczny `?diagnostyka=1` z panelem; instancje zieleni — 4 rodzaje, bez obrotu, obwiednie 3D bez zmian; słupki i słupy bez instancji; cienie statyczne — mapa tylko po zmianie projektu; `PCFShadowMap`, na telefonie cień tylko od budynków i zadaszeń; 5 poziomów jakości z adaptacją DPR i cieni po p95; teren liczony po `site`; procedura pomiaru dla właściciela, w CI pomiar zastępczy z dławieniem CPU bez progu kl./s). Bez pomiaru na urządzeniu zadanie zostaje 🟡 (otwarta sprawa właściciela).

### E3-06 Przełączanie 2D / 3D / podział ekranu

- **Agent:** inzynier-interfejsu
- **Zależy od:** E3-01
- **Zakres:** widok 2D, 3D lub podzielony (podstawowy przełącznik i podział 50/50 są w E3-01, ADR-021 — tu: zmiana proporcji podziału, zapamiętanie wyboru); zaznaczenie wspólne dla obu widoków; na telefonie przełącznik zakładek.
- **Gotowe, gdy:** zaznaczenie obiektu w 3D zaznacza go w 2D i odwrotnie.
- **Decyzje:** ADR-026 (zaznaczenie tylko w `App`, scena dostaje `zaznaczone` i `naZaznacz` — nie operacja; wybór w 3D: `onClick` na grupie modeli, `instanceId` → id, próg kliku 6 px mysz / 10 px dotyk, jeden wskaźnik, Shift jak w 2D, pusta przestrzeń odznacza, w spacerze wyłączone; podświetlenie: zamiana materiału / `instanceColor`, bez zmiany obwiedni; rozdzielacz `role="separator"` 20–80 %, krok 5; preferencje w `localStorage` `planer-dzialki:widok` i `planer-dzialki:podzial`; na telefonie istniejąca grupa „Widok” jako zakładki).

### E3-07 Testy e2e 3D

- **Agent:** tester
- **Zależy od:** E3-04
- **Zakres:** e2e: uruchomienie sceny, proporcje (dom 10 × 10 m), wejście w spacer, kolizja ze ścianą; zrzuty porównawcze.
- **Gotowe, gdy:** testy przechodzą w CI w profilu desktop i mobile.

**Bramka etapu 3:** opublikowany podgląd 3D i spacer z kolizjami; wynik ≥ 30 kl./s na telefonie zapisany w dzienniku.

---

## Etap 4 — Reguły, ULDK i procedury

Cel: polskie wyróżniki — prawdziwa granica z ewidencji i walidacja na żywo z podstawą prawną.

### E4-01 Proxy ULDK

- **Agent:** inzynier-serwera
- **Zakres:** funkcja serverless `api/uldk`: `GetParcelById`, `GetParcelByIdOrNr`, `GetParcelByXY`; walidacja wejścia, limit zapytań, pamięć podręczna pobranych działek, czytelne błędy przy niedostępności usługi.
- **Gotowe, gdy:** zapytanie o identyfikator działki zwraca geometrię w EPSG:2180; przy błędzie GUGiK aplikacja proponuje ręczne rysowanie.

### E4-02 Import granicy do projektu

- **Agent:** inzynier-geometrii
- **Zależy od:** E4-01
- **Zakres:** parsowanie WKT, przeliczenie na mm, punkt zerowy z pierwszego narożnika (`origin2180`), uporządkowanie wierzchołków, uproszczenie punktów współliniowych.
- **Gotowe, gdy:** działka z ULDK ma pole zgodne z ewidencją (różnica < 0,5%) na 10 działkach testowych z różnych gmin.

### E4-03 Interfejs „znajdź działkę”

- **Agent:** inzynier-interfejsu
- **Zależy od:** E4-01
- **Zakres:** formularz: numer działki + obręb/miejscowość lub pełny identyfikator; podpowiedzi formatu; podgląd kształtu przed importem.
- **Gotowe, gdy:** import nadpisuje granicę jedną operacją (cofnij przywraca poprzednią).

### E4-04 Format pliku reguł

- **Agent:** inzynier-regul
- **Zakres:** `reguly/` jako dane: identyfikator, akt (Dz.U. rok/poz.), paragraf/ustęp/punkt, cytat, próg w mm, „obowiązuje od/do”, wersja zestawu; schemat Zod; zestaw `WT-2024`; nadpisania per projekt (MPZP/WZ).
- **Gotowe, gdy:** każdy próg ma źródło i datę; reguła bez cytatu nie przechodzi walidacji; wersja zestawu i „stan prawny na” są dostępne dla interfejsu.

### E4-05 Silnik reguł — odległości od granicy (WT § 12)

- **Agent:** inzynier-regul
- **Zależy od:** E4-04, E1-02, E2-08
- **Zakres:** reguły: ściana z otworami (4 m), ściana bez otworów (3 m), wyjątek dla ściany nierównoległej (od 2024 r.), okno dachowe (4 m), okap/gzyms (1,5 m), garaż/budynek gospodarczy przy granicy — **wartości według tekstu jednolitego**, w tym limit garażu do weryfikacji (6,5 × 3 m czy 7 × 3,5 m). Wynik: spełnia / nie spełnia / wymaga sprawdzenia, z odległością i podstawą prawną.
- **Gotowe, gdy:** **test akceptacyjny:** ściana z oknem na 3,50 m od granicy daje błąd z paragrafem; po usunięciu okna — zgodność.

### E4-06 Silnik reguł — pozostałe odległości

- **Agent:** inzynier-regul
- **Zależy od:** E4-05
- **Zakres:** miejsca postojowe (WT § 19), szambo (§ 36), studnia (§ 31), las (§ 271–273, warstwa wpisywana ręcznie), dojazd (§ 14 — szerokość).
- **Gotowe, gdy:** **test akceptacyjny:** wiata z samochodem bliżej niż 3 m od granicy daje ostrzeżenie; szambo bliżej niż 15 m od studni daje błąd.

### E4-07 Strefy i komunikaty w edytorze

- **Agent:** inzynier-widoku-2d
- **Zależy od:** E4-05
- **Zakres:** czerwone pasy stref zakazu przy granicy, podświetlenie naruszającej krawędzi, lista komunikatów w panelu z paragrafem, przeliczanie na żywo podczas przeciągania; wersja reguł i zastrzeżenie „pomoc, nie opinia projektanta” zawsze widoczne.
- **Gotowe, gdy:** komunikat typu „Ściana z oknem 3,52 m od granicy — wymagane 4 m (WT § 12 …)” pojawia się w trakcie przeciągania bez spadku poniżej 30 kl./s.

### E4-08 Nadpisania z MPZP/WZ i wskaźniki

- **Agent:** inzynier-regul
- **Zależy od:** E4-04
- **Zakres:** formularz wartości z wypisu MPZP/WZ (linie zabudowy, powierzchnia biologicznie czynna, intensywność, powierzchnia zabudowy, wysokość, kąt dachu); automatyczne wyliczenie wskaźników z projektu i porównanie.
- **Gotowe, gdy:** wskaźniki projektu wzorcowego zgadzają się z ręcznym wyliczeniem; nadpisanie progu działa tylko w danym projekcie.

### E4-09 Kreator procedury i lista kontrolna

- **Agent:** inzynier-regul
- **Zależy od:** E4-04, E2-03
- **Zakres:** dla każdego obiektu: bez formalności / zgłoszenie / pozwolenie (Prawo budowlane art. 29 — według tekstu jednolitego), licznik obiektów na powierzchnię działki; lista kontrolna „od działki do odbioru” z postępem.
- **Gotowe, gdy:** każdy wynik kreatora ma podstawę prawną i datę wersji; obiekt bez wybranej procedury ma ostrzeżenie.

### E4-10 Projekty wzorcowe reguł

- **Agent:** tester
- **Zależy od:** E4-06, E4-09
- **Zakres:** rozbudowa do ok. 50 projektów wzorcowych z oczekiwanymi wynikami reguł; raport „ile wyników zmienia nowa wersja reguł”.
- **Gotowe, gdy:** raport działa w CI i jest gotowy do użycia w E6-06.

**Bramka etapu 4:** opublikowany import z ULDK, strefy i komunikaty z podstawą prawną, kreator procedury; testy akceptacyjne 3–5 przechodzą; wartości progów zweryfikowane z tekstem jednolitym (lista weryfikacji w dzienniku).

---

## Etap 5 — Eksport i publikacja

Cel: wydruk dla architekta, praca offline i wejście na rynek — zbieranie ruchu przed katalogiem.

### E5-01 Eksport PDF w skali

- **Agent:** inzynier-widoku-2d
- **Zakres:** rzut w skali 1:100 / 1:200 na A4/A3 z wymiarami, tabelką (działka, data, wersja reguł), podziałką, północą i zastrzeżeniem.
- **Gotowe, gdy:** **test akceptacyjny:** odcinek 10 m mierzy na wydruku 10 cm (1:100).

### E5-02 Raport zgodności

- **Agent:** inzynier-regul
- **Zależy od:** E5-01
- **Zakres:** strona raportu w PDF: lista reguł z wynikami, podstawą prawną, stanem prawnym na dzień, wskaźnikami MPZP i listą kontrolną.
- **Gotowe, gdy:** raport generuje się dla wszystkich projektów wzorcowych bez błędów.

### E5-03 PWA i tryb offline

- **Agent:** inzynier-interfejsu
- **Zakres:** manifest, service worker, instalacja na telefonie; edycja i zapis offline (bez ULDK i doradcy).
- **Gotowe, gdy:** aplikacja otwiera się i zapisuje projekt bez sieci (e2e w trybie offline).

### E5-04 Strona produktu i SEO

- **Agent:** inzynier-interfejsu
- **Zakres:** strona główna „Planer Działki” po polsku, opis funkcji, zastrzeżenia, polityka prywatności, regulamin (szablon od prawnika), metadane i mapa strony.
- **Gotowe, gdy:** Lighthouse ≥ 90 w SEO i dostępności.

### E5-05 Analityka bez śledzenia

- **Agent:** inzynier-serwera
- **Zakres:** analityka zgodna z RODO bez ciasteczek śledzących (liczba projektów, importów ULDK, eksportów PDF); przycisk „Zgłoś błąd w przepisie”.
- **Gotowe, gdy:** panel pokazuje liczby z ostatnich 30 dni; zgłoszenie błędu trafia do repozytorium jako issue.

### E5-06 Test akceptacyjny całości

- **Agent:** tester
- **Zakres:** pełna lista testów akceptacyjnych ze specyfikacji na wersji produkcyjnej; scenariusz „od numeru działki do PDF”.
- **Gotowe, gdy:** wszystkie 7 testów akceptacyjnych odhaczone z datą w dzienniku.

**Bramka etapu 5:** publiczna wersja 1.0 planera; mierzymy ruch użytkowników.

---

## Etap 6 — Doradca AI i aktualizacja przepisów

Cel: rozmowa z doradcą na podstawie oficjalnych tekstów i półautomatyczna aktualizacja reguł.

### E6-01 Pobieranie tekstów z ELI API

- **Agent:** inzynier-serwera
- **Zakres:** pobieranie aktów z ELI API Sejmu (Prawo budowlane, WT, ustawa o planowaniu, ppoż., ochrona gruntów), podział na paragrafy/punkty z metadanymi (akt, wersja, status obowiązywania).
- **Gotowe, gdy:** baza zawiera obserwowane akty z poprawnym podziałem; każdy fragment ma link do Dziennika Ustaw.

### E6-02 Wyszukiwanie fragmentów (RAG)

- **Agent:** inzynier-serwera
- **Zależy od:** E6-01
- **Zakres:** indeks wyszukiwania (pełnotekstowy + wektorowy) po fragmentach; filtrowanie po wersji aktu i dacie.
- **Gotowe, gdy:** na zestaw 30 pytań testowych właściwy paragraf jest w pierwszych 5 wynikach w ≥ 90% przypadków.

### E6-03 Doradca — rozmowa

- **Agent:** inzynier-serwera
- **Zależy od:** E6-02
- **Zakres:** `api/doradca` + `src/doradca`: odpowiedź modelu Claude tylko z wyszukanych fragmentów, zawsze z cytatem, datą wersji i linkiem; kontekst aktualnego projektu (wymiary, wyniki reguł); przy niepewności — „wymaga sprawdzenia w starostwie lub u projektanta”; zakończenie wskazaniem, kto wydaje wiążącą decyzję.
- **Gotowe, gdy:** każda odpowiedź w 30 pytaniach testowych ma źródło; pytanie spoza zakresu nie dostaje wymyślonej odpowiedzi.

### E6-04 Interfejs doradcy

- **Agent:** inzynier-interfejsu
- **Zależy od:** E6-03
- **Zakres:** panel rozmowy, przyciski „zapytaj o ten obiekt”, wyświetlanie cytatów z linkami, limit zapytań.
- **Gotowe, gdy:** działa na telefonie; cytat otwiera tekst aktu.

### E6-05 AI proponuje warianty, reguły weryfikują

- **Agent:** inzynier-serwera
- **Zależy od:** E6-03, E4-06
- **Zakres:** AI zwraca listę operacji (walidowanych Zod), aplikacja pokazuje warianty z wynikami silnika reguł; wariant niezgodny z regułami jest oznaczony.
- **Gotowe, gdy:** żadna operacja AI nie zmienia projektu bez akceptacji użytkownika; niepoprawne operacje są odrzucane.

### E6-06 Strażnik przepisów — wykrywanie zmian

- **Agent:** straznik-przepisow
- **Zależy od:** E6-01, E4-10
- **Zakres:** zaplanowane zadanie (GitHub Actions, raz dziennie): `/eli/changes/acts?since=…` dla obserwowanych aktów oraz projekty z RCL; przy zmianie — propozycja reguły w `reguly/propozycje/` jako PR z raportem „zmieni wynik w X z N projektów wzorcowych”.
- **Gotowe, gdy:** symulowana zmiana progu tworzy PR z podsumowaniem; reguły produkcyjne nie zmieniają się bez zatwierdzenia.

### E6-07 Zatwierdzanie jednym kliknięciem i wycofanie

- **Agent:** inzynier-serwera
- **Zależy od:** E6-06
- **Zakres:** powiadomienie (e-mail lub push) z podsumowaniem i przyciskiem „Zatwierdź”; włączenie nowej wersji w dniu wejścia w życie; wycofanie do poprzedniej wersji; baner „planowana zmiana przepisów”.
- **Gotowe, gdy:** zatwierdzenie scala PR, a wycofanie przywraca poprzednią wersję w < 1 min; projekt złożony wcześniej może zostać przy starych przepisach.

### E6-08 Projekty wzorcowe — pełny zestaw

- **Agent:** tester
- **Zależy od:** E6-06
- **Zakres:** rozbudowa do ok. 200 projektów wzorcowych; testy odpowiedzi doradcy (zestaw pytań z oczekiwanymi źródłami).
- **Gotowe, gdy:** raport zmian działa na 200 projektach w CI w < 5 min.

**Bramka etapu 6:** opublikowany doradca z cytatami; strażnik przepisów działa codziennie; przegląd reguł przez architekta lub inżyniera zaplanowany kwartalnie.

---

## Etap 7 — Katalog firm i projektów

Cel: „przymierz dom do swojej działki”. Start dopiero przy stałym ruchu użytkowników. Przed pierwszą fakturą: działalność gospodarcza i konsultacja z prawnikiem (regulaminy, RODO, opinie).

### E7-01 Konta i role

- **Agent:** inzynier-serwera
- **Zakres:** logowanie użytkowników i firm, role (użytkownik, firma, administrator), baza danych dla katalogu; projekty użytkownika nadal działają bez konta.
- **Gotowe, gdy:** firma widzi tylko swoje projekty i zapytania (testy uprawnień).

### E7-02 Weryfikacja firm po NIP

- **Agent:** inzynier-serwera
- **Zależy od:** E7-01
- **Zakres:** automatyczne sprawdzenie w CEIDG, KRS i białej liście VAT; status „zweryfikowana”.
- **Gotowe, gdy:** firma z nieistniejącym NIP nie może opublikować projektu.

### E7-03 Dodawanie projektu — forma prosta

- **Agent:** inzynier-serwera (formularz w interfejsie: inzynier-interfejsu)
- **Zależy od:** E7-01
- **Zakres:** formularz: obrys, wymiary, wysokość, dach, okna, cena orientacyjna; model 3D budowany proceduralnie; oświadczenie o prawach do projektu.
- **Gotowe, gdy:** projekt z formularza stawia się na działce użytkownika jako obiekt `house` z pełnym modelem ścian.

### E7-04 Model GLB — forma pełna (pakiet Pro)

- **Agent:** inzynier-3d
- **Zależy od:** E7-03
- **Zakres:** wgrywanie GLB, walidacja rozmiaru i skali, obrys do reguł nadal z formularza.
- **Gotowe, gdy:** model GLB i obrys mają zgodne wymiary (tolerancja 1 cm), inaczej publikacja jest blokowana.

### E7-05 „Pasuje do mojej działki”

- **Agent:** inzynier-regul
- **Zależy od:** E7-03, E4-06
- **Zakres:** filtr katalogu: czy projekt mieści się na działce użytkownika i spełnia odległości (z zapasem w metrach).
- **Gotowe, gdy:** wynik filtra zgadza się z silnikiem reguł dla projektów wzorcowych.

### E7-06 Zapytania do firm

- **Agent:** inzynier-serwera
- **Zależy od:** E7-05
- **Zakres:** zapytanie z gminą, wymiarami działki, wybranym projektem, wynikami reguł i kontaktem — tylko za wyraźną zgodą (zapis zgody w historii); skrzynka zapytań firmy, eksport (Pro).
- **Gotowe, gdy:** bez zaznaczonej zgody zapytanie nie wychodzi; firma nie widzi danych bez zgody.

### E7-07 Opinie i ranking

- **Agent:** inzynier-serwera
- **Zależy od:** E7-06
- **Zakres:** opinię dodaje tylko użytkownik, który wysłał zapytanie („zweryfikowane zapytaniem”); opis zasad kolejności wyników; etykieta „promowane” z pakietu.
- **Gotowe, gdy:** nie da się dodać opinii bez zapytania; wyróżnione wyniki zawsze mają etykietę.

### E7-08 Abonamenty i płatności

- **Agent:** inzynier-serwera
- **Zależy od:** E7-01
- **Zakres:** pakiety Wizytówka / Standard / Pro (ceny jako konfiguracja — hipoteza do weryfikacji), Stripe lub Przelewy24, faktury, limity pakietów; prowizja od licencji projektu.
- **Gotowe, gdy:** zmiana pakietu zmienia limity od razu; płatności testowe przechodzą w trybie sandbox.

**Bramka etapu 7:** katalog z pierwszymi 10–20 firmami z jednego regionu (3 miesiące za darmo), regulaminy po konsultacji prawnej, płatności włączone dopiero po pokazaniu firmom liczby zapytań.

---

## Etap 8 — Tryb osobisty właściciela (dopisany 2026-11-01)

Cel: właściciel planuje działkę i wnętrze domu dla siebie, zanim planer wyjdzie na świat.
Zadania dopisane na polecenie właściciela (poza kolejnością etapów; publikacja publiczna —
na końcu).

### E8-01 Ściany działowe (wnętrze domu)

- **Agent:** inzynier-geometrii (+ widok 2D, scena 3D)
- **Zakres:** typ obiektu `partition` (łamana, grubość, wysokość, przerwy na drzwi), schemat 12 z migracją; rysunek 2D, model 3D, przeszkody w spacerze, panel.
- **Gotowe, gdy:** ściana działowa dodana z palety jest widoczna na rzucie, w 3D i blokuje spacer (drzwi przechodnie).

### E8-02 Podkład obrazu i zdjęcie domu

- **Agent:** inzynier-interfejsu (+ widok 2D, scena 3D)
- **Zakres:** obraz rzutu wnętrza pod rzutem 2D i na podłodze w 3D (kalibracja skali dwoma punktami, przezroczystość, obrót); zdjęcie elewacji jako tablica w 3D przy ścianie budynku; przechowywanie lokalnie w przeglądarce (poza plikiem projektu).
- **Gotowe, gdy:** wczytany obraz po kalibracji pokrywa się wymiarami z rzutem; widoczny w 2D i 3D.

### E8-03 Wdrożenie osobiste na Netlify

- **Agent:** prowadzący
- **Zakres:** `netlify.toml` (build Vite, `dist`, Node 22, bez publicznych map źródeł, nagłówki cache dla service workera i zasobów); funkcje `api/` nie działają na Netlify (format Vercela) — świadomie.
- **Gotowe, gdy:** właściciel podłączył repozytorium na Netlify i aplikacja działa pod adresem Netlify.

## Do weryfikacji przed wdrożeniem reguł

- Limit garażu/budynku gospodarczego przy granicy: 6,5 × 3 m czy 7 × 3,5 m — według tekstu jednolitego WT.
- Wyjątek 3–4 m dla ścian nierównoległych (Dz.U. 2024 poz. 726) — dokładne brzmienie.
- Progi z art. 29 Prawa budowlanego (dom do 70 m², garaż, wiata, altana) — według aktualnego tekstu jednolitego.
- Okres przejściowy nowych WT (ustawa z 31.07.2026) — które projekty zostają przy starych przepisach.
