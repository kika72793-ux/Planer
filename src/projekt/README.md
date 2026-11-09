# src/projekt

Model danych projektu (schemat Zod), operacje, historia zmian (cofnij/ponów), magazyn stanu (`zustand/vanilla`).

- **Właściciel:** `inzynier-geometrii`
- **Zasada warstwy:** Importuje `wspolne`, `geometria`. Bez Reacta i Three.js.

Granice warstw wymusza ESLint (`eslint.config.js`, ADR-003).

## Wysokości dachu (E3-02, ADR-022)

`dach.ts`: `height` obiektu to wysokość ścian (wiata, altana — słupów). Spód połaci o spadku k
jest płaszczyzną zakotwiczoną na prostej ściany k na wysokości `height`
(h = `height` + tan(`pitch`) · d, d do wnętrza, ujemne na okapie). `wysokoscPolaci`,
`wysokoscDachu` (dwu- i czterospadowy — minimum po połaciach), `zakresWysokosciDachu`
(`okap`, `kalenica`), `wysokoscCalkowita` (= `kalenica + GRUBOSC_DACHU`, 200 mm pionowo; bez
dachu — `height`). Wyniki w mm, liczby rzeczywiste (wartości pochodne, nie zapisywane); układ
lokalny, więc obrót nie zmienia wysokości.

## Zieleń (E3-03, ADR-023)

Drzewo `tree` (`kind` `deciduous`/`conifer`, `height` ≤ 60 000 mm) i krzew `shrub`
(`height` ≤ 10 000 mm), kategoria `zielen`. Korona — koło wpisane w `size` (`czyOkragly`),
więc rzut, pole, odległości i zaznaczanie liczą się od korony; zieleń nie wlicza się do
zabudowy. Pień — `srednicaPnia` / `pienDrzewa` w `obiekty.ts` (założenie modelu, nie pole
schematu): jedno źródło dla 2D, 3D i kolizji.

## Import granicy z ULDK (E4-02, ADR-028)

`importUldk.ts`: `importujGraniceUldk(wkt, parcelId)` → operacja `setParcel` (schemat 9):
granica w mm względem pierwszego narożnika, CCW, bez duplikatów i punktów współliniowych
(< `TOLERANCJA_WSPOLLINIOWOSCI` = 10 mm), `origin2180` = [wschód, północ] w mm, `north` z
zbieżności południków. Otwory — pominięte z ostrzeżeniem; kilka części — błąd.

## Meble (E15-01, ADR-040)

`meble.ts`: geometria mebla w układzie lokalnym domu — `obrysMebla` (rzut `size` obrócony o `rot`
wokół `pos`; `mirror` nie zmienia obrysu), `punktMebla` (punkt bryły z odbiciem), `srodekMebla`,
`obrysMeblaNaDzialce`, `obrocWokolSrodka` (nowe `pos` w mm całkowitych; ciągi obrotów o 90°/180°
wracają dokładnie, inne kąty — dryf ≤ 0,71 mm na krok), `noweIdMebla` / `idElementowDomu` (wspólna
przestrzeń nazw domu). Operacje: `setFurniture` (dodaje / zastępuje / przenosi, limit 150 na
kondygnację), `removeFurniture`, `setInteriorStyle`; `removeFloor` usuwa meble razem z kondygnacją.
