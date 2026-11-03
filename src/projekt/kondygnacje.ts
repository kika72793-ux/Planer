import type { Mm } from '@/wspolne/jednostki';

/**
 * Kondygnacje domu (ADR-039): poziomy wyliczane z wysokości w świetle i stropów — poziom nie
 * jest zapisywany w projekcie, więc nie ma niespójnych stanów (nachodzące piętra, dziury).
 */

/** Rodzaj kondygnacji w kolejności pionowej: piwnice, parter, piętra, poddasze. */
export type RodzajKondygnacji = 'basement' | 'ground' | 'upper' | 'attic';

/** Ranga rodzaju — w tablicy `floors` rangi nie maleją (kolejność od dołu). */
export const RANGA_KONDYGNACJI: Readonly<Record<RodzajKondygnacji, number>> = {
  basement: 0,
  ground: 1,
  upper: 2,
  attic: 3,
};

/** Najmniej i najwięcej kondygnacji domu (ADR-039). */
export const MIN_KONDYGNACJI = 1;
export const MAKS_KONDYGNACJI = 6;

/** To, czego potrzeba do wyliczenia poziomów. */
export interface KondygnacjaDoPoziomu {
  kind: RodzajKondygnacji;
  /** Wysokość w świetle (posadzka → spód stropu), mm. */
  height: Mm;
  /** Grubość stropu nad kondygnacją, mm. */
  slab: Mm;
}

/**
 * Poziomy posadzek kondygnacji (mm, ±0,00 = teren) w kolejności tablicy: parter 0, wyżej
 * poprzedni + `height` + `slab`, piwnica: następny − (`height` + `slab` piwnicy). Bez parteru
 * (dane niepoprawne) — liczymy od pierwszej kondygnacji jak od parteru.
 */
export function poziomyKondygnacji(floors: readonly KondygnacjaDoPoziomu[]): Mm[] {
  const g = Math.max(
    0,
    floors.findIndex((f) => f.kind === 'ground'),
  );
  const poziomy: Mm[] = floors.map(() => 0);
  for (let i = g + 1; i < floors.length; i++) {
    const nizej = floors[i - 1] as KondygnacjaDoPoziomu;
    poziomy[i] = (poziomy[i - 1] as Mm) + nizej.height + nizej.slab;
  }
  for (let i = g - 1; i >= 0; i--) {
    const f = floors[i] as KondygnacjaDoPoziomu;
    poziomy[i] = (poziomy[i + 1] as Mm) - (f.height + f.slab);
  }
  return poziomy;
}
