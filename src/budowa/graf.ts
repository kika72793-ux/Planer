import type { KrokProcesu } from './proces';
import { dataZNumeru, numerDnia } from './daty';

/**
 * Graf zależności kroków (E16-01c): kolejność topologiczna, cykle, daty planu (blokery — `blokery.ts`).
 * Zależność od kroku spoza zbioru (np. pominiętego przez filtr procedury) uznajemy za spełnioną.
 */

export interface WynikKolejnosci {
  /** Kroki w kolejności topologicznej (stabilnej: przy równości — kolejność wejścia). */
  kolejnosc: string[];
  /** Id kroków tworzących cykl lub zależnych od cyklu (pusta lista = graf acykliczny). */
  wCyklu: string[];
}

/** Kolejność topologiczna (Kahn, stabilna) i wykrycie cykli. */
export function kolejnoscTopologiczna(kroki: readonly KrokProcesu[]): WynikKolejnosci {
  const znane = new Set(kroki.map((k) => k.id));
  const stopien = new Map<string, number>();
  const nastepniki = new Map<string, string[]>();
  for (const k of kroki) {
    const zal = [...new Set(k.zaleznosci)].filter((z) => znane.has(z));
    stopien.set(k.id, zal.length);
    for (const z of zal) nastepniki.set(z, [...(nastepniki.get(z) ?? []), k.id]);
  }
  const indeks = new Map(kroki.map((k, i) => [k.id, i]));
  const gotowe = kroki.filter((k) => stopien.get(k.id) === 0).map((k) => k.id);
  const kolejnosc: string[] = [];
  while (gotowe.length > 0) {
    gotowe.sort((a, b) => (indeks.get(a) as number) - (indeks.get(b) as number));
    const id = gotowe.shift() as string;
    kolejnosc.push(id);
    for (const n of nastepniki.get(id) ?? []) {
      const s = (stopien.get(n) as number) - 1;
      stopien.set(n, s);
      if (s === 0) gotowe.push(n);
    }
  }
  const zrobione = new Set(kolejnosc);
  return { kolejnosc, wCyklu: kroki.map((k) => k.id).filter((id) => !zrobione.has(id)) };
}

export const maCykl = (kroki: readonly KrokProcesu[]): boolean =>
  kolejnoscTopologiczna(kroki).wCyklu.length > 0;

export interface TerminKroku {
  start: string;
  koniec: string;
}

export type WariantCzasu = 'min' | 'max';

/**
 * Daty planu przejściem w przód od `start`: krok zaczyna najwcześniej w dniu końca ostatniej
 * zależności, trwa `czasTypowyDni` (domyślnie `max`), dni kalendarzowe. Niepoprawny `start`
 * lub cykl → `null` (cykl: żaden krok nie dostaje daty).
 */
export function planujOdDaty(
  kroki: readonly KrokProcesu[],
  start: string,
  wariant: WariantCzasu = 'max',
): Map<string, TerminKroku> | null {
  const dzien0 = numerDnia(start);
  if (dzien0 === null) return null;
  const { kolejnosc, wCyklu } = kolejnoscTopologiczna(kroki);
  if (wCyklu.length > 0) return null;
  const poId = new Map(kroki.map((k) => [k.id, k]));
  const numery = new Map<string, { start: number; koniec: number }>();
  for (const id of kolejnosc) {
    const k = poId.get(id) as KrokProcesu;
    const poczatek = Math.max(dzien0, ...k.zaleznosci.map((z) => numery.get(z)?.koniec ?? dzien0));
    numery.set(id, { start: poczatek, koniec: poczatek + k.czasTypowyDni[wariant] });
  }
  return new Map(
    [...numery].map(([id, n]) => [
      id,
      { start: dataZNumeru(n.start), koniec: dataZNumeru(n.koniec) },
    ]),
  );
}
