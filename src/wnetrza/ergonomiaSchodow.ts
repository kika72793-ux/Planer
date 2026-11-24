import ergonomiaDane from '@dane/wnetrza/ergonomia-schodow.json';
import { z } from 'zod';

/**
 * Wskazówka ergonomiczna dla schodów (ADR-039): reguła Blondela 2h + s — NIE przepis. Dane
 * w `dane/wnetrza/ergonomia-schodow.json`, walidowane przy wczytaniu.
 */
export const ErgonomiaSchodowSchemat = z
  .strictObject({
    rodzaj: z.literal('ergonomia'),
    wzor: z.literal('2h+s'),
    min: z.int().positive(),
    max: z.int().positive(),
    /** Wartość docelowa 2h+s (reguła Blondela) — punkt wyjścia domyślnych schodów. */
    cel: z.int().positive(),
    zrodlo: z.string().min(10),
    data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    opis: z.string().min(1),
  })
  .refine((e) => e.min < e.max, { message: 'min musi być mniejsze od max', path: ['max'] })
  .refine((e) => e.min <= e.cel && e.cel <= e.max, {
    message: 'cel musi leżeć w zakresie',
    path: ['cel'],
  })
  .refine((e) => /nie przepis/i.test(e.opis), {
    message: 'Opis musi jasno mówić, że to nie przepis',
    path: ['opis'],
  });

export const ERGONOMIA_SCHODOW = ErgonomiaSchodowSchemat.parse(ergonomiaDane);

export interface OcenaErgonomii {
  /** 2h + s w mm (zaokrąglone do mm w celu wyświetlenia; decyzja z liczb całkowitych). */
  dwaHPlusSMm: number;
  zgodna: boolean;
  kierunek: 'ponizej' | 'powyzej' | null;
}

/**
 * Ocena 2h + s w liczbach całkowitych: min·n ≤ 2·H + s·n ≤ max·n, gdzie H — wysokość
 * kondygnacji ze stropem, n — liczba podniesień, s — szerokość stopnia (bez dzielenia).
 */
export function ocenaErgonomii(
  wysokoscMm: number,
  podniesien: number,
  stopienMm: number,
): OcenaErgonomii {
  const lewa = 2 * wysokoscMm + stopienMm * podniesien;
  const { min, max } = ERGONOMIA_SCHODOW;
  const ponizej = lewa < min * podniesien;
  const powyzej = lewa > max * podniesien;
  return {
    dwaHPlusSMm: Math.round(lewa / podniesien),
    zgodna: !ponizej && !powyzej,
    kierunek: ponizej ? 'ponizej' : powyzej ? 'powyzej' : null,
  };
}
