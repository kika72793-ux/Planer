import { czyPodzial, PODZIAL_DOMYSLNY } from '@/ui/rozdzielacz';

/** Widok główny aplikacji (ADR-021). */
export type WidokGlowny = '2d' | '3d' | '2d+3d';

export interface PreferencjeWidoku {
  widok: WidokGlowny;
  /** Udział rzutu 2D w podziale „2D + 3D”, % (całkowita 20…80). */
  podzial: number;
}

export const KLUCZ_WIDOKU = 'planer-dzialki:widok';
export const KLUCZ_PODZIALU = 'planer-dzialki:podzial';
export const PREFERENCJE_DOMYSLNE: PreferencjeWidoku = { widok: '2d', podzial: PODZIAL_DOMYSLNY };

const WIDOKI: readonly WidokGlowny[] = ['2d', '3d', '2d+3d'];

export type PamiecPreferencji = Pick<Storage, 'getItem' | 'setItem'>;

/** Pamięć przeglądarki albo `undefined` (brak `localStorage`, `SecurityError`). */
export function pamiecPreferencji(): PamiecPreferencji | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

function odczytaj(pamiec: Pick<Storage, 'getItem'> | undefined, klucz: string): string | null {
  try {
    return pamiec?.getItem(klucz) ?? null;
  } catch {
    return null;
  }
}

/** Odczyt preferencji; każda zła lub niedostępna wartość daje domyślną, bez komunikatu. */
export function wczytajPreferencje(
  pamiec: Pick<Storage, 'getItem'> | undefined = pamiecPreferencji(),
): PreferencjeWidoku {
  const widok = odczytaj(pamiec, KLUCZ_WIDOKU);
  const tekstPodzialu = odczytaj(pamiec, KLUCZ_PODZIALU);
  const podzial = tekstPodzialu !== null && /^\d{1,3}$/.test(tekstPodzialu) ? +tekstPodzialu : NaN;
  return {
    widok: WIDOKI.find((w) => w === widok) ?? PREFERENCJE_DOMYSLNE.widok,
    podzial: czyPodzial(podzial) ? podzial : PREFERENCJE_DOMYSLNE.podzial,
  };
}

/** Zapis zmienionych pól; `false`, gdy pamięć jest niedostępna lub pełna. */
export function zapiszPreferencje(
  pamiec: Pick<Storage, 'setItem'> | undefined,
  zmiana: Partial<PreferencjeWidoku>,
): boolean {
  if (!pamiec) return false;
  try {
    if (zmiana.widok !== undefined) pamiec.setItem(KLUCZ_WIDOKU, zmiana.widok);
    if (zmiana.podzial !== undefined) pamiec.setItem(KLUCZ_PODZIALU, String(zmiana.podzial));
    return true;
  } catch {
    return false;
  }
}
