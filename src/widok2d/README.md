# src/widok2d

Rzut 2D w SVG: wymiary, przyciąganie, strefy, eksport w skali.

- **Właściciel:** `inzynier-widoku-2d`
- **Zasada warstwy:** Tylko czyta projekt i wysyła operacje.

Granice warstw wymusza ESLint (`eslint.config.js`, ADR-003).

## Etap 22 — planowane pliki (ADR-051; tylko leniwe kawałki, bez statycznego importu z `index`)

- `dxf.ts` — eksport DXF R12 ASCII w `ANSI_1250` (E22-09a).
- `protokolPdf.ts`, `wpisyPdf.ts`, `raportPostepuPdf.ts` — PDF protokołów, wpisów kierownika i raportu
  postępu (E22-04b, E22-05b, E22-08c).
- `warstwyRzutu.ts` — warstwy rysunku (E22-10a).
- Warstwa `widok2d` może czytać `budowa` i `koszty` (ADR-003).
