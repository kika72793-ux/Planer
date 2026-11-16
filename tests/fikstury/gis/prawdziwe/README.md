# Nagrania z usług GUGiK (E11-08, 2026-11-13)

Pliki z tego katalogu to nagrania techniczne (capabilities, kafel, krótkie odpowiedzi NMT) albo
pliki o **strukturze** prawdziwych odpowiedzi z wartościami zastąpionymi przykładowymi
(`kimpzp-info-*`, `uldk-xy-struktura.txt`). Bez danych osób; z capabilities usunięto dane kontaktowe.

| Plik                      | Źródło                                                                                                                                                                                         |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `orto-capabilities.xml`   | `https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMTS/StandardResolution?SERVICE=WMTS&REQUEST=GetCapabilities&VERSION=1.0.0`                                                              |
| `uslugi-prawdziwe.json`   | macierz EPSG:2180 z powyższych capabilities w formacie `dane/gis/uslugi.json` (skala zaokrąglona do 8 miejsc)                                                                                  |
| `kafel-14-2687-3963.jpg`  | `…/StandardResolution?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTOFOTOMAPA&STYLE=default&FORMAT=image/jpeg&TILEMATRIXSET=EPSG:2180&TILEMATRIX=EPSG:2180:14&TILEROW=2687&TILECOL=3963` |
| `nmt-*.txt`               | `https://services.gugik.gov.pl/nmt/?request=GetHByPointList&list=…` oraz `GetHByXY&x=486000&y=637000`                                                                                          |
| `kimpzp-capabilities.xml` | `https://mapy.geoportal.gov.pl/wss/ext/KrajowaIntegracjaMiejscowychPlanowZagospodarowaniaPrzestrzennego?SERVICE=WMS&REQUEST=GetCapabilities&VERSION=1.3.0`                                     |

## Rozbieżności względem założeń (ADR-045) i co z nimi zrobiono

- WMTS: warstwa `ORTOFOTOMAPA` (nie `ORTO`; usługa ignoruje nazwę warstwy), kafle **512 px**, narożnik
  `850000.0 100000.0` (północ, wschód — potwierdzone porównaniem z WMS: przesunięcie o 1 m daje
  4-krotnie większą różnicę obrazu), 17 poziomów (0–16), skala × 0,28 mm — potwierdzona; rozdzielczość
  poziomu 14 ≈ 0,26 m/px. `ScaleDenominator` w capabilities ma zapis wykładniczy (`3.0238155714285716E7`).
- NMT: ścieżka i parametry bez zmian; odpowiedź `text/html`, wpisy „x y h” po przecinku, **x = północ**
  (zamiana osi daje inną wysokość); brak danych = `0.0` (nie `-9999`); powtórzony punkt → czwarte pole;
  URL > ok. 8 kB → 414 (partie po 500 punktów mieszczą się: ~7 kB).
- KIMPZP: `integracja.gugik.gov.pl/cgi-bin/…` odsyła 302 na `mapy.geoportal.gov.pl/wss/ext/…`; warstwa
  `wektor-pow` jest `queryable="0"` (zapytania o punkt idą do `wektor-str`); `GetMap` dla większości
  gmin kończy się 302 na serwer gminy (host spoza białej listy → 503), dla pozostałych zwraca pusty PNG;
  `GetFeatureInfo` zwraca format gminy (XML ROWSET/ROW z `Content-Type: text/html`, tabela kolumnowa
  ArcGIS, tabele MapServer, zwykły tekst „brak …”) niezależnie od `INFO_FORMAT`.
- ULDK: format zgodny z `api/_uldk` (status `0`, linia `SRID=2180;WKT|teryt|numer|obręb|gmina|powiat|województwo`,
  WKT: wschód, północ; `-1 brak wyników`).

Rozszerzenie `.odp` (odpowiedź) mają odpowiedzi HTML o niepoprawnej składni (jak w usłudze), których
nie przetwarza Prettier.
