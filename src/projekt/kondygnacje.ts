import type { Punkt } from '@/geometria/odcinki';
import { polozeniePunktu } from '@/geometria/wielokat';
import type { Mm } from '@/wspolne/jednostki';
import { obrysLokalny, type ZObrysem } from './obrys';
import type { Dom } from './schemat';
import { ukladDomu } from './sciany';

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

/** Kondygnacja z identyfikatorem (dom, ADR-039). */
interface KondygnacjaZId extends KondygnacjaDoPoziomu {
  id: string;
}

/** Poziom posadzki kondygnacji `floorId` domu (mm, ±0,00 = teren) albo null — nie ma takiej. */
export function poziomKondygnacji(
  dom: { floors: readonly KondygnacjaZId[] },
  floorId: string,
): Mm | null {
  const i = dom.floors.findIndex((f) => f.id === floorId);
  return i < 0 ? null : (poziomyKondygnacji(dom.floors)[i] ?? null);
}

/** Parter domu (rodzaj `ground`), a gdy go brak — pierwsza kondygnacja. */
export function parterKondygnacji<T extends { kind: RodzajKondygnacji }>(dom: {
  floors: readonly T[];
}): T | undefined {
  return dom.floors.find((f) => f.kind === 'ground') ?? dom.floors[0];
}

/** Dom do wyznaczenia kondygnacji ściany działowej: położenie, obrys i kondygnacje. */
type DomDoKondygnacji = ZObrysem &
  Pick<Dom, 'pos' | 'rot'> & { id: string; type: 'house'; floors: readonly KondygnacjaZId[] };

/**
 * Kondygnacja ściany działowej (ADR-039): zapisany `floor`, a bez niego — parter pierwszego
 * domu (w kolejności `obiekty`), w którego obrysie (z brzegiem) leży pierwszy punkt ściany;
 * null — ściana „luźna” poza domami (rysowana zawsze).
 */
export function kondygnacjaSciany(
  sciana: { floor?: string | undefined; points: readonly Punkt[] },
  obiekty: readonly { type: string }[],
): string | null {
  if (sciana.floor !== undefined) return sciana.floor;
  const p = sciana.points[0];
  if (!p) return null;
  for (const o of obiekty) {
    if (o.type !== 'house') continue;
    const dom = o as DomDoKondygnacji;
    const obrys = obrysLokalny(dom).map(ukladDomu(dom).naDzialke);
    if (polozeniePunktu(p, obrys) !== 'na-zewnatrz') return parterKondygnacji(dom)?.id ?? null;
  }
  return null;
}

/** Wynik porównania wysokości ścian domu z kondygnacjami nadziemnymi. */
export interface ZgodnoscWysokosci {
  zgodna: boolean;
  /** Suma `height` + `slab` parteru i pięter (bez piwnic i poddasza), mm. */
  sumaKondygnacji: Mm;
  /** `height` domu — wysokość ścian zewnętrznych nad terenem, mm. */
  wysokoscScian: Mm;
}

/**
 * Zgodność `height` domu z kondygnacjami nadziemnymi bez poddasza (ADR-039) — niezgodność to
 * ostrzeżenie z szybką poprawką `setHeight` na `sumaKondygnacji`, nie błąd schematu.
 */
export function zgodnoscWysokosci(dom: {
  height: Mm;
  floors: readonly KondygnacjaDoPoziomu[];
}): ZgodnoscWysokosci {
  const sumaKondygnacji = dom.floors
    .filter((f) => f.kind === 'ground' || f.kind === 'upper')
    .reduce((s, f) => s + f.height + f.slab, 0);
  return { zgodna: sumaKondygnacji === dom.height, sumaKondygnacji, wysokoscScian: dom.height };
}
