# Planer Działki

> **Repozytorium prywatne.** Kod i dokumentacja nie są publiczne — nie udostępniaj, nie forkuj publicznie i nie publikuj fragmentów kodu bez zgody właściciela.

„CAD działki dla laika”: wpisujesz numer działki, dostajesz granicę z ULDK (GUGiK), stawiasz dom z dokładnością do milimetra i widzisz, jak wypada na tle wybranych przepisów (odległości od granicy, okapy, miejsca postojowe) — w przeglądarce, z widokiem 2D z wymiarami i spacerem 3D, także na telefonie.

## Stan projektu

Plan realizacji ma etapy **0–20** i etap **23 (dopracowanie i pierwsze wrażenie) w toku**. Szczegółowy stan każdego zadania jest w [dzienniku](docs/DZIENNIK.md) (tabela „Stan zadań” i „Otwarte sprawy”); plan v2 („od działki do mebli”) jest w [docs/PLAN-V2.md](docs/PLAN-V2.md).

Co działa dziś:

- działka (ręcznie lub z ULDK), rzut 2D z wymiarami i polem, edycja liczbowa, przyciąganie i wymiarowanie,
- dom z modelem ścian, otworami, dachem z okapem, wiatą i garażem, obrysy wielokątne,
- widok 3D i spacer z kolizjami, pozostałe obiekty i zieleń,
- eksport PDF w skali, historia zmian (cofnij/ponów, migawki), praca offline (PWA),
- kondygnacje i pomieszczenia, gotowe układy domów, plan budowy, kosztorys i porównywarka cen — z zastrzeżeniem poniższym.

Czego jeszcze brakuje (uczciwie):

- **Zestawy przepisów są puste.** `reguly/WT-2024.json`, `reguly/PB-procedury.json` i `reguly/VAT.json` nie mają jeszcze tekstów ani progów. Panel zgodności i procedura działają na maszynerii, ale bez danych nie wydają ocen. Nie ma w tym miejscu sprawdzania Warunków Technicznych, dopóki zestawy nie zostaną uzupełnione ze źródłami (z datą obowiązywania i paragrafem).
- **Cennik jest pusty.** `dane/ceny/cennik.json` ma strukturę bez cen (0 z 37 pozycji). Kosztorys pokazuje pusty stan, a nie zerowe kwoty, dopóki nie zostaną wpisane ceny z opisanego źródła.
- **Dane prawne i teksty** (polityka prywatności, regulamin) są szablonami do weryfikacji przez prawnika.
- **Etapy 6–7 nie są rozpoczęte**, etap 10 (konta) przesunięty na koniec planu.
- **CI na GitHubie nie startuje**, bo konto nie ma aktywnej płatności/limitu minut Actions. Jakość pilnujemy lokalnie: `npm run weryfikuj` i pełne `npm run e2e` przed wypchnięciem (hook `pre-push` uruchamia `weryfikuj`). Po odblokowaniu płatności przebieg CI trzeba uruchomić i zobaczyć na zielono — to otwarta pozycja dla właściciela.

## Uruchomienie lokalne

Wymagany Node.js 22.

```bash
npm install        # zależności i hook pre-push (skrypt prepare)
npm run dev        # aplikacja na http://localhost:5173
npm run test       # testy jednostkowe (Vitest)
npm run weryfikuj  # lint, formatowanie, typy, testy z pokryciem, build
npm run e2e        # testy e2e (Playwright: desktop i telefon)
```

