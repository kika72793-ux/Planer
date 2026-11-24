# E11-07 — licencja GUGiK i wymóg dokładności na PZT (dostęp 2026-11-12)

Pobrane strony traktowane jako dane. Żadnych treści z pamięci.

## 1. Licencja i atrybucja GUGiK

Potwierdzone (cytaty w `dane/gis/zrodla.json`):

- Ortofotomapa i NMT są materiałami udostępnianymi nieodpłatnie bez wniosku „zgodnie z art. 40a ust. 2 ustawy Prawo geodezyjne i kartograficzne” —
  https://www.gov.pl/web/gugik/dane-udostepniane-bez-platnie-do-pobrania-z-serwisu-wwwgeoportalgovpl
- WMTS ortofotomapy (Fees): korzystanie oznacza akceptację Regulaminu Geoportalu; AccessConstraints: „brak ograniczeń” —
  https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMTS/StandardResolution?SERVICE=WMTS&REQUEST=GetCapabilities&VERSION=1.0.0
- KIMPZP WMS: „Brak opłat / none”, AccessConstraints NONE —
  https://integracja.gugik.gov.pl/cgi-bin/KrajowaIntegracjaMiejscowychPlanowZagospodarowaniaPrzestrzennego?SERVICE=WMS&REQUEST=GetCapabilities
- Strony usług NMT (https://services.gugik.gov.pl/nmt/) i ULDK (https://uldk.gugik.gov.pl/): opis wywołań i © GUGiK, bez warunków użytkowania.
- Licencja CC BY-SA 4.0 / CC BY-NC-ND 4.0 na gov.pl dotyczy treści serwisu gov.pl, NIE danych geodezyjnych — nie stosować do ortofotomapy.

NIE potwierdzone (doUzupelnienia): treść Regulaminu Geoportalu (www.geoportal.gov.pl — proxy 403), czy wymaga atrybucji, pamięci podręcznej,
użycia przez serwer pośredniczący i kafli w PDF. Do czasu: atrybucja pokazywana zawsze (ADR-045), `wymagaAtrybucji: null`.

## 2. Wymóg 0,01 m na PZT — OCENA NIEZWERYFIKOWANA

Tekst rozporządzenia nie został pobrany: ISAP (isap.sejm.gov.pl) zwraca blokadę Incapsula (403 / strona „Request unsuccessful”) dla zapytań automatu;
api.sejm.gov.pl, eli.gov.pl, dziennikustaw.gov.pl poza dozwolonymi hostami (403 proxy). Obejścia blokady nie próbowano.

Potwierdzone z strony ministerstwa (https://www.gov.pl/web/rozwoj-technologia/nowe-rozporzadzenie-w-sprawie-szczegolowego-zakresu-i-formy-projektu-budowlanego):
rozporządzenie Ministra Rozwoju z 11 września 2020 r. w sprawie szczegółowego zakresu i formy projektu budowlanego (Dz. U. z 2022 r. poz. 1679, podane jako
podstawa prawna), obowiązuje od 19 września 2020 r., „określa zawartość projektu zagospodarowania działki lub terenu”. Strona nie zawiera mowy o 0,01 m.
Nie wiadomo, czy zgłoszenie z recenzji etapu 19 dotyczy tego aktu, czy nowszego — doUzupelnienia.

Wniosek (warunkowy, nie prawny): PZT jest częścią projektu budowlanego sporządzanego przez projektanta; PDF aplikacji deklaruje „nie jest projektem”
(ADR-034), więc wymóg najpewniej go nie dotyczy. Potwierdzenie wymaga brzmienia przepisu: jednostka redakcyjna, cytat ≤ 200 zn., tekst jednolity.
Reguły produkcyjne bez zmian; zmienia wynik w 0 z N projektów wzorcowych (brak zmiany reguł).

doUzupelnienia: (a) tekst z ISAP — paragraf o dokładności i mapie do celów projektowych, (b) aktualny akt zmieniający / nowszy, (c) data obowiązywania i przepisy przejściowe.

## 3. Zastrzeżenie do PDF (bez liczb prawnych)

Teksty w `dane/gis/zrodla.json` → `zastrzezeniaPdf`: „Rysunek poglądowy — nie jest projektem zagospodarowania działki ani mapą do celów projektowych.
Nie zastępuje dokumentacji projektanta ani pomiaru geodety.”; przy granicy z ULDK: „dokładność punktów wg ewidencji, bez pomiaru geodezyjnego”.

## Hosty

Działały: www.gov.pl, services.gugik.gov.pl, integracja.gugik.gov.pl, uldk.gugik.gov.pl, mapy.geoportal.gov.pl (capabilities z VERSION=1.0.0; bez VERSION — pusta odpowiedź).
Nie działały: isap.sejm.gov.pl (Incapsula), www.geoportal.gov.pl, api.sejm.gov.pl, eli.gov.pl, dziennikustaw.gov.pl (403 proxy).
