# api/

Funkcje serverless: proxy ULDK (etap 4), analityka i zgłoszenia błędów (E5-05, ADR-037), doradca AI (etap 6). Klucze API tylko w zmiennych środowiskowych serwera.

- **Właściciel:** `inzynier-serwera`

## Zmienne środowiskowe (E5-05)

`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (liczniki), `PLANER_PANEL_TOKEN` (panel `/panel/`),
`GITHUB_TOKEN`, `GITHUB_REPO` (`owner/repo`; zgłoszenia), opcjonalnie `PLANER_ORIGIN`.