Lokalnie nie są potrzebne żadne zmienne środowiskowe. Funkcje `api/` (proxy ULDK, analityka, zgłoszenia) działają tylko na hostingu z ustawionymi zmiennymi — pełna lista w [docs/WDROZENIE.md](docs/WDROZENIE.md#zmienne-środowiskowe).

## Jak przejrzeć na Netlify

Podgląd gałęzi roboczej na Netlify (krok po kroku, z polami do wypełnienia) jest w [docs/WDROZENIE.md](docs/WDROZENIE.md#podgląd-na-netlify-krok-po-kroku). W skrócie: import repozytorium z GitHuba, polecenie `npm run build`, katalog `dist` (z `netlify.toml`), zmienne w panelu Netlify, potem adres podglądu do otwarcia na telefonie.

## Mapa katalogów

Warstwy i kierunek zależności są w [ADR-003](docs/DECYZJE.md). Warstwy czyste (`wspolne`, `geometria`, `projekt`, `zapis`, `reguly`) nie importują React ani Three.js; ESLint tego pilnuje.

| Katalog                                                                                                                                       | Warstwa                | Co zawiera                                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------- |
| `src/wspolne`                                                                                                                                 | najniżej               | jednostki, typy, wynik `Wynik`                                                                          |
| `src/geometria`                                                                                                                               | geometria              | wielokąty, odległości, przyciąganie                                                                     |
| `src/projekt`                                                                                                                                 | projekt                | schemat projektu (Zod), operacje (`operacje.ts`), migracje                                              |
| `src/zapis`                                                                                                                                   | zapis                  | odczyt i zapis pliku, migawki, autozapis                                                                |
| `src/reguly`                                                                                                                                  | reguły                 | silnik przepisów, panel zgodności                                                                       |
| `src/widok2d`                                                                                                                                 | widok 2D               | rzut, wymiarowanie, eksport PDF                                                                         |
| `src/scena3d`                                                                                                                                 | scena 3D               | modele, spacer, oświetlenie                                                                             |
| `src/ui`, `src/app`                                                                                                                           | interfejs i start      | komponenty, układ, ekrany, punkt wejścia                                                                |
| `src/budowa`, `src/koszty`, `src/gotowce`, `src/wnetrza`, `src/wiedza`, `src/gis`, `src/asystent`, `src/katalog`, `src/uslugi`, `src/doradca` | moduły planu v2        | budowa A–Z, kosztorys, gotowe układy, wnętrza, poradniki, geoportal, asystent, katalog, usługi, doradca |
| `api/`                                                                                                                                        | funkcje serverless     | proxy ULDK, analityka, zgłoszenia, panel — [api/README.md](api/README.md)                               |
| `netlify/functions/`                                                                                                                          | opakowania dla Netlify | te same obsługi co `api/`                                                                               |
| `reguly/`                                                                                                                                     | dane przepisów         | zestawy JSON z aktem, paragrafem i datą obowiązywania                                                   |
| `dane/`                                                                                                                                       | dane produktu          | wnętrza, budowa, ceny, poradniki, gotowe układy — pliki ze schematem                                    |
| `tests/`                                                                                                                                      | testy                  | `jednostkowe/` (Vitest), `e2e/` (Playwright), `wzorcowe/` (projekty wzorcowe)                           |

Aliasy importów (`vite.config.ts`, `vitest.config.ts`): `@` → `src/`, `@reguly-dane` → `reguly/`, `@dane` → `dane/`. Kod w `src/` nie importuje danych przez `../`.

## Trzy typowe zmiany

Każda zmiana projektu idzie przez operację, a każdy przepis jest danymi. Trzy najczęstsze przypadki:

1. **Dodaj operację** (zmiana projektu): nowy wariant w `OperacjaSchemat` (`src/projekt/schemat.ts`, unia po polu `type`), jego zastosowanie w `src/projekt/operacje.ts`, testy jednostkowe i własności (fast-check) w `tests/jednostkowe/projekt/`. Widoki tylko czytają projekt i wysyłają operacje — nie zmieniają go bezpośrednio (ADR-005).
2. **Dodaj migrację** (zmiana schematu): podbij `schemaVersion`, dopisz migrację z poprzedniej wersji, dodaj plik wzorcowy w starym formacie w `tests/wzorcowe/` i test migracji. Wydanych migracji nie zmieniamy — błąd naprawia kolejna migracja (ADR-006).
3. **Dodaj regułę** (przepis): wpis w `reguly/` z identyfikatorem, aktem, paragrafem, cytatem, datą obowiązywania i wersją; liczby progów są w danych, nie w kodzie. Bez źródła wpis zostaje w `doUzupelnienia`.

## Dokumentacja

- [Specyfikacja, recenzja i roadmapa](docs/SPECYFIKACJA-I-ROADMAPA.md)
- [Plan realizacji — etapy 0–7, zadania i bramki](docs/PLAN.md)
- [Plan v2 — etapy 9–20 i 23, „od działki do mebli”](docs/PLAN-V2.md)
- [Dziennik realizacji — stan zadań i otwarte sprawy](docs/DZIENNIK.md)
- [Decyzje architektoniczne (ADR)](docs/DECYZJE.md)
- [Wdrożenie, kontrola jakości i wycofywanie zmian](docs/WDROZENIE.md)
- [Funkcje serverless (`api/`)](api/README.md)
- [Zasady pracy dla Claude i zespołu agentów](CLAUDE.md)

## Zasady od pierwszego dnia

- Wszystkie wymiary w danych to **liczby całkowite w milimetrach**, kąty w setnych stopnia (ADR-001, ADR-002). Metry pojawiają się tylko w interfejsie i w scenie 3D.
- Projekt zmieniają tylko operacje (ADR-005).
- Przepisy to wersjonowane dane z paragrafem i datą obowiązywania, nie kod na sztywno.
- Wynik reguł to pomoc, nie opinia projektanta.
- Sekrety tylko w zmiennych środowiskowych serwera — nigdy w repozytorium.
