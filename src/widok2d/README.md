# src/widok2d

Rzut 2D w SVG: wymiary, przyciąganie, strefy, eksport w skali.

- **Właściciel:** `inzynier-widoku-2d`
- **Zasada warstwy:** Tylko czyta projekt i wysyła operacje.

Granice warstw wymusza ESLint (`eslint.config.js`, ADR-003).

## Etap 22 — planowane pliki (ADR-051; tylko leniwe kawałki, bez statycznego importu z `index`)

- `dxf.ts` — eksport DXF R12 ASCII w `ANSI_1250` (E22-09a).
- `protokolPdf.ts`, `wpisyPdf.ts`, `raportPostepuPdf.ts` — PDF protokołów, wpisów kierownika i raportu
  postępu (E22-04b, E22-05b, E22-08c).
- `warstwyRzutu.ts` — warstwy rysunku (E22-10a): typ `WarstwaRzutu`, preferencja urządzenia
  `planer-dzialki:warstwy-rzutu` (`{"v":1,"w":[…widoczne]}`), `czyWarstwaWidoczna`, `wczytajWarstwyRzutu`,
  `zapiszWarstwyRzutu`. **Poza startem** (start.test.ts); `Rzut` dostaje tylko prop `ukryteWarstwy`
  (na ekranie działa `siatka`; meble, podkład i wymiary ręczne chowa wywołujący propami).
- `lancuchyWewnetrzne.ts` — łańcuchy wymiarów wewnętrznych pomieszczeń (od lica do lica, otwory w łańcuchu).
- `kreskowanie.ts` — kreskowanie ścian wg rodzaju: zewnętrzne (nośne) 45°, działowe 135° (model nie zna
  materiału ani nośności ścian działowych); legenda w PDF rzutu (`OpcjeRzutuPdf.kreskowanie`), warstwa
  `KRESKOWANIE_K<n>` w DXF.
- Warstwa `widok2d` może czytać `budowa` i `koszty` (ADR-003).
