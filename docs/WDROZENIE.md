# Wdrożenie, kontrola jakości i wycofywanie zmian

## Środowiska

| Środowisko | Skąd                                | Kto ma dostęp                                              |
| ---------- | ----------------------------------- | ---------------------------------------------------------- |
| Lokalne    | `npm run dev`                       | programista                                                |
| Podgląd    | każdy pull request (Vercel Preview) | właściciel repozytorium                                    |
| Produkcja  | gałąź `main`                        | użytkownicy (adres publiczny — **kod pozostaje prywatny**) |

## Kontrole jakości

Każda zmiana przechodzi te same kontrole w trzech miejscach:

1. **Lokalnie przed wypchnięciem** — hook `.githooks/pre-push` uruchamia `npm run weryfikuj`
   (lint, formatowanie, typy, testy jednostkowe z progami pokrycia, build). Hook włącza
   `npm install` (skrypt `prepare`).
2. **W CI** (`.github/workflows/ci.yml`) — to samo plus testy e2e na desktopie i telefonie.
3. **Przed scaleniem do `main`** — wymagane zielone CI (ochrona gałęzi, patrz niżej).

Progi pokrycia testami (`vitest.config.ts`): `src/wspolne` 100%, `src/projekt` i `src/zapis` ≥ 95%
linii. Obniżenie progu wymaga decyzji w `docs/DECYZJE.md`.

## Podłączenie hostingu (do zrobienia przez właściciela)

Wdrożenie wymaga konta Vercel (lub Netlify) połączonego z prywatnym repozytorium:

1. vercel.com → _Add New Project_ → import `kika72793-ux/Planer` (dostęp tylko do tego repozytorium).
2. Framework: **Vite**; build: `npm run build`; katalog wynikowy: `dist`; Node.js 22.
3. _Production Branch_: `main`. Podglądy pull requestów włączają się same.
4. Sekrety (od etapu 4: proxy ULDK, od etapu 6: klucz API doradcy) tylko w _Environment
   Variables_ Vercela — nigdy w repozytorium. Pliki `.env*` są w `.gitignore`.

## Test na telefonie

Wykonaj to raz po większej zmianie (rozszerzenie ADR-025). Najlepiej na średnim telefonie z Androidem
i, jeśli masz, na iPhonie albo iPadzie. Potrzebny jest adres podglądu: **[WSTAW ADRES PODGLĄDU]**
(hosting jeszcze niepodłączony — bez niego punkty 1–3 i 12 nie zadziałają). Wynik każdego punktu
zapisz: działa / nie działa / uwagi (i model telefonu).

1. Otwórz adres podglądu w Chrome (Android) albo Safari (iPhone). Czy rzut działki pojawia się w kilka sekund?
2. Zainstaluj aplikację: Android — przycisk „Zainstaluj”; iPhone — Udostępnij → „Dodaj do ekranu początkowego”.
3. Uruchom aplikację z ikony — powinna otworzyć się bez paska przeglądarki.
4. Kliknij „Przygotuj do pracy bez sieci”, poczekaj na potwierdzenie.
5. Włącz tryb samolotowy i uruchom aplikację ponownie — projekt i rzut mają być widoczne.
6. Rzut: szczypnij dwoma palcami (przybliżanie), przesuń dwoma palcami, przeciągnij dom.
7. Cofnij zmianę przyciskiem „Cofnij” — dom wraca na miejsce.
8. Zakładka „Działka”: stuknij pole liczbowe — klawiatura nie może zasłonić pola.
9. Widok 3D: obracaj, przybliżaj szczypnięciem, stuknij ścianę, aby ją zaznaczyć.
10. Notatnik: dodaj zdjęcie z aparatu (albo z galerii); zdjęcie ma być widoczne w notatce.
11. Udostępnij PDF (Eksport → Udostępnij) i obróć telefon w poziom i z powrotem — nic nie znika ani nie wychodzi poza ekran.
12. Otwórz adres z dopiskiem `?diagnostyka=1`, wejdź w 3D i spacer; odczytaj „kl./s”
    (klatki na sekundę) i wpisz do wyniku. Ma być płynnie (docelowo co najmniej 20 kl./s).

Wyniki wklej do rozmowy z prowadzącym — trafią do dziennika.

## Ochrona gałęzi `main` (do zrobienia przez właściciela)

GitHub → _Settings → Branches → Add branch ruleset_ dla `main`:

- wymagaj pull requesta przed scaleniem;
- wymagaj zielonych kontroli: `Lint, typy, testy jednostkowe, build` i `Testy e2e (desktop + telefon)`;
- blokuj wymuszone wypychanie (_force push_) i usuwanie gałęzi.

Uwaga: GitHub Actions w repozytorium prywatnym zużywa minuty z limitu konta (plan Free:
2000 min/mies.). Jeden przebieg CI trwa kilka minut.

## Wycofywanie zmian — pięć poziomów

| Poziom           | Co wycofujemy                                                       | Jak                                                                                                                                                           |
| ---------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Edycja        | Pojedyncze zmiany w projekcie                                       | **Cofnij / Ponów** (Ctrl+Z, Ctrl+Shift+Z), do 200 kroków                                                                                                      |
| 2. Projekt       | Wczytanie pliku, przywrócenie wersji, migrację, później import ULDK | **Historia wersji** — migawka powstaje automatycznie przed każdą z tych akcji, a także co 10 min (20 ostatnich)                                               |
| 3. Format danych | Zmianę schematu                                                     | Migracje `schemaVersion` nie nadpisują oryginału; kopia sprzed migracji trafia do migawek. Migracji po wydaniu nie zmieniamy — błąd naprawia kolejna migracja |
| 4. Kod           | Zadanie lub cały etap                                               | Jedno zadanie = jeden commit z ID (`E1-04 …`) → `git revert <commit>`. Po spełnieniu bramki etapu: tag `etap-N` na `main` → powrót do stanu bramki            |
| 5. Wdrożenie     | Wersję produkcyjną                                                  | Vercel → _Deployments_ → poprzednie wdrożenie → _Instant Rollback_ (sekundy), potem `git revert` na `main`, żeby kod zgadzał się z produkcją                  |

Od etapu 4 dochodzi poziom reguł: każdy zestaw reguł jest wersjonowany, ma datę
obowiązywania i można wrócić do poprzedniej wersji (PLAN.md, E6-07).

## Procedura awaryjna

1. Błąd na produkcji → _Instant Rollback_ w Vercelu.
2. `git revert` błędnego commita na gałęzi, PR, zielone CI, scalenie.
3. Projekt wzorcowy odtwarzający błąd w `tests/wzorcowe/` — żeby nie wrócił.
4. Wpis w `docs/DZIENNIK.md`: co się stało, przyczyna, poprawka.
