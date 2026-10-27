# Planer Działki PL — recenzja specyfikacji i plan rozwoju

27 paź 2026 · @Winiar

> **Zastrzeżenie:** progi i przepisy w tym dokumencie pochodzą z omówień prasowych i służą jako spis tematów, nie jako źródło reguł. Każdą regułę przed wdrożeniem weryfikujemy z tekstem jednolitym w Dzienniku Ustaw.

## Spis treści

1. [Werdykt](#werdykt)
2. [Konkurencja](#konkurencja)
3. [Recenzja specyfikacji](#recenzja-specyfikacji)
4. [Precyzja co do centymetra](#precyzja-co-do-centymetra)
5. [Polskie wyróżniki](#polskie-wyróżniki)
6. [Doradca budowlany](#doradca-budowlany)
7. [Aktualna i wiarygodna wiedza](#aktualna-i-wiarygodna-wiedza)
8. [Automatyczna aktualizacja przepisów](#automatyczna-aktualizacja-przepisów)
9. [Katalog firm i projektów](#katalog-firm-i-projektów)
10. [Cennik i przychody](#cennik-i-przychody)
11. [Prawo i ryzyka katalogu](#prawo-i-ryzyka-katalogu)
12. [Zespół agentów](#zespół-agentów)
13. [Architektura](#architektura)
14. [Model danych](#model-danych)
15. [Roadmapa](#roadmapa)
16. [Testy akceptacyjne i ryzyka](#testy-akceptacyjne-i-ryzyka)
17. [Źródła](#źródła)

---

## Werdykt

Obecna specyfikacja to solidny brief MVP ogólnego edytora 3D, ale nie wyróżnia się na polskim rynku. Planery 2D/3D ze spacerem po ogrodzie już istnieją (Planner 5D, Sweet Home 3D Online, Cedreo, Zaprojektuj Ogród), a zabudowa.com.pl sprawdza zgodność działki z MPZP i generuje warianty zabudowy.

Żeby być „jedynym takim”, produkt musi połączyć trzy rzeczy, których nikt nie łączy:

1. **import prawdziwej granicy działki z ULDK (GUGiK)**,
2. **edycję z dokładnością 1 cm z wymiarowaniem jak w CAD**,
3. **walidację na żywo względem polskich warunków technicznych** (odległości od granicy, okapy, miejsca postojowe)

— wszystko w przeglądarce, ze spacerem 3D na telefonie.

Największe luki w specyfikacji: brak widoku 2D z wymiarowaniem (bez niego nie ma precyzji „co do centymetra”), pozycje w metrach jako liczby zmiennoprzecinkowe, okna/drzwi bez modelu ścian oraz walidacja ograniczona do „wyjścia poza granice”. Etap AI jest za wcześnie — przesuwamy go za silnik reguł.

## Konkurencja

Żaden z poniższych nie łączy granic z ULDK, wymiarowania 1 cm i polskich przepisów w jednym edytorze 3D — to jest luka do zajęcia.

| Narzędzie                                 | Co robi dobrze                                                                      | Czego brakuje względem naszego celu                                                              |
| ----------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| zabudowa.com.pl                           | Po numerze działki sprawdza MPZP, WZ, ok. 52 reguły, generuje warianty i raport PDF | Nastawiony na analizę i raport, nie na swobodne projektowanie i spacer 3D — najbliższy konkurent |
| Planner 5D                                | Ogród 2D/3D, duża biblioteka obiektów, web i mobile                                 | Brak polskich przepisów, brak importu granic z ewidencji                                         |
| Sweet Home 3D Online                      | Darmowy, granice i ogrodzenia w skali, podkład z planu lub zdjęcia                  | Ręczne przerysowanie granic, interfejs desktopowy, brak walidacji                                |
| Cedreo                                    | Profesjonalny teren 2D/3D, import planu geodety, linie cofnięcia                    | Płatny, dla firm, bez polskich reguł                                                             |
| Zaprojektuj Ogród i inne planery ogrodowe | Kosztorysy roślin, wirtualny spacer, wzrost roślin                                  | Ogród, a nie zagospodarowanie działki z budynkami                                                |
| Geo Mapa (iOS)                            | Przegląd działek, MPZP, uzbrojenie, PL-1992                                         | Tylko podgląd, bez projektowania                                                                 |

**Pozycjonowanie:** „CAD działki dla laika” — wpisujesz numer działki, dostajesz prawdziwą granicę, stawiasz dom z dokładnością do centymetra i od razu widzisz, czy spełnia odległości od granicy.

## Recenzja specyfikacji

Stos technologiczny i podział na etapy są trafne; zmiany dotyczą głównie precyzji, widoku 2D i reguł.

| Sekcja specyfikacji                                  | Ocena      | Co zmienić                                                                                                  |
| ---------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------- |
| 3. Technologie (React, R3F, drei, Zustand, Tailwind) | Zostawić   | Dodać Immer do historii zmian, Zod do walidacji JSON i operacji AI, Vitest + Playwright do testów           |
| 4. Projekt demo 20,8 × 48,1 m                        | Zostawić   | Poprawny: 1000,48 m². Dodać kierunek północy i położenie drogi dojazdowej                                   |
| 5. Interfejs                                         | Rozszerzyć | Dodać główny widok 2D (rzut z wymiarami) obok 3D — podstawa pracy „co do centymetra”                        |
| 6A. Działka                                          | Rozszerzyć | Wierzchołki edytowane liczbowo (długości boków, kąty), import z ULDK, linie zabudowy                        |
| 6C. Edycja                                           | Rozszerzyć | Wpisywanie odległości z klawiatury, przyciąganie do krawędzi i narożników, linie wymiarowe między obiektami |
| 6E. Spacer                                           | Zostawić   | Kolizje od razu, nie „opcjonalnie” — prosty test prostokątów 2D wystarczy                                   |
| 7. Okna i drzwi                                      | Poprawić   | Bez modelu ścian okna są dekoracją. Ściany jako lista z otworami — potrzebne do reguły 3 m / 4 m            |
| 6. Walidacja                                         | Za słaba   | Tylko „poza granicą” to za mało. Potrzebny silnik reguł (sekcja [Polskie wyróżniki](#polskie-wyróżniki))    |
| 8. AI                                                | Przesunąć  | Po silniku reguł: AI proponuje warianty, a reguły je weryfikują                                             |
| 9. Model danych                                      | Poprawić   | Liczby całkowite w milimetrach, osobne obiekty ścian i otworów, wersja schematu                             |
| Brakuje                                              | Dodać      | Eksport PDF rzutu w skali 1:100/1:200 z wymiarami, wydruk dla architekta, tryb offline (PWA)                |

Drobne: w punkcie 2 oryginalnej specyfikacji literówka „w rym widoku 3D”; nazwa „AI Plan Creator” nie mówi po polsku, czym jest produkt — przyjmujemy polską nazwę pod SEO: **„Planer Działki”**.

## Precyzja co do centymetra

„Co do centymetra” wymaga pięciu decyzji technicznych podjętych od pierwszego dnia — późniejsza zmiana oznacza przepisanie aplikacji.

1. **Jednostka w danych: liczby całkowite w milimetrach.** 20,8 m zapisujemy jako `20800`. Koniec z błędami typu `0.1 + 0.2 = 0.30000000000000004`. Metry tylko w scenie 3D i w interfejsie.
2. **Wpisywanie zamiast przeciągania.** Każde przesunięcie da się wpisać: „4,00 m od granicy wschodniej”. Przeciąganie przyciąga do siatki (domyślnie 5 cm, z Shiftem 1 cm).
3. **Widok 2D jako główne narzędzie.** Rzut z góry z liniami wymiarowymi, łańcuchami wymiarów i odległościami do granic, rysowany w SVG lub w ortograficznej kamerze Three.js. 3D służy do oglądania i spaceru.
4. **Lokalny układ współrzędnych z PL-1992.** Granica z ULDK przychodzi w EPSG:2180 (metry). Odejmujemy pierwszy narożnik jako punkt zerowy, żeby liczby były małe i dokładne w GPU.
5. **Geometria 2D w osobnej bibliotece.** Odległości punkt–odcinek, przecięcia wielokątów i bufory (strefa 3 m / 4 m) liczone w czystym TypeScript (np. clipper2 lub turf), niezależnie od Three.js — łatwo testować.

**Test kontrolny:** dom ustawiony na 4,00 m od granicy pokazuje w panelu dokładnie „4,00 m”, a po zapisie i wczytaniu nadal `4000` mm.

## Polskie wyróżniki

To, co czyni produkt „jedynym polskim”, to dane z państwowej ewidencji i reguły z warunków technicznych, sprawdzane na żywo podczas przesuwania obiektów.

### Import granicy działki (ULDK)

Usługa GUGiK zwraca geometrię działki po identyfikatorze lub po kliknięciu współrzędnych (zapytania `GetParcelById`, `GetParcelByXY`, `GetParcelByIdOrNr`). Użytkownik wpisuje numer działki i miejscowość, a aplikacja rysuje prawdziwy kształt. Wymaga małego serwera pośredniczącego (proxy), bo przeglądarka może blokować zapytania do innej domeny.

### Silnik reguł — pierwszy zestaw (warunki techniczne, § 12 i § 19)

| Reguła                                              | Wartość                                          | Uwagi do implementacji                                         |
| --------------------------------------------------- | ------------------------------------------------ | -------------------------------------------------------------- |
| Ściana z oknami lub drzwiami od granicy             | min. 4 m                                         | Wymaga wiedzy, która ściana ma otwory                          |
| Ściana bez okien i drzwi od granicy                 | min. 3 m                                         |                                                                |
| Wyjątek od 2024 r.: ściana nierównoległa do granicy | 3–4 m                                            | Dozwolone, gdy krawędź okna lub drzwi jest min. 4 m od granicy |
| Okno dachowe zwrócone do granicy                    | min. 4 m                                         | Potrzebny model połaci dachu                                   |
| Okap lub gzyms od granicy                           | min. 1,5 m                                       | Dach musi mieć wysięg okapu jako parametr                      |
| Garaż lub budynek gospodarczy przy granicy          | 6,5 m × 3 m lub 7 m × 3,5 m — **do weryfikacji** | Przy granicy lub min. 1,5 m, ściana bez otworów                |
| Stanowiska postojowe (do 10 miejsc)                 | min. 3 m od granicy                              | Dotyczy też wiaty z samochodem z projektu demo                 |

Każda reguła to osobna funkcja z nazwą paragrafu, progiem i wynikiem (**spełnia / nie spełnia / wymaga sprawdzenia**). Interfejs pokazuje strefę zakazu jako czerwony pas przy granicy i komunikat z podstawą prawną. MPZP lub WZ mogą zmieniać te wartości, więc **progi muszą być edytowalne per projekt**.

**Ważne zastrzeżenie w aplikacji:** wynik to pomoc, nie opinia projektanta. Trwają prace nad nowymi warunkami technicznymi, więc wersja reguł musi być widoczna i łatwa do aktualizacji.

### Kolejne wyróżniki (etap późniejszy)

- linie zabudowy i wskaźniki z MPZP (powierzchnia biologicznie czynna, intensywność zabudowy) liczone automatycznie,
- podkład ortofotomapy z Geoportalu pod działką,
- nasłonecznienie i cień budynku dla daty i godziny w polskiej lokalizacji.

## Doradca budowlany

Doradca to druga połowa produktu: wbudowana wiedza o prawie budowlanym i planowaniu, która odpowiada na pytania i sama komentuje projekt podczas edycji. Działa na trzech poziomach:

1. **Ostrzeżenia na żywo w edytorze.** Przesuwasz dom, a aplikacja pokazuje strefy zakazu i komunikat z paragrafem, np. „Ściana z oknem 3,52 m od granicy — wymagane 4 m (WT § 12 ust. 1 pkt 1)”.
2. **Lista kontrolna projektu.** Dla działki i obiektów aplikacja generuje listę: czego potrzebujesz (MPZP lub WZ, zgłoszenie czy pozwolenie, mapa do celów projektowych), co już spełniasz, czego brakuje.
3. **Rozmowa z doradcą.** Pytanie po polsku („Czy wiatę 40 m² muszę zgłaszać?”) daje odpowiedź z cytatem przepisu, datą jego wersji i linkiem do Dziennika Ustaw. Doradca zna aktualny projekt, więc odpowiada o Twojej działce, a nie ogólnie.

**Zasada nadrzędna:** każda odpowiedź ma źródło i datę, a przy niepewności doradca mówi wprost „to wymaga sprawdzenia w starostwie lub u projektanta” zamiast zgadywać.

### Zakres wiedzy

Stan na 27.10.2026: nowe warunki techniczne nadal nie są ogłoszone w Dzienniku Ustaw, więc obowiązuje rozporządzenie z 12 kwietnia 2002 r. w tekście jednolitym, a ustawa z 31 lipca 2026 r. przewiduje 18-miesięczny okres przejściowy. Doradca musi obsługiwać obie wersje i pokazywać, którą stosuje.

| Temat                     | Co doradca wie (przykładowe progi)                                                                                                                                                                | Podstawa                                                            | Co aplikacja liczy sama                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Planowanie przestrzenne   | Studium straciło moc 30.06.2026; od 1.07.2026 WZ i plany miejscowe, poza wyjątkami, tylko w gminach z planem ogólnym; WZ poza planem miejscowym tylko w obszarze uzupełnienia zabudowy            | Ustawa o planowaniu i zagospodarowaniu przestrzennym (reforma 2023) | Ostrzeżenie, gdy dla działki nie ma MPZP ani planu ogólnego          |
| Pozwolenie czy zgłoszenie | Dom do 70 m² na zgłoszenie: wolnostojący, max 2 kondygnacje, obszar oddziaływania na własnej działce, na własne potrzeby                                                                          | Prawo budowlane, art. 29                                            | Kreator „jaka procedura” na podstawie typu i wymiarów obiektu        |
| Garaż, wiata, altana      | Garaż parterowy do 35 m² na zgłoszenie (max 2 na 500 m²); wiata przy domu do 50 m² bez zgłoszenia (max 2 na 1000 m²), do 35 m² na zgłoszenie na dowolnej działce; altana do 35 m² bez formalności | Prawo budowlane, art. 29                                            | Licznik obiektów na powierzchnię działki, podpowiedź procedury       |
| Odległości od granicy     | 4 m ściana z otworami, 3 m bez; okap 1,5 m; okno dachowe 4 m; garaż przy granicy pod warunkami                                                                                                    | WT § 12                                                             | Strefy na planie, pomiar do każdej krawędzi                          |
| Las                       | Zasadniczo 12 m od granicy lasu; dom jednorodzinny do 3 kondygnacji: 4 m, gdy las u sąsiada, przy warunkach (m.in. odporność ogniowa R60)                                                         | WT § 271–273                                                        | Warstwa „las” z ewidencji (użytek Ls), strefa 12 m / 4 m             |
| Szambo i oczyszczalnia    | Szambo przy domu jednorodzinnym: 5 m od okien i drzwi, 2 m od granicy, 5 m od drogi; 15 m od studni                                                                                               | WT § 36                                                             | Strefy wokół zbiornika, kolizje z oknami i studnią                   |
| Studnia                   | 5 m od granicy, 15 m od szamba, 7,5 m od osi rowu przydrożnego                                                                                                                                    | WT § 31                                                             | Jak wyżej                                                            |
| Miejsca postojowe         | Do 10 miejsc: 3 m od granicy i 7 m od okien budynku mieszkalnego (dla domów jednorodzinnych są wyjątki)                                                                                           | WT § 19                                                             | Strefy dla podjazdu i wiaty                                          |
| Wskaźniki z MPZP          | Powierzchnia biologicznie czynna, intensywność i powierzchnia zabudowy, wysokość, kąt dachu, linie zabudowy                                                                                       | Uchwała MPZP lub decyzja WZ                                         | Liczone automatycznie z projektu i porównane z wpisanymi wartościami |
| Dojazd i drogi pożarowe   | Szerokość dojazdu, dostęp do drogi publicznej                                                                                                                                                     | WT § 14, przepisy ppoż.                                             | Szerokość podjazdu i bramy na planie                                 |
| Energia i instalacje      | Wymagania EP dla domu nie zmieniają się przed 1.01.2030; pompy ciepła, PV, magazyny energii                                                                                                       | WT dział X                                                          | Na później: orientacja dachu pod PV, nasłonecznienie                 |
| Formalności i proces      | Mapa do celów projektowych, projekt, kierownik budowy (przy 70 m² nie jest wymagany), geodezyjne wytyczenie i inwentaryzacja, zawiadomienie o zakończeniu                                         | Prawo budowlane                                                     | Lista kontrolna z postępem                                           |
| Kary i legalizacja        | Samowola: opłaty legalizacyjne, dla małych obiektów 2 500 lub 5 000 zł                                                                                                                            | Prawo budowlane, art. 49 i nast.                                    | Ostrzeżenie przy obiekcie bez wybranej procedury                     |

> **Do weryfikacji przed wdrożeniem:** limit garażu przy granicy — starszy tekst podaje długość 6,5 m i wysokość 3 m, a nowsze omówienia 7 m i 3,5 m. Regułę ustawiamy według tekstu jednolitego z Dziennika Ustaw, nie według artykułów. Pozostałe progi też: wartości w tej tabeli pochodzą z omówień prasowych i służą jako spis, nie jako źródło reguł.

### Ścieżka od działki do odbioru

Aplikacja prowadzi użytkownika tą ścieżką jako listą kontrolną z postępem: przy każdym kroku pokazuje, czego potrzebuje, kto to wydaje i ile to zwykle trwa. Odpowiedzi na dwa rozwidlenia (MPZP czy WZ; zgłoszenie czy pozwolenie) wylicza z projektu — typu i wymiarów obiektów oraz danych o działce.

## Aktualna i wiarygodna wiedza

Przepisy zmieniają się kilka razy w roku (2024: wyjątek 3–4 m, 2026: reforma planowania i nowe WT w drodze), więc wiedza nie może być wpisana na sztywno w kod ani „zapamiętana” przez model AI.

| Warstwa           | Jak działa                                                                                                        | Kiedy jej ufać                                       |
| ----------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Reguły (liczby)   | Każdy próg w pliku reguł z paragrafem, datą wersji aktu i testem; aplikacja liczy wynik bez AI                    | Ostrzeżenia w edytorze, lista kontrolna              |
| Doradca (rozmowa) | Model AI odpowiada tylko na podstawie fragmentów oficjalnych tekstów wyszukanych w bazie (RAG) i zawsze je cytuje | Pytania opisowe: procedury, dokumenty, interpretacja |

**Źródło tekstów: ELI API Sejmu** (bezpłatne). Akt po numerze (`/eli/acts/DU/{rok}/{poz}`) zwraca status obowiązywania, tekst HTML jest dostępny do poziomu paragrafu i punktu, a `/eli/changes/acts?since=…` pokazuje akty zmienione od podanej daty.

**Proces aktualizacji:**

1. Codzienne zadanie sprawdza zmiany w obserwowanych aktach: Prawo budowlane, warunki techniczne, ustawa o planowaniu, przepisy ppoż., ustawa o ochronie gruntów.
2. Wykryta zmiana tworzy zgłoszenie do przeglądu — reguły nie zmieniają się automatycznie.
3. Po przeglądzie: nowa wersja pliku reguł, testy, data „stan prawny na …” widoczna w aplikacji.
4. Baza tekstów dla doradcy odświeża się z tej samej zmiany.

**Granice doradcy:** nie zastępuje projektanta, urzędu ani prawnika — odpowiedź zawsze kończy się wskazaniem, kto wydaje wiążącą decyzję. Lokalne MPZP nie mają jednej krajowej bazy z wartościami wskaźników, więc użytkownik wpisuje je z wypisu (aplikacja podpowiada, gdzie ich szukać). Warto pozyskać architekta lub inżyniera do kwartalnego przeglądu reguł i dodać w aplikacji przycisk „Zgłoś błąd w przepisie”.

## Automatyczna aktualizacja przepisów

Cały cykl — wykrycie zmiany, przygotowanie nowej reguły, testy i włączenie w odpowiednim dniu — działa sam. Właściciel zatwierdza jednym kliknięciem tylko zmiany liczbowych progów, kilka razy w roku po kilka minut.

**Dlaczego nie zero kliknięć.** Próg w regule decyduje o komunikacie „spełnia / nie spełnia”, na którym ktoś może oprzeć decyzję o budowie. AI czasem źle odczyta wyjątek albo przepis przejściowy, a błąd trafiłby od razu do wszystkich użytkowników. Jedno kliknięcie po przeczytaniu podsumowania („zmiana: 4 m → 3 m dla ścian nierównoległych; zmieni wynik w 7 z 200 projektów wzorcowych”) to tania polisa.

**Co robi automat:**

- **Wczesne ostrzeżenie.** Projekty rozporządzeń z Rządowego Centrum Legislacji pojawiają się miesiące przed publikacją — aplikacja pokazuje baner „planowana zmiana przepisów”, a agent ma gotową wersję reguł z wyprzedzeniem.
- **Reguły z datą obowiązywania.** Każda reguła ma pola „obowiązuje od / do”. Nowa wersja włącza się sama w dniu wejścia w życie, a projekt złożony wcześniej może zostać przy starych przepisach.
- **Projekty wzorcowe.** Ok. 200 zapisanych projektów testowych (wąskie działki, las obok, szambo, garaż w granicy). Przed publikacją automat liczy, w ilu wynik się zmienia — nagła zmiana w wielu projektach to sygnał błędu.
- **Wycofanie jednym kliknięciem.** Każda wersja reguł jest zachowana, więc powrót do poprzedniej trwa sekundy.

**Technicznie:** zaplanowane zadanie raz dziennie (np. GitHub Actions lub funkcja z harmonogramem), agent AI przez API, zmiana jako pull request z testami, powiadomienie push lub e-mail z przyciskiem „Zatwierdź”. Koszt: kilkadziesiąt zł miesięcznie przy kilku zmianach w roku — to szacunek, nie wycena.

## Katalog firm i projektów

Najmocniejszy argument sprzedażowy dla firm: **„przymierz dom do swojej działki”**. Użytkownik wybiera projekt firmy z katalogu, stawia go na swojej prawdziwej działce, spaceruje wokół niego w 3D, a silnik reguł od razu mówi, czy dom się mieści i spełnia odległości.

| Strona                              | Co robi                                                                                          | Co zyskuje                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| Użytkownik                          | Planuje działkę za darmo, filtruje projekty „pasuje do mojej działki”, wysyła zapytanie do firmy | Widzi dom na swojej działce przed rozmową z wykonawcą          |
| Firma budowlana lub producent domów | Dodaje projekty, które buduje (wymiary, dach, cena orientacyjna, model 3D), odbiera zapytania    | Klient przychodzi z gotową działką, wymiarami i wybranym domem |
| Biuro projektowe                    | Udostępnia gotowe projekty do przymierzenia                                                      | Sprzedaż licencji na projekt przez platformę                   |
| Właściciel platformy                | Weryfikuje firmy, utrzymuje platformę                                                            | Abonamenty firm + prowizja od sprzedanych projektów            |

Projekt w katalogu ma dwie formy. **Prosta:** firma wpisuje obrys, wymiary, wysokość, dach i okna w formularzu, a aplikacja sama buduje model 3D. **Pełna:** firma wgrywa model GLB. Zaczynamy od prostej — działa od pierwszego dnia i nie wymaga od firm grafików 3D.

**Zapytanie od użytkownika to najcenniejszy produkt.** Firma dostaje: lokalizację działki (gmina), wymiary, wybrany projekt, wyniki reguł (np. „mieści się z 4,2 m zapasu”) i dane kontaktowe — tylko za wyraźną zgodą użytkownika.

**Kolejność wdrożenia jest kluczowa.** Firmy zapłacą dopiero, gdy na stronie będą użytkownicy. Najpierw darmowy planer i ruch (etapy 1–5), potem katalog: pierwsze 10–20 firm z jednego regionu za darmo przez 3 miesiące w zamian za opinie, a płatność dopiero po pokazaniu im liczby zapytań.

## Cennik i przychody

Propozycja startowa: trzy pakiety abonamentowe plus prowizja. Ceny to **hipoteza do sprawdzenia w rozmowach z 10 firmami**, nie dane rynkowe. Dla porównania Oferteo nie stosuje abonamentu — firmy płacą punktami za odblokowanie kontaktu.

| Pakiet               | Cena (propozycja)    | Co zawiera                                                                                                        |
| -------------------- | -------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Wizytówka            | 0 zł                 | Profil firmy, 1 projekt, bez zapytań bezpośrednich                                                                |
| Standard             | 199 zł netto / mies. | Do 15 projektów, zapytania z 1 województwa, statystyki wyświetleń                                                 |
| Pro                  | 499 zł netto / mies. | Bez limitu projektów, cała Polska, modele GLB, wyróżnienie w wynikach (oznaczone jako promowane), eksport zapytań |
| Prowizja od projektu | 10–15% ceny licencji | Gdy użytkownik kupi gotowy projekt biura przez platformę                                                          |

Rachunek przykładowy (miesięcznie, netto):

| Scenariusz       | Firmy płacące             | Przychód z abonamentów |
| ---------------- | ------------------------- | ---------------------- |
| Start (1 region) | 15 × Standard             | 2 985 zł               |
| Kilka regionów   | 40 × Standard + 10 × Pro  | 12 950 zł              |
| Cała Polska      | 120 × Standard + 40 × Pro | 43 840 zł              |

Koszty stałe na starcie są niskie: hosting i baza danych, AI dla doradcy, bramka płatności z abonamentami (np. Stripe lub Przelewy24), księgowość. Większy koszt to czas na pozyskanie firm — dlatego weryfikację firm automatyzujemy.

**Alternatywa do przetestowania:** opłata za zapytanie zamiast abonamentu albo model mieszany — niższy abonament i dopłata za każde zapytanie powyżej limitu.

## Prawo i ryzyka katalogu

Pobieranie opłat od firm oznacza działalność gospodarczą — przed pierwszą fakturą potrzebna jest firma (np. jednoosobowa) lub działalność nierejestrowana, jeśli przychody mieszczą się w limicie. To pytanie do księgowego.

| Obszar                           | Co trzeba zrobić                                                                                                                                         | Jak zautomatyzować                                                                                       |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Prawa autorskie do projektów     | Firma oświadcza, że ma prawo udostępnić projekt; licencja w regulaminie na wyświetlanie modelu 3D. Aplikacja pokazuje bryłę, nie dokumentację techniczną | Checkbox z oświadczeniem przy dodawaniu, zgłaszanie naruszeń przyciskiem                                 |
| Regulamin i polityka prywatności | Regulamin usług elektronicznych, osobny dla użytkowników i dla firm                                                                                      | Szablon od prawnika raz, potem wersjonowanie                                                             |
| Dane osobowe (RODO)              | Zapytanie do firmy tylko za wyraźną zgodą użytkownika; jasno, kto jest administratorem danych                                                            | Zgoda przy każdym wysłaniu zapytania, zapis w historii                                                   |
| Opinie o firmach                 | Od 2023 r. trzeba informować, czy i jak opinie są weryfikowane; zakaz kupowania opinii i ukrywania negatywnych                                           | Opinię dodaje tylko użytkownik, który wysłał zapytanie do tej firmy — znaczek „zweryfikowane zapytaniem” |
| Ranking i wyróżnienia            | Płatne wyróżnienie musi być wyraźnie oznaczone; trzeba opisać, od czego zależy kolejność wyników                                                         | Etykieta „promowane” generowana automatycznie z pakietu                                                  |
| Weryfikacja firm                 | Sprawdzenie, czy firma istnieje i działa                                                                                                                 | Automatycznie po NIP: CEIDG, KRS i biała lista podatników VAT                                            |
| Odpowiedzialność                 | Platforma nie jest stroną umowy o budowę; ceny w katalogu są orientacyjne                                                                                | Zapis w regulaminie, komunikat przy każdej cenie                                                         |

Przed startem płatnego katalogu: jedna konsultacja z prawnikiem od e-commerce (regulaminy, RODO, opinie).

## Zespół agentów

Projekt buduje 10 agentów Claude Code; budujący nigdy nie oceniają własnej pracy — robią to tester i recenzent. Szczegółowe zadania z kryteriami ukończenia: [PLAN.md](PLAN.md) (etapy 0–7, 65 zadań).

| Agent               | Model  | Odpowiada za                                               | Edytuje                                                    |
| ------------------- | ------ | ---------------------------------------------------------- | ---------------------------------------------------------- |
| architekt           | Opus   | Plan każdego zadania, decyzje techniczne                   | tylko `docs/`                                              |
| inzynier-geometrii  | Opus   | Model danych w mm, operacje, historia, geometria 2D, zapis | `src/projekt`, `src/geometria`, `src/zapis`, `src/wspolne` |
| inzynier-regul      | Opus   | Silnik reguł, przepisy jako dane, kreator procedury        | `src/reguly`, `reguly/`                                    |
| inzynier-interfejsu | Sonnet | React, Tailwind, panele, widok na telefonie                | `src/app`, `src/ui`                                        |
| inzynier-3d         | Sonnet | Scena 3D, modele proceduralne, spacer, kolizje             | `src/scena3d`                                              |
| inzynier-widoku-2d  | Sonnet | Rzut z wymiarami, przyciąganie, eksport w skali            | `src/widok2d`                                              |
| inzynier-serwera    | Sonnet | ULDK, doradca AI, później katalog i płatności              | `api/`, `src/doradca`, `src/katalog`                       |
| tester              | Sonnet | Testy jednostkowe, e2e, projekty wzorcowe                  | tylko `tests/`                                             |
| recenzent           | Opus   | Precyzja, warstwy, bezpieczeństwo, zgodność z zasadami     | nic — tylko czyta                                          |
| straznik-przepisow  | Opus   | Wykrywanie zmian w prawie, propozycje reguł                | tylko `reguly/propozycje/`                                 |

Każde zadanie przechodzi ten sam cykl (skill `nowe-zadanie`): plan architekta → implementacja → testy → poprawki → recenzja → wpis w dzienniku → commit. Modele Opus dostały role, w których błąd jest najdroższy: rdzeń danych, przepisy, recenzja i planowanie.

## Architektura

- Widok 2D, scena 3D i panel **tylko czytają projekt i wysyłają operacje**.
- Geometria i reguły **nie znają Three.js**, więc da się je testować bez przeglądarki.
- Serwer jest potrzebny tylko do proxy ULDK i AI — wystarczają funkcje serverless (np. Vercel lub Netlify).

```
             ┌──────────── operacje ────────────┐
             ▼                                   │
   ┌──────────────────┐   czyta   ┌──────────────┴───────┐
   │ Projekt (JSON,mm)│ ────────► │ Widok 2D / Scena 3D / │
   │ + historia       │           │ Panel / AI            │
   └────────┬─────────┘           └───────────────────────┘
            │ czyta
            ▼
   ┌──────────────────┐   ┌──────────────────────────────┐
   │ Geometria 2D (TS)│◄──│ Silnik reguł (reguly/*.json) │
   └──────────────────┘   └──────────────────────────────┘

   Serverless: /api/uldk (proxy GUGiK), /api/doradca (AI + RAG z ELI)
```

## Model danych

Jeden plik JSON opisuje cały projekt; scena 3D, widok 2D, reguły i AI tylko go czytają lub zmieniają przez operacje.

```json
{
  "schemaVersion": 1,
  "units": "mm",
  "site": {
    "source": "uldk",
    "parcelId": "141201_1.0001.4769",
    "origin2180": [482206910, 673473540],
    "boundary": [
      [0, 0],
      [20800, 0],
      [20800, 48100],
      [0, 48100]
    ],
    "north": 0,
    "road": { "edge": 0 },
    "rules": { "preset": "WT-2024", "overrides": {} }
  },
  "objects": [
    {
      "id": "dom-1",
      "type": "house",
      "pos": [5400, 12000],
      "rot": 0,
      "size": [10000, 10000],
      "height": 3000,
      "roof": { "type": "gable", "pitch": 35, "overhang": 500 },
      "walls": [
        { "side": "N", "openings": [{ "kind": "door", "at": 4000, "width": 1000 }] },
        { "side": "E", "openings": [] }
      ]
    }
  ],
  "history": []
}
```

> **Ustalenie przy realizacji (ADR-002, ADR-004):** kąty zapisujemy jako liczby całkowite w setnych stopnia — `"pitch": 35` z tego przykładu to w pliku `3500`. `pos` to narożnik obrysu (nie środek). Aktualny schemat: `src/projekt/schemat.ts`.

**Zasady:**

- Każda zmiana to operacja (np. `move`, `resize`, `setOpening`) zapisana w historii — to samo działa dla cofania, dla AI i dla przyszłej współpracy wielu osób.
- Plik ma `schemaVersion`, a aplikacja ma funkcję migracji ze starszych wersji, żeby stare projekty zawsze się wczytywały.

## Roadmapa

Zmiany względem pierwotnej specyfikacji:

- etapy 2 i 4 (obiekty i edytor) łączymy w jeden,
- reguły i ULDK wstawiamy **przed** AI,
- doradca budowlany rośnie razem z etapami: w etapie 4 reguły i lista kontrolna procedur, w etapie 6 rozmowa z doradcą oparta na tekstach z ELI API,
- etap 7 — katalog firm i projektów z abonamentami, uruchamiany dopiero, gdy planer ma stały ruch użytkowników.

Każdy etap kończy się **działającą wersją w internecie**; nie przechodzimy dalej, dopóki bramka etapu nie jest spełniona. Szczegółowy podział na zadania: [PLAN.md](PLAN.md).

## Testy akceptacyjne i ryzyka

Do testów ze specyfikacji (uruchomienie, proporcje, spacer, zapis) dochodzą testy precyzji i reguł:

- [ ] Dom na 4,00 m od granicy pokazuje 4,00 m w 2D, w panelu i po ponownym wczytaniu
- [ ] Przesunięcie o 1 cm zmienia wymiar dokładnie o 0,01 m, bez zaokrągleń w JSON
- [ ] Działka pobrana z ULDK ma powierzchnię zgodną z ewidencją (różnica poniżej 0,5%)
- [ ] Ściana z oknem na 3,50 m od granicy daje błąd z podstawą prawną; po usunięciu okna — zgodność
- [ ] Wiata z samochodem bliżej niż 3 m od granicy daje ostrzeżenie
- [ ] Eksport PDF w skali 1:100: odcinek 10 m mierzy na wydruku 10 cm
- [ ] Spacer działa 30 klatek/s na średnim telefonie z Androidem

| Ryzyko                              | Skutek                                   | Jak ograniczyć                                                          |
| ----------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------- |
| Zmiana warunków technicznych        | Błędne komunikaty o zgodności            | Reguły w osobnym, wersjonowanym pliku; data wersji widoczna w aplikacji |
| Niedostępność lub limity ULDK       | Brak importu działki                     | Ręczne rysowanie zawsze dostępne, pamięć podręczna pobranych działek    |
| Odpowiedzialność prawna             | Użytkownik buduje na podstawie aplikacji | Jasne zastrzeżenie: narzędzie poglądowe, decyduje projektant i MPZP/WZ  |
| zabudowa.com.pl rozbuduje 3D        | Utrata wyróżnika                         | Szybko wypuścić spacer 3D i precyzyjny edytor — tam jesteśmy mocniejsi  |
| Zbyt duży zakres dla początkującego | Projekt utknie                           | Każdy etap kończy się działającą, opublikowaną wersją                   |

## Źródła

- ULDK — usługa lokalizacji działek (GUGiK, geoportal.gov.pl)
- Dz.U. 2024 poz. 726 — zmiana warunków technicznych
- Muratordom — odległości od granicy w 2026 r.
- Otodom — minimalna odległość budynku od granicy
- PIIB — zmiana rozporządzenia, usytuowanie
- zabudowa.com.pl — opis twórcy na Wykopie
- Planner 5D — planer ogrodu
- Sweet Home 3D — projektowanie ogrodu
- Cedreo — projektowanie terenu
- Komputronik — przegląd programów do projektowania ogrodu
- Geo Mapa — App Store
- ELI API Sejmu — dokumentacja
- Energetyczny Projekt — warunki techniczne 2026, stan na 14.10.2026
- Muratordom — nowe WT spóźnione, okres przejściowy
- DWF — plan ogólny i co dalej (05.2026)
- Rankomat — dom do 70 m² bez pozwolenia
- Muratordom — wiata, altana, garaż bez pozwolenia
- Muratordom — odległość budynku od lasu
- KB.pl — odległości studni i szamba
- Oferteo — cennik dla firm
- Antyweb — Omnibus i fałszywe opinie
