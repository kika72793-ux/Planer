import { z } from 'zod';

/**
 * Indeks poradników (E16-01e, ADR-041): spis slugów odwoływanych z procesu budowy
 * (`dane/budowa/proces.json`) wraz z tytułem, etapem i statusem. Treści poradników to etap 19.
 */

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const slug = z.string().regex(SLUG, 'Oczekiwano slugu małymi literami z łącznikami.');

export const schematWpisuPoradnika = z.strictObject({
  slug,
  tytul: z.string().trim().min(1),
  /** Identyfikator etapu procesu. */
  etap: slug,
  status: z.enum(['planowany', 'gotowy']),
});

export const schematIndeksuPoradnikow = z.strictObject({
  wersja: z.string().min(1),
  poradniki: z.array(schematWpisuPoradnika),
});

export type WpisPoradnika = z.infer<typeof schematWpisuPoradnika>;
export type IndeksPoradnikow = z.infer<typeof schematIndeksuPoradnikow>;
