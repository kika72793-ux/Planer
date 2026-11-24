# Wdrożenie, kontrola jakości i wycofywanie zmian

## Środowiska

| Środowisko | Skąd                                                                | Kto ma dostęp                                              |
| ---------- | ------------------------------------------------------------------- | ---------------------------------------------------------- |
| Lokalne    | `npm run dev` (http://localhost:5173)                               | programista                                                |
| Podgląd    | wdrożenie gałęzi roboczej i każdego pull requesta (Netlify, Vercel) | właściciel repozytorium                                    |
| Produkcja  | gałąź `main`                                                        | użytkownicy (adres publiczny — **kod pozostaje prywatny**) |

Hosting: dziś produkcja i podglądy są planowane na **Netlify** (`netlify.toml`, dokumentacja poniżej).
Vercel (`vercel.json`) pozostaje alternatywą: tam funkcje `api/` działają w natywnym formacie. Na Netlify
funkcje są opakowane w `netlify/functions/` i **jeszcze nie sprawdzone na platformie** (patrz „Stan”).

## Kontrole jakości

Każda zmiana przechodzi te same kontrole w trzech miejscach:

1. **Lokalnie przed wypchnięciem** — hook `.githooks/pre-push` uruchamia `npm run weryfikuj`
   (lint, formatowanie, typy, testy jednostkowe z progami pokrycia, build). Hook włącza
   `npm install` (skrypt `prepare`).
2. **W CI** (`.github/workflows/ci.yml`) — to samo plus testy e2e na desktopie i telefonie (4 shardy).
3. **Przed scaleniem do `main`** — wymagane zielone CI (ochrona gałęzi, patrz niżej).

Progi pokrycia testami (`vitest.config.ts`): `src/wspolne` 100% (linie, funkcje, gałęzie, instrukcje),
`src/projekt`, `src/zapis`, `src/geometria`, `src/reguly` i `api/_uldk|_gis|_analityka` ≥ 95% linii
(gałęzie ≥ 90%), `strony.ts` ≥ 95% linii. Obniżenie progu wymaga decyzji w `docs/DECYZJE.md`.

## Zmienne środowiskowe

Źródła: `api/` (`process.env`), `api/_analityka/magazyn.ts` (przekazany obiekt `env`), `strony.ts` i
`vite.config.ts` (adres strony), `netlify.toml`, `src/` (`import.meta.env.VITE_*`). Test
`tests/jednostkowe/wdrozenie/dokumentacja.test.ts` pilnuje, że każda z nich jest wymieniona w tym pliku.

### Ustawiane przez właściciela (w panelu hostingu, nigdy w repozytorium)

| Zmienna                    | Czyta                                                                                     | Wymagana                      | Do czego                                                                       | Uwagi                                                                                                                                                            |
| -------------------------- | ----------------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VITE_ADRES_STRONY`        | `strony.ts`, `vite.config.ts` (build)                                                     | przed publikacją              | adres produkcyjny strony: `canonical`, `sitemap.xml`, `robots.txt`, `og:url`   | Czytana **podczas budowania** — zmiana wymaga nowego builda. Wartość bez `.example`, bez końcowego `/`. Lokalnie: tylko ostrzeżenie. Patrz „Adres strony” niżej. |
| `PLANER_ORIGIN`            | `api/uldk.ts`, `api/gis.ts`, `api/statystyki.ts`, `api/zdarzenie.ts`, `api/zgloszenie.ts` | tak, dla produkcji i podglądu | nagłówek `Access-Control-Allow-Origin` — adres aplikacji, która może wołać API | Bez zmiennej nagłówek CORS nie jest wysyłany. Podać adres dokładnie tego środowiska (np. adres podglądu dla podglądu).                                           |
| `UPSTASH_REDIS_REST_URL`   | `api/_analityka/magazyn.ts`                                                               | do analityki                  | adres bazy Upstash Redis (REST)                                                | Musi zaczynać się od `https://`. Bez pary z tokenem analityka nie zapisuje (`magazynZEnv` zwraca brak magazynu).                                                 |
| `UPSTASH_REDIS_REST_TOKEN` | `api/_analityka/magazyn.ts`                                                               | do analityki                  | token do bazy Upstash                                                          | Sekret. Para z `UPSTASH_REDIS_REST_URL`.                                                                                                                         |
| `PLANER_PANEL_TOKEN`       | `api/statystyki.ts`                                                                       | do panelu `/panel/`           | token dostępu do statystyk                                                     | Sekret. Bez zmiennej (lub bez magazynu) panel odpowiada 503 „Panel niedostępny”.                                                                                 |
| `GITHUB_TOKEN`             | `api/zgloszenie.ts`                                                                       | do zgłoszeń błędów            | token GitHub z uprawnieniem „Issues: write” do jednego repozytorium            | Sekret. Bez zmiennej zgłoszenia odpowiadają 503.                                                                                                                 |
| `GITHUB_REPO`              | `api/zgloszenie.ts`                                                                       | do zgłoszeń błędów            | repozytorium zgłoszeń w formacie `owner/repo`                                  | Walidowane wyrażeniem regularnym; zły format = 503.                                                                                                              |

### Ustawiane przez platformę (nie wpisujemy ich ręcznie)

Netlify i Vercel same ustawiają te zmienne; `strony.ts` (`decyzjaAdresu`) czyta je, gdy
`VITE_ADRES_STRONY` nie jest podana albo wskazuje domenę `.example`.

| Zmienna                         | Platforma | Znaczenie                                                   |
| ------------------------------- | --------- | ----------------------------------------------------------- |
| `NETLIFY`                       | Netlify   | `true` na hostingu Netlify (warunek „budujemy na hostingu”) |
| `CONTEXT`                       | Netlify   | `production` dla gałęzi `main`; inaczej podgląd             |
| `URL`                           | Netlify   | główny adres strony (używany na produkcji)                  |
| `DEPLOY_PRIME_URL`              | Netlify   | adres konkretnego wdrożenia / podglądu                      |
| `VERCEL`                        | Vercel    | `1` na hostingu Vercel                                      |
| `VERCEL_ENV`                    | Vercel    | `production` albo `preview`                                 |
| `VERCEL_URL`                    | Vercel    | adres wdrożenia (podgląd)                                   |
| `VERCEL_PROJECT_PRODUCTION_URL` | Vercel    | główny adres projektu (produkcja)                           |

### Ustawiane w pliku konfiguracyjnym (nie sekrety)

| Zmienna        | Gdzie                                  | Wartość |
| -------------- | -------------------------------------- | ------- |
| `NODE_VERSION` | `netlify.toml` (`[build.environment]`) | `22`    |

### Tylko CI i testy (nie wpływają na aplikację wdrożoną)

`CI` (Playwright: liczba powtórzeń, raport, `forbidOnly`), `PLANER_DYMNE` (dymne przeglądarki WebKit i Firefox),
`PLANER_CSP_DIST` (katalog z buildem dla testu nagłówków), `FOTOREALIZM_ZRZUT` (zapis zrzutu w teście
fotorealizmu). Wbudowane w Vite `MODE`, `PROD`, `DEV` nie są zmiennymi do ustawiania — Vite ustawia je sam.

### Adres strony

- **Lokalnie i w CI:** brak `VITE_ADRES_STRONY` → adres zastępczy i ostrzeżenie w logu budowania.
- **Podgląd na hostingu** (`NETLIFY=true` lub `VERCEL=1`, kontekst inny niż produkcja): adres wdrożenia z platformy
  (`DEPLOY_PRIME_URL`, `VERCEL_URL`) z ostrzeżeniem. Podgląd nie wymaga domeny.
- **Produkcja na hostingu bez `VITE_ADRES_STRONY`:** adres platformy (`URL` albo `VERCEL_PROJECT_PRODUCTION_URL`)
  z ostrzeżeniem `[planer]` w logu. Budowanie **kończy się błędem** tylko wtedy, gdy platforma też nie podaje adresu.
- **Przed publikacją** ustaw własną domenę w `VITE_ADRES_STRONY` i sprawdź w logu brak ostrzeżenia `[planer]`.

## Nagłówki i mapy źródeł

- **Nagłówki bezpieczeństwa** (CSP, HSTS, `Permissions-Policy`, `Referrer-Policy`, cache) mają jedno źródło: `naglowki.json`.
  Build generuje z niego `dist/_headers` (Netlify) i sprawdza, czy `vercel.json` ma te same nagłówki; jeśli nie —
  przerywa budowanie. Po zmianie `naglowki.json` albo hashy skryptów w `index.html` uruchom
  `npm run naglowki:vercel`. Nie dopisuj `[[headers]]` do `netlify.toml`.
- **Hashe skryptów** w CSP liczy build z `dist/index.html`; test `tests/e2e/naglowki-csp.spec.ts` sprawdza zgodność.
- **Mapy źródeł** (`sourcemap: 'hidden'`) są przenoszone z `dist/` do `dist-mapy/` (artefakt CI `mapy-zrodel`,
  nie publikowany). Reguła w `netlify.toml` odpowiada 404 na `/assets/*.map`.
- **Strona produktu:** `robots.txt`, `sitemap.xml`, `o-planerze/`, `404.html`, `og:image`. Szablony
  polityki prywatności i regulaminu są oznaczone jako wymagające weryfikacji przez prawnika.

## Najszybszy podgląd (5 minut, za darmo, bez zmiennych)

Aplikacja działa w przeglądarce i nie potrzebuje serwera ani kont. Do obejrzenia wystarczy darmowy plan Netlify
**bez żadnych zmiennych środowiskowych**: funkcje `/api/*` wtedy działają tylko z tej samej domeny (bez `PLANER_ORIGIN`),
analityka i „Zgłoś problem” same się wyłączają (brak `UPSTASH_*`, `GITHUB_*`), a adres kanoniczny bierze adres
Netlify. Kroki: 1 → 5 z listy niżej (konto, dostęp **tylko** do `kika72793-ux/Planer`, import, gałąź
`claude/planer-dzialki-spec-roadmap-shjiyy`, wartości z `netlify.toml`), pomiń krok 6, potem 7 (_Deploy_) i 9 (adres).
Zmienne z kroku 6 dodasz później, gdy będą potrzebne zgłoszenia i statystyki.

## Podgląd na Netlify krok po kroku

Dla właściciela. Nazwy przycisków w panelu Netlify mogą się nieco różnić; konfiguracja budowania jest w `netlify.toml`,
więc formularz ją podpowie.

1. **Konto.** Załóż konto na netlify.com (np. logowanie kontem GitHub). Wybierz plan darmowy, jeśli wystarcza.
2. **Dostęp do repozytorium.** Podczas łączenia z GitHubem Netlify poprosi o instalację aplikacji „Netlify”.
   Wybierz _Only select repositories_ i zaznacz **wyłącznie** `kika72793-ux/Planer` (repozytorium prywatne —
   nie dawaj dostępu do wszystkich repozytoriów).
3. **Nowa strona.** _Add new project_ → _Import an existing project_ → _GitHub_ → repozytorium `kika72793-ux/Planer`.
4. **Gałąź.** W polu _Branch to deploy_ wybierz `claude/planer-dzialki-spec-roadmap-shjiyy`
   (produkcja to `main` — dodasz ją osobno po scaleniu).
5. **Polecenie i katalog.** Wartości powinny być takie, jak w `netlify.toml`, i je zostawić:
   - _Base directory_: puste (katalog główny repozytorium, tam leży `netlify.toml`);
   - _Build command_: `npm run build`;
   - _Publish directory_: `dist`;
   - _Functions directory_: `netlify/functions` (funkcje są w formacie Netlify, wrapery wokół `api/`).
6. **Zmienne.** Przed pierwszym wdrożeniem, w _Add environment variables_ (w ustawieniach strony:
   _Project configuration → Environment variables_), dodaj zmienne z tabeli „Ustawiane przez właściciela”.
   Dla podglądu wystarczy: `PLANER_ORIGIN` (adres podglądu), `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`,
   `PLANER_PANEL_TOKEN`, `GITHUB_TOKEN`, `GITHUB_REPO`. Tokeny zaznacz jako sekrety (_Contains secret values_).
   `VITE_ADRES_STRONY` na podglądzie można pominąć (wtedy adres podglądu z platformy).
7. **Pierwsze wdrożenie.** _Deploy_ (lub _Trigger deploy_). W karcie _Deploys_ otwórz log i sprawdź:
   build przeszedł, nie ma błędu `[planer]` o adresie, pojawiło się `dist/_headers`.
8. **Podglądy gałęzi.** _Site configuration → Build & deploy → Continuous deployment → Branch deploys_: włącz dla
   `claude/planer-dzialki-spec-roadmap-shjiyy` (albo _All_). Każde kolejne wypchnięcie tej gałęzi da nowe wdrożenie.
9. **Adres.** Skopiuj adres wdrożenia z karty _Deploys_ (w formie `https://…netlify.app`). Ten adres wpisz w sekcję
   „Test na telefonie” zamiast znacznika `[WSTAW ADRES PODGLĄDU]` i przekaż prowadzącemu.
10. **Szybki test funkcji.** Otwórz `https://<adres>/api/gis` — ma odpowiedzieć kodem z `api/` (nie 404 z platformy). Otwórz `https://<adres>/o-planerze/` — strona produktu. `https://<adres>/assets/x.map` ma dać 404.
11. **Telefon.** Przejdź punkty z „Test na telefonie” poniżej.
12. **Wycofanie.** _Deploys_ → wybierz poprzednie wdrożenie → _Publish deploy_ (sekundy). Potem `git revert` na gałęzi
    (poziom 5 w tabeli niżej).

Otwarte: funkcje `netlify/functions/*.ts` nie były jeszcze sprawdzone na platformie (brak dostępu z środowiska
pracy). Przy pierwszym podglądzie sprawdź punkt 10 i wpisz wynik do dziennika.

## Lista kontrolna przed publikacją

Przed każdym podłączeniem nowej domeny albo przed przełączeniem produkcji:

- [ ] Własna domena w `VITE_ADRES_STRONY` (bez `.example`); w logu budowania brak ostrzeżenia `[planer]`.
- [ ] Wszystkie zmienne z tabeli „Ustawiane przez właściciela” ustawione dla właściwego środowiska; tokeny jako sekrety.
- [ ] Brak sekretów w repozytorium (`git grep -i token` nie pokazuje wartości), `.env*` w `.gitignore`.
- [ ] Nagłówki: `dist/_headers` zgodny z `naglowki.json`; `vercel.json` zgodny (po zmianie `npm run naglowki:vercel`);
      test `tests/e2e/naglowki-csp.spec.ts` zielony.
- [ ] `/assets/*.map` odpowiada 404 (mapy nie są publikowane).
- [ ] Funkcje odpowiadają (`/api/gis`, `/panel/` z tokenem); zgłoszenie błędu trafia do GitHuba na podglądzie.
- [ ] Test na telefonie (poniżej) wykonany, wyniki zapisane w dzienniku.
- [ ] Polityka prywatności i regulamin zweryfikowane przez prawnika; znacznik „Szablon” usunięty ze stron.
- [ ] Zestawy przepisów (`reguly/WT-2024.json`, `reguly/PB-procedury.json`, `reguly/VAT.json`) — dziś puste:
      publikacja nie obiecuje sprawdzania przepisów, dopóki nie są uzupełnione ze źródłami z datą obowiązywania.
- [ ] Cennik (`dane/ceny/cennik.json`) — dziś bez cen; kosztorys pokazuje pusty stan.
- [ ] `npm run weryfikuj` i `npm run e2e` zielone lokalnie (CI — patrz niżej).
- [ ] Ochrona gałęzi `main` ustawiona (patrz niżej); produkcja z gałęzi `main`.
- [ ] Znany sposób wycofania: poprzednie wdrożenie na hostingu (poziom 5).

## Test na telefonie

Wykonaj to raz po większej zmianie (rozszerzenie ADR-025). Najlepiej na średnim telefonie z Androidem
i, jeśli masz, na iPhonie albo iPadzie. Potrzebny jest adres podglądu: **[WSTAW ADRES PODGLĄDU]**
(bez niego punkty 1–3 i 12 nie zadziałają). Wynik każdego punktu zapisz: działa / nie działa / uwagi (i model telefonu).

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

## Stan CI i czas e2e

- **CI na GitHubie nie startuje** — konto nie ma aktywnej płatności / limitu minut Actions dla prywatnego repozytorium
  (plan Free: 2000 min/mies.; jeden przebieg trwa kilka minut). Do odblokowania: płatność po stronie właściciela.
  Do tego czasu jakość pilnujemy lokalnie: `npm run weryfikuj` (hook `pre-push`) i pełne `npm run e2e` przed wypchnięciem.
- **Workflow:** `ci.yml` — weryfikacja (lint, format, typy, testy z pokryciem, build, mapy źródeł jako artefakt),
  e2e desktop + telefon w 4 shardach, dymne WebKit i Firefox (`PLANER_DYMNE`). `nocne.yml` — pełne e2e
  każdej nocy (`cron`) i na żądanie.
- **Czas e2e:** pełny przebieg lokalny trwa rzędu kilkunastu minut (w dzienniku odnotowano 19 min przy ok. 600 testach);
  czas rośnie z liczbą testów — w CI dzielony na shardy.
- **Po odblokowaniu płatności:** uruchom CI na gałęzi, sprawdź zielone joby i wpisz wynik do dziennika.

## Podłączenie hostingu — Vercel (alternatywa)

Gdy wybierzesz Vercel zamiast Netlify (np. żeby `api/` działało w natywnym formacie):

1. vercel.com → _Add New Project_ → import `kika72793-ux/Planer` (dostęp tylko do tego repozytorium).
2. Framework: **Vite**; build: `npm run build`; katalog wynikowy: `dist`; Node.js 22.
3. _Production Branch_: `main`. Podglądy pull requestów włączają się same.
4. Zmienne z tabeli (w _Environment Variables_ Vercela). Pliki `.env*` są w `.gitignore`.

## Ochrona gałęzi `main` (do zrobienia przez właściciela)

GitHub → _Settings → Branches → Add branch ruleset_ dla `main`:

- wymagaj pull requesta przed scaleniem;
- wymagaj zielonych kontroli: `Lint, typy, testy jednostkowe, build` i `Testy e2e (desktop + telefon)`
  (po odblokowaniu płatności, patrz wyżej);
- blokuj wymuszone wypychanie (_force push_) i usuwanie gałęzi.

## Wycofywanie zmian — pięć poziomów

| Poziom           | Co wycofujemy                                                       | Jak                                                                                                                                                                     |
| ---------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Edycja        | Pojedyncze zmiany w projekcie                                       | **Cofnij / Ponów** (Ctrl+Z, Ctrl+Shift+Z), do 200 kroków                                                                                                                |
| 2. Projekt       | Wczytanie pliku, przywrócenie wersji, migrację, później import ULDK | **Historia wersji** — migawka powstaje automatycznie przed każdą z tych akcji, a także co 10 min (20 ostatnich)                                                         |
| 3. Format danych | Zmianę schematu                                                     | Migracje `schemaVersion` nie nadpisują oryginału; kopia sprzed migracji trafia do migawek. Migracji po wydaniu nie zmieniamy — błąd naprawia kolejna migracja           |
| 4. Kod           | Zadanie lub cały etap                                               | Jedno zadanie = jeden commit z ID (`E1-04 …`) → `git revert <commit>`. Po spełnieniu bramki etapu: tag `etap-N` na `main` → powrót do stanu bramki                      |
| 5. Wdrożenie     | Wersję produkcyjną                                                  | Netlify → _Deploys_ → poprzednie wdrożenie → _Publish deploy_; na Vercelu: _Instant Rollback_ (sekundy). Potem `git revert` na `main`, żeby kod zgadzał się z produkcją |

Od etapu 4 dochodzi poziom reguł: każdy zestaw reguł jest wersjonowany, ma datę
obowiązywania i można wrócić do poprzedniej wersji (PLAN.md, E6-07).

## Procedura awaryjna

1. Błąd na produkcji → wycofanie wdrożenia na hostingu (poziom 5).
2. `git revert` błędnego commita na gałęzi, PR, zielone CI, scalenie.
3. Projekt wzorcowy odtwarzający błąd w `tests/wzorcowe/` — żeby nie wrócił.
4. Wpis w `docs/DZIENNIK.md`: co się stało, przyczyna, poprawka.
