# api/

Funkcje serverless: proxy ULDK (etap 4), analityka i zgłoszenia błędów (E5-05, ADR-037), doradca AI (etap 6). Klucze API tylko w zmiennych środowiskowych serwera.

- **Właściciel:** `inzynier-serwera`

## Zmienne środowiskowe (E5-05)

`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (liczniki), `PLANER_PANEL_TOKEN` (panel `/panel/`),
`GITHUB_TOKEN`, `GITHUB_REPO` (`owner/repo`; zgłoszenia), opcjonalnie `PLANER_ORIGIN`.

## Adres klienta do limitu zapytań (E23-07, rewizja po recenzji etapu 23)

Funkcja `adresKlienta(request)` w `api/_wspolne/odpowiedz.ts` jest jedynym miejscem, z którego
funkcje `api/` biorą adres do limitu. Kolejność (pierwszy nagłówek z poprawnym adresem IP wygrywa):

1. `x-nf-client-connection-ip` — Netlify ustawia adres połączenia TCP; klient go nie podrobi.
2. `x-vercel-forwarded-for`, potem `x-real-ip` — Vercel ustawia je sam i nadpisuje wartości klienta.
3. **ostatni** wpis `x-forwarded-for` — dopisuje go najbliższy zaufany proxy. Wpisy przed nim podaje
   klient, więc pierwszego wpisu nie wolno brać.

Brak wszystkich nagłówków → `nieznany` (jeden wspólny kubełek). Poza Netlify i Vercelem (np. lokalnie,
za nieznanym pośrednikiem) nagłówki pochodzą od klienta i limit jest miękki. Adres służy wyłącznie do
liczenia zapytań i nie jest zapisywany (RODO). Testy: `tests/jednostkowe/api/adres-klienta.test.ts`.
