import { harmonogram, type OpcjeHarmonogramu } from '@/budowa/harmonogram';
import type { Proces } from '@/budowa/proces';
import type { Projekt } from '@/projekt/schemat';
import { losowyId } from './budowaUi';

/** Wpis notatnika budowy (typ z projektu). */
export type WpisNotatnika = NonNullable<Projekt['construction']>['journal'][number];

/**
 * Logika panelu „Notatnik budowy” (E16-04b, ADR-041) bez Reacta: nazwy rodzajów wpisów, filtr,
 * kolejność listy, identyfikator wpisu, domyślny (bieżący) etap i komunikat RODO przy eksporcie pliku.
 */

export type RodzajWpisu = WpisNotatnika['kind'];

export const RODZAJE_WPISU: readonly RodzajWpisu[] = ['note', 'decision', 'problem', 'acceptance'];

export const NAZWA_RODZAJU: Readonly<Record<RodzajWpisu, string>> = {
  note: 'notatka',
  decision: 'decyzja',
  problem: 'problem',
  acceptance: 'odbiór',
};

export const ZASTRZEZENIE_NOTATNIKA =
  'Prywatny notatnik — nie zastępuje dziennika budowy prowadzonego przez kierownika budowy (w tym elektronicznego).';

export interface FiltrNotatnika {
  etap: string;
  rodzaj: string;
  od: string;
  doDnia: string;
}

export const PUSTY_FILTR: FiltrNotatnika = { etap: '', rodzaj: '', od: '', doDnia: '' };

/** Wpisy po filtrze, od najnowszych (data malejąco; przy tej samej dacie — później dodane wyżej). */
export function filtrujWpisy(wpisy: readonly WpisNotatnika[], f: FiltrNotatnika): WpisNotatnika[] {
  return wpisy
    .map((w, i) => ({ w, i }))
    .filter(
      ({ w }) =>
        (f.etap === '' || w.stageId === f.etap) &&
        (f.rodzaj === '' || w.kind === f.rodzaj) &&
        (f.od === '' || w.date >= f.od) &&
        (f.doDnia === '' || w.date <= f.doDnia),
    )
    .sort((a, b) => (a.w.date === b.w.date ? b.i - a.i : a.w.date < b.w.date ? 1 : -1))
    .map(({ w }) => w);
}

/** Identyfikator nowego wpisu: `wpis-<losowe>` (nie używa ponownie zwolnionych). */
export function noweIdWpisu(wpisy: readonly Pick<WpisNotatnika, 'id'>[]): string {
  return losowyId('wpis', new Set(wpisy.map((w) => w.id)));
}

/** Bieżący etap: pierwszy z niezrobionymi krokami; po wszystkim — ostatni z obowiązujących. */
export function biezacyEtap(
  proces: Proces,
  projekt: Projekt,
  dzis: string,
  opcje: OpcjeHarmonogramu = {},
): string {
  const h = harmonogram(proces, projekt, dzis, opcje);
  const obowiazujace = h.etapy.filter((e) => e.obowiazujace > 0);
  const pierwszy = obowiazujace.find((e) => e.zrobione < e.obowiazujace) ?? obowiazujace.at(-1);
  return pierwszy?.id ?? proces.etapy[0]?.id ?? '';
}
