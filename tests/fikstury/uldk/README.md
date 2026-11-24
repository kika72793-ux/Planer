# Fikstury ULDK — PRZYKŁADOWE, nie pobrane z GUGiK

Odpowiedzi w `tests/jednostkowe/api/uldk.test.ts` są wzorowane na dokumentacji ULDK
(ADR-027), nie nagrane z żywej usługi (środowisko budowy nie miało dostępu do
uldk.gugik.gov.pl). Weryfikacja na żywo: otwarta sprawa w `docs/DZIENNIK.md`.

## `dzialki-syntetyczne.json` (E4-02) — SYNTETYCZNE, nie z ewidencji

Dziesięć kształtów o realistycznych współrzędnych EPSG:2180 (kolejność WKT: wschód, północ)
w różnych regionach (Warszawa, Kraków, Gdańsk, Poznań, Wrocław, Lublin, Białystok, Szczecin,
Rzeszów, Zakopane). Nazwa regionu tylko opisuje położenie — to **nie są** działki z ULDK ani
pola z ewidencji gruntów. `poleEwidencyjneM2` policzono ręcznie (wzory w polu `uwagi`) dla
geometrii zapisanej w WKT. Kryterium E4-02 na 10 prawdziwych działkach (pole z ewidencji)
pozostaje otwarte do nagrania odpowiedzi ULDK (właściciel).
