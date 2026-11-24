import { BRAK_DANYCH_TERMINU, informacjaOTerminie, type PowodBrakuTerminu } from '@/reguly/terminy';
import type { Zestaw } from '@/reguly/schemat';
import type { KrokBudowy, ProceduraProjektu } from '@/projekt/schemat';
import type { Dokument, KrokProcesu } from './proces';

/**
 * „Co blokuje” krok procesu (E16-02a, ADR-041). „Zablokowany” nie jest zapisywany — wyliczamy
 * go z zależności, procedury domu, dokumentów i terminów. Zależność od kroku spoza zbioru
 * obowiązujących (wyłączonego procedurą albo wycofanego) jest spełniona; krok pominięty
 * odblokowuje zależne.
 */

export type StatusKroku = KrokBudowy['status'];

export type Bloker =
  /** Zależność nie jest zrobiona ani pominięta. */
  | { rodzaj: 'zaleznosc'; waga: 'twarda'; krokId: string }
  /** Krok zależy od procedury, a dla domu jej nie wybrano (przycisk do kreatora E4-09). */
  | { rodzaj: 'procedura'; waga: 'twarda' }
  /** Dokument wymagany przez zrobioną zależność nie został zebrany. */
  | { rodzaj: 'dokument'; waga: 'twarda'; krokId: string; dokumentId: string; nazwa: string }
  /** Termin ustawowy bez danych w regułach — tylko informacja („sprawdź w urzędzie”). */
  | {
      rodzaj: 'termin';
      waga: 'informacyjna';
      klucz: string;
      komunikat: typeof BRAK_DANYCH_TERMINU;
      powod: PowodBrakuTerminu;
    };

export interface KontekstBlokerow {
  /** Kroki obowiązujące (po filtrze procedury) wg id. */
  obowiazujace: ReadonlyMap<string, KrokProcesu>;
  statusy: ReadonlyMap<string, StatusKroku>;
  /** Zebrane dokumenty kroków (id dokumentów) wg id kroku. */
  zebrane: ReadonlyMap<string, ReadonlySet<string>>;
  procedura: ProceduraProjektu | null;
  /** Zestawy reguł wg id (terminy ustawowe); brak zestawu = brak danych. */
  zestawy: ReadonlyMap<string, Zestaw>;
  dzien: string;
}

const KIEDY_DLA_PROCEDURY: Partial<Record<ProceduraProjektu, Dokument['kiedy']>> = {
  notification: 'zgloszenie',
  permit: 'pozwolenie',
};

/** Dokument wymagany przy procedurze domu (`zalecany` nigdy; `zgloszenie`/`pozwolenie` tylko przy niej). */
export function dokumentWymagany(d: Dokument, procedura: ProceduraProjektu | null): boolean {
  return d.kiedy === 'zawsze' || (procedura !== null && d.kiedy === KIEDY_DLA_PROCEDURY[procedura]);
}

export function coBlokuje(ctx: KontekstBlokerow, krok: KrokProcesu): Bloker[] {
  const blokery: Bloker[] = [];
  if (krok.procedura !== undefined && ctx.procedura === null) {
    blokery.push({ rodzaj: 'procedura', waga: 'twarda' });
  }
  for (const zId of new Set(krok.zaleznosci)) {
    const z = ctx.obowiazujace.get(zId);
    if (z === undefined) continue;
    const status = ctx.statusy.get(zId) ?? 'todo';
    if (status === 'skipped') continue;
    if (status !== 'done') {
      blokery.push({ rodzaj: 'zaleznosc', waga: 'twarda', krokId: zId });
      continue;
    }
    const zebrane = ctx.zebrane.get(zId);
    for (const d of z.dokumenty) {
      if (dokumentWymagany(d, ctx.procedura) && !zebrane?.has(d.id)) {
        blokery.push({
          rodzaj: 'dokument',
          waga: 'twarda',
          krokId: zId,
          dokumentId: d.id,
          nazwa: d.nazwa,
        });
      }
    }
  }
  for (const t of krok.terminy ?? []) {
    const zestaw = ctx.zestawy.get(t.zestaw);
    const info = zestaw && informacjaOTerminie(zestaw, t.klucz, ctx.dzien, t.prog);
    if (info?.status === 'znany') continue;
    blokery.push({
      rodzaj: 'termin',
      waga: 'informacyjna',
      klucz: t.klucz,
      komunikat: BRAK_DANYCH_TERMINU,
      powod: info?.powod ?? 'nieznany-klucz',
    });
  }
  return blokery;
}
