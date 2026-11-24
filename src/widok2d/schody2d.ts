import type { Punkt } from '@/geometria/odcinki';
import type { Wielokat } from '@/geometria/wielokat';
import type { Projekt } from '@/projekt/schemat';

/**
 * Schody w rzucie 2D (E13-03c, ADR-039). Lekka część (w JS startowym): typy i warunek
 * wczytania; geometria i rysunek są w osobnych kawałkach (`schodyWidoku.ts`, `WarstwaSchodow.tsx`).
 */

/** Zaznaczone schody: dom, kondygnacja, z której prowadzą, i ich id. */
export interface KluczSchodow {
  domId: string;
  floorId: string;
  id: string;
}

/** Schody (albo tylko otwór w stropie) do narysowania, w układzie działki (mm). */
export interface SchodyWidoku {
  klucz: KluczSchodow;
  /** Prawda: schody aktywnej kondygnacji; fałsz: tylko otwór w stropie schodów z kondygnacji niżej. */
  aktywne: boolean;
  stopnie: { nr: number; wielokat: Wielokat }[];
  linia: Punkt[];
  /** Obrys rzutu schodów = otwór w stropie. */
  obrys: Wielokat;
}

/** Czy projekt ma jakiekolwiek schody — wtedy (i tylko wtedy) rzut doczytuje ich rysunek. */
export function maSchody(projekt: Projekt): boolean {
  return projekt.objects.some(
    (o) => o.type === 'house' && o.floors.some((f) => f.stairs.length > 0),
  );
}
