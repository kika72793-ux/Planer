# Planer Działki — zasady dla Claude

Repozytorium **prywatne**. Nie publikuj kodu ani jego fragmentów poza nim.

## Zanim zaczniesz

1. Przeczytaj `docs/PLAN.md` (zadania, kryteria „Gotowe, gdy”, bramki etapów),
   `docs/DZIENNIK.md` (stan i otwarte sprawy) i `docs/DECYZJE.md` (ADR). Etapy 9–20
   (wizja „od działki do mebli”) i proces oszczędny: `docs/PLAN-V2.md`.
2. Pracuj **tylko nad zadaniem z planu**, z jego ID (np. `E1-04`). Zadanie spoza planu →
   najpierw dopisz je do planu (rola `architekt`), potem realizuj.
3. Nie zaczynaj etapu N+1, dopóki bramka etapu N nie jest spełniona w dzienniku.

Cykl zadania: skill `.claude/skills/nowe-zadanie` (plan → implementacja → testy → poprawki →
recenzja → dziennik → commit).

## Zasady nienaruszalne

- **Długości: liczby całkowite w mm; kąty: całkowite w setnych stopnia** (ADR-001, ADR-002).
  Żadnych ułamków w danych projektu. Metry tylko w interfejsie i w scenie 3D.
- **Projekt zmieniają tylko operacje** (`src/projekt/operacje.ts`, ADR-005). Widoki czytają
  projekt i wysyłają operacje. Nowy rodzaj zmiany = nowa operacja w schemacie + testy.
- **Warstwy** (ADR-003): `wspolne ← geometria ← projekt ← zapis, reguly ← ui ← widok2d, scena3d ← app`.
  Warstwy czyste bez Reacta i Three.js. ESLint to wymusza — nie wyłączaj reguły.
- **Zmiana schematu = nowa `schemaVersion` + migracja + plik wzorcowy w starym formacie**
  (ADR-006). Wydanych migracji nie zmieniamy.
- **Przepisy to dane** w `reguly/` z aktem, paragrafem, cytatem i datą obowiązywania —
  nigdy liczby na sztywno w kodzie. Progi według tekstu jednolitego z Dziennika Ustaw.
- **Sekrety** tylko w zmiennych środowiskowych serwera. Nigdy w repozytorium ani w kodzie klienta.
- **Testy:** nie wyłączaj, nie pomijaj (`skip`, `only`) i nie osłabiaj testów ani progów
  pokrycia, żeby przejść CI. Błąd → poprawka kodu albo świadoma zmiana testu opisana w dzienniku.

## Polecenia

| Polecenie               | Co robi                                                                |
| ----------------------- | ---------------------------------------------------------------------- |
| `npm run dev`           | serwer deweloperski                                                    |
| `npm test`              | testy jednostkowe (Vitest)                                             |
| `npm run test:pokrycie` | testy z progami pokrycia                                               |
| `npm run e2e`           | testy e2e (Playwright: desktop + telefon)                              |
| `npm run weryfikuj`     | lint + format + typy + testy z pokryciem + build (to samo co pre-push) |

Przed commitem: `npm run weryfikuj`; przy zmianach w `src/app`, `src/ui`, `src/widok2d`,
`src/scena3d` także `npm run e2e`.

## Konwencje

- Kod, testy, komunikaty i dokumentacja po polsku (ADR-008); klucze pliku projektu po angielsku.
- Testy w `tests/` (jednostkowe w `tests/jednostkowe/<warstwa>/`, e2e w `tests/e2e/`,
  projekty wzorcowe w `tests/wzorcowe/`).
- Błędy przewidywalne zwracamy jako `Wynik` (`src/wspolne/wynik.ts`), wyjątki tylko dla
  błędów programisty.
- Commit: jedno zadanie = jeden commit, tytuł zaczyna się od ID: `E1-04 Widok 2D — rzut działki`.
  Poprawka po recenzji = kolejny commit z tym samym ID.
- Gałęzie robocze, PR do `main`, scalenie tylko przy zielonym CI.

## Wycofywanie zmian

Pięć poziomów (cofnij/ponów, migawki, migracje, `git revert`, rollback wdrożenia) —
`docs/WDROZENIE.md`. Każda akcja, która może nadpisać projekt użytkownika, **musi** najpierw
utworzyć migawkę (`utworzMigawke`).
