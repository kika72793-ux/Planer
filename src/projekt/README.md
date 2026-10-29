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
