# Fikstury GIS — PRZYKŁADOWE

Format według dokumentacji GUGiK (WMTS, NMT, KIMPZP, ULDK) — **nie pobrane z usługi**, bez danych
osób. Służą testom jednostkowym i e2e etapu 11 (ADR-045); prawdziwą usługę sprawdza osobno E11-08.

## Proxy `api/gis` (E11-01b)

`generuj.py` (bez kodu aplikacji) tworzy kafle `kafel-a.jpg`, `kafel-b.jpg`, `kafel-c.png` i teksty NMT
(`nmt-*.txt`: płaszczyzna, stożek, braki danych, zaokrąglenia, zły format). Format NMT: wpisy
„x y h” po przecinku, **x = północ, y = wschód**, brak danych = `-9999`.

## Proxy `api/gis` — KIMPZP (E11-04a)

`mpzp-capabilities.xml` (WMS 1.3.0, nazwy warstw robocze), `mpzp-info-*.html|txt`, `mpzp-info.xml`
(warianty GetFeatureInfo: tabela HTML, tekst, XML, brak planu, gmina bez usługi, treść złośliwa,
dwa plany), `mpzp-mapa.png`. `mpzp-oczekiwane.json` = wzorzec ręczny wyniku parsera dla każdego pliku.
Wszystko syntetyczne (bez danych osób); format wg dokumentacji, do weryfikacji w E11-08.

## Capabilities ortofotomapy (E11-08)

`orto-capabilities.xml` to **prawdziwe** nagranie WMTS z 2026-11-13 (kopia
`prawdziwe/orto-capabilities.xml`, z deklaracją XML na początku i komentarzem o pochodzeniu po niej;
bez danych kontaktowych): warstwa `ORTOFOTOMAPA`, kafle 512 px, `TopLeftCorner` `850000.0 100000.0`
(północ, wschód), 17 poziomów. Wzorce `gis.kafle.json`, `gis.mozaika.json`, `geoportal-dzialka.geoportal.json`
liczą skrypty `kafle-licz.py`, `mozaika-licz.py`, `geoportal-licz.py` z pełnej precyzji `ScaleDenominator`;
`dane/gis/uslugi.json` ma skale zaokrąglone do 8 miejsc (różnica położeń kafli ≪ 0,05 mm).
