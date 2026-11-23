/**
 * Warstwy widoczności rzutu (E22-10a, ADR-051 p. 14): preferencja urządzenia, nie projektu —
 * jak motyw (ADR-021). Nie trafia do pliku projektu, historii ani migawek. Domyślnie rzut jak
 * dotąd: wszystkie warstwy poza `wymiary-wewnetrzne` (nowe — włącza je użytkownik).
 */
export type WarstwaRzutu =
  'meble' | 'wymiary' | 'wymiary-wewnetrzne' | 'siatka' | 'strefy' | 'podklad' | 'opisy';

export const WARSTWY_RZUTU: readonly WarstwaRzutu[] = [
  'meble',
  'wymiary',
  'wymiary-wewnetrzne',
  'siatka',
  'strefy',
  'podklad',
  'opisy',
];

export const KLUCZ_WARSTW_RZUTU = 'planer-dzialki:warstwy-rzutu';

/** Surowy zapis preferencji z pamięci urządzenia; `null` — brak, niedostępna pamięć (`SecurityError`). */
export function odczytajZapisWarstw(pamiec?: Pick<Storage, 'getItem'>): string | null {
  try {
    return (pamiec ?? localStorage).getItem(KLUCZ_WARSTW_RZUTU);
  } catch {
    return null;
  }
}

/**
 * Czy warstwa jest widoczna wg surowego zapisu (`{"v":1,"w":[…]}`). Brak zapisu albo zapis innej
 * wersji — domyślnie (wszystko poza `wymiary-wewnetrzne`). Jedno źródło prawdy dla rzutu na
 * ekranie (bez parsowania JSON w JS startowym), PDF i DXF.
 */
export function czyWarstwaWidoczna(zapis: string | null, warstwa: WarstwaRzutu): boolean {
  return zapis?.startsWith('{"v":1,"w":[')
    ? zapis.includes(`"${warstwa}"`)
    : warstwa !== 'wymiary-wewnetrzne';
}

/** Widoczne warstwy z pamięci urządzenia (patrz `czyWarstwaWidoczna`); nieznane nazwy są pomijane. */
export function wczytajWarstwyRzutu(pamiec?: Pick<Storage, 'getItem'>): ReadonlySet<WarstwaRzutu> {
  const zapis = odczytajZapisWarstw(pamiec);
  return new Set(WARSTWY_RZUTU.filter((w) => czyWarstwaWidoczna(zapis, w)));
}

/** Zapis widocznych warstw; `false`, gdy pamięć jest niedostępna lub pełna. */
export function zapiszWarstwyRzutu(
  pamiec: Pick<Storage, 'setItem'> | undefined,
  widoczne: ReadonlySet<WarstwaRzutu>,
): boolean {
  try {
    pamiec?.setItem(
      KLUCZ_WARSTW_RZUTU,
      JSON.stringify({ v: 1, w: WARSTWY_RZUTU.filter((w) => widoczne.has(w)) }),
    );
    return pamiec !== undefined;
  } catch {
    return false;
  }
}
