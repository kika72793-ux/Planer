import { z } from 'zod';
import type { Projekt } from '@/projekt/schemat';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { MIN_DLUGOSC_CYTATU, schematAktu, schematJednostkiRedakcyjnej } from './schemat';

/**
 * Lista kontrolna „od działki do odbioru” (E4-09, ADR-033): kroki procesu jako dane
 * (`reguly/lista-kontrolna.json`), każdy z opcjonalną podstawą prawną. Postęp — w projekcie
 * (`checklist`: identyfikatory zrobionych kroków).
 */

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

export const schematKroku = z.strictObject({
  id: z.string().regex(ID),
  nazwa: z.string().trim().min(1),
  opis: z.string().trim().min(1).optional(),
  podstawa: z
    .strictObject({
      akt: schematAktu,
      jednostka: schematJednostkiRedakcyjnej,
      cytat: z.string().trim().min(MIN_DLUGOSC_CYTATU),
    })
    .optional(),
});

export const schematListy = z
  .strictObject({
    id: z.string().regex(/^[A-Z0-9]+(-[A-Z0-9]+)*$/),
    nazwa: z.string().trim().min(1),
    wersja: z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/),
    kroki: z.array(schematKroku).min(1),
  })
  .superRefine((l, ctx) => {
    const idy = new Set<string>();
    l.kroki.forEach((k, i) => {
      if (idy.has(k.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['kroki', i, 'id'],
          message: `Powtórzony krok „${k.id}”.`,
        });
      }
      idy.add(k.id);
    });
  });

export type KrokListy = z.infer<typeof schematKroku>;
export type ListaKontrolna = z.infer<typeof schematListy>;

export function wczytajListe(surowe: unknown): Wynik<ListaKontrolna, string[]> {
  const w = schematListy.safeParse(surowe);
  return w.success
    ? sukces(w.data)
    : porazka(w.error.issues.map((i) => `${i.path.join('.') || '(lista)'}: ${i.message}`));
}

export interface PostepListy {
  kroki: (KrokListy & { zrobiony: boolean })[];
  zrobione: number;
  wszystkie: number;
}

/** Postęp: kroki listy z oznaczeniem z projektu (kroki spoza listy pomijamy). */
export function postepListy(lista: ListaKontrolna, projekt: Projekt): PostepListy {
  const zrobione = new Set(projekt.checklist ?? []);
  const kroki = lista.kroki.map((k) => ({ ...k, zrobiony: zrobione.has(k.id) }));
  return {
    kroki,
    zrobione: kroki.filter((k) => k.zrobiony).length,
    wszystkie: kroki.length,
  };
}
