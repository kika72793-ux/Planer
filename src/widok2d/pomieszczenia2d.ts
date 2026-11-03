import type { Punkt } from '@/geometria/odcinki';
import type { Projekt } from '@/projekt/schemat';
import { polozeniePunktu, type Wielokat } from '@/geometria/wielokat';
import type { FunkcjaPomieszczenia } from '@/wnetrza/funkcje';

/**
 * Pomieszczenia aktywnej kondygnacji w rzucie 2D (E13-02c, ADR-039): wielokąty pochodne
 * (`wnetrza/pomieszczenia.ts`) przeliczone na układ działki, wypełnienie wg funkcji i miejsce
 * etykiety. Stan zaznaczenia pokoju należy do widoku (nie do projektu).
 */

/** Zaznaczony pokój: dom, kondygnacja i stabilny klucz pomieszczenia (`id` nadpisania albo `auto-N`). */
export interface KluczPokoju {
  domId: string;
  floorId: string;
  klucz: string;
}

/** Wypełnienia wg funkcji — tokeny `--color-rzut-pokoj-*` (literały, by test tokenów je widział). */
export const WYPELNIENIA_POKOI: Readonly<Record<FunkcjaPomieszczenia | 'brak', string>> = {
  living: 'fill-rzut-pokoj-salon',
  bedroom: 'fill-rzut-pokoj-sypialnia',
  kitchen: 'fill-rzut-pokoj-kuchnia',
  bathroom: 'fill-rzut-pokoj-lazienka',
  wc: 'fill-rzut-pokoj-wc',
  hall: 'fill-rzut-pokoj-przedpokoj',
  corridor: 'fill-rzut-pokoj-korytarz',
  utility: 'fill-rzut-pokoj-gospodarcze',
  storage: 'fill-rzut-pokoj-skladzik',
  office: 'fill-rzut-pokoj-biuro',
  garage: 'fill-rzut-pokoj-garaz',
  other: 'fill-rzut-pokoj-inne',
  brak: 'fill-rzut-pokoj-brak',
};

export interface PokojWidoku extends KluczPokoju {
  nazwa: string;
  poleMm2: number;
  wypelnienie: string;
  /** Obrys i otwory w układzie działki (mm). */
  wielokat: Wielokat;
  otwory: Wielokat[];
  /** Miejsce etykiety i średnica największego koła w pokoju (mm). */
  srodek: Punkt;
  srednica: number;
}

/** Pokój zawierający punkt (mm działki) albo null — otwory (słupy, pokoje w pokoju) są wyłączone. */
export function pokojPodPunktem(pokoje: readonly PokojWidoku[], p: Punkt): PokojWidoku | null {
  return (
    pokoje.find(
      (k) =>
        polozeniePunktu(p, k.wielokat) !== 'na-zewnatrz' &&
        k.otwory.every((o) => polozeniePunktu(p, o) === 'na-zewnatrz'),
    ) ?? null
  );
}

export const tenSamPokoj = (a: KluczPokoju | null, b: KluczPokoju): boolean =>
  a !== null && a.domId === b.domId && a.floorId === b.floorId && a.klucz === b.klucz;

/**
 * Czy rzut ma w ogóle liczyć pomieszczenia: tylko gdy projekt je dzieli (jakaś ściana działowa)
 * albo nazywa (nadpisanie w kondygnacji). Dom bez podziału to jedno pomieszczenie równe
 * wnętrzu — nie rysujemy go (zostaje nazwa domu), a ciężki kawałek z Clipperem nie wchodzi
 * do JS startowego.
 */
export function maPodzialPomieszczen(projekt: Projekt): boolean {
  return projekt.objects.some(
    (o) =>
      o.type === 'partition' || (o.type === 'house' && o.floors.some((f) => f.rooms.length > 0)),
  );
}
