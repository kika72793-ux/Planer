/**
 * Wersja i data budowania aplikacji (E23-10a). Wartości wstrzykuje `define` w `vite.config.ts` (z
 * `package.json` i daty budowania) i w `vitest.config.ts`; jedno źródło dla tabliczki PDF, „O Planerze”
 * w aplikacji i statycznej strony `/o-planerze/`. Test zgodności z `package.json`: `tabliczkaPdf.test.ts`.
 */
declare const __WERSJA__: string;
declare const __DATA_BUDOWANIA__: string;

export const WERSJA_APLIKACJI: string = __WERSJA__;
/** Data budowania, RRRR-MM-DD. */
export const DATA_BUDOWANIA: string = __DATA_BUDOWANIA__;
