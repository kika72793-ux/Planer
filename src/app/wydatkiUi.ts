import type { StanBudzetuEtapu } from '@/koszty/budzet';
import type { Projekt } from '@/projekt/schemat';
import { losowyId } from './budowaUi';

/**
 * Logika sekcji „Budżet i wydatki” (E17-03b, ADR-042) bez Reacta: nazwy rodzajów, filtr i kolejność
 * listy wydatków, id wydatku oraz geometria słupków wykresu (wysokości proporcjonalne do groszy).
 */

export type Wydatek = NonNullable<Projekt['costs']>['expenses'][number];
export type RodzajWydatku = Wydatek['kind'];
export type RodzajDokumentu = NonNullable<Wydatek['document']>['kind'];

export const NAZWA_RODZAJU_WYDATKU: Readonly<Record<RodzajWydatku, string>> = {
  expense: 'wydatek',
  refund: 'zwrot',
};

export const NAZWA_DOKUMENTU: Readonly<Record<RodzajDokumentu, string>> = {
  invoice: 'faktura',
  receipt: 'paragon',
  other: 'inny dokument',
};

export interface FiltrWydatkow {
  etap: string;
  od: string;
  doDnia: string;
}

export const PUSTY_FILTR_WYDATKOW: FiltrWydatkow = { etap: '', od: '', doDnia: '' };

/** Wydatki po filtrze etapu i zakresu dat, od najnowszych (przy tej samej dacie — później dodane wyżej). */
export function filtrujWydatki(wydatki: readonly Wydatek[], f: FiltrWydatkow): Wydatek[] {
  return wydatki
    .map((w, i) => ({ w, i }))
    .filter(
      ({ w }) =>
        (f.etap === '' || w.stageId === f.etap) &&
        (f.od === '' || w.date >= f.od) &&
        (f.doDnia === '' || w.date <= f.doDnia),
    )
    .sort((a, b) => (a.w.date === b.w.date ? b.i - a.i : a.w.date < b.w.date ? 1 : -1))
    .map(({ w }) => w);
}

/** Identyfikator nowego wydatku: `wydatek-<losowe>` (nie wraca po usunięciu, cofnij/ponów go nie zderza). */
export const noweIdWydatku = (wydatki: readonly Pick<Wydatek, 'id'>[]): string =>
  losowyId('wydatek', new Set(wydatki.map((w) => w.id)));

/** Wysokość słupka w px dla kwoty w groszach przy skali `maksGr` → `wysokoscPx` (ujemne kwoty = 0). */
export function wysokoscSlupka(gr: number, maksGr: number, wysokoscPx: number): number {
  if (gr <= 0 || maksGr <= 0) return 0;
  return Math.max(1, Math.round((gr / maksGr) * wysokoscPx));
}

export interface Slupek {
  etap: string;
  planGr: number;
  wydatkiGr: number;
  planPx: number;
  wydatkiPx: number;
  /** Przekroczenie planu w groszach (0, gdy nie ma) i jego wysokość w px (górna część słupka wydatków). */
  przekroczenieGr: number;
  przekroczeniePx: number;
}

/** Słupki etapów z planem albo wydatkami (pozostałe nic by nie pokazały) i wspólna skala. */
export function slupki(
  etapy: readonly StanBudzetuEtapu[],
  wysokoscPx: number,
): { slupki: Slupek[]; maksGr: number } {
  const widoczne = etapy.filter((e) => (e.plan?.kwotaGr ?? 0) > 0 || e.wydatkiGr !== 0);
  const maksGr = Math.max(0, ...widoczne.map((e) => Math.max(e.plan?.kwotaGr ?? 0, e.wydatkiGr)));
  return {
    maksGr,
    slupki: widoczne.map((e) => {
      const planGr = e.plan?.kwotaGr ?? 0;
      const planPx = wysokoscSlupka(planGr, maksGr, wysokoscPx);
      const wydatkiPx = wysokoscSlupka(e.wydatkiGr, maksGr, wysokoscPx);
      const przekroczenieGr = e.plan && e.wydatkiGr > planGr ? e.wydatkiGr - planGr : 0;
      return {
        etap: e.etap,
        planGr,
        wydatkiGr: e.wydatkiGr,
        planPx,
        wydatkiPx,
        przekroczenieGr,
        przekroczeniePx: przekroczenieGr > 0 ? Math.max(1, wydatkiPx - planPx) : 0,
      };
    }),
  };
}
