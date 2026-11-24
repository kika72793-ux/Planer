import funkcjeDane from '@dane/wnetrza/funkcje-pomieszczen.json';
import { z } from 'zod';
import { PomieszczenieSchemat, type Pomieszczenie } from '@/projekt/schemat';

/** Funkcja pomieszczenia (`use`) ze schematu projektu. */
export type FunkcjaPomieszczenia = NonNullable<Pomieszczenie['use']>;

const FUNKCJE = PomieszczenieSchemat.shape.use.unwrap().options as readonly FunkcjaPomieszczenia[];

/** Schemat pliku `dane/wnetrza/funkcje-pomieszczen.json`: dokładnie po jednej nazwie na funkcję. */
export const FunkcjeSchemat = z.strictObject(
  Object.fromEntries(FUNKCJE.map((f) => [f, z.string().min(1).max(40)])) as Record<
    FunkcjaPomieszczenia,
    z.ZodString
  >,
);

/** Nazwy funkcji pomieszczeń (nazwa pochodna, gdy użytkownik nie nadał własnej); walidowane przy wczytaniu. */
export const NAZWY_FUNKCJI: Readonly<Record<FunkcjaPomieszczenia, string>> =
  FunkcjeSchemat.parse(funkcjeDane);
