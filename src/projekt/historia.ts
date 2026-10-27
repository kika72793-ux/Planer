import { applyPatches, type Patch } from 'immer';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { zastosuj, type BladOperacji } from './operacje';
import type { Operacja, Projekt } from './schemat';

/** Ile kroków można cofnąć. Starsze kroki zostają w `projekt.history`, ale bez cofania. */
export const LIMIT_COFANIA = 200;

export interface Krok {
  op: Operacja;
  latki: Patch[];
  latkiOdwrotne: Patch[];
}

/** Stan edycji: aktualny projekt i stosy cofania/ponawiania. Niezmienny — każda akcja zwraca nowy. */
export interface StanHistorii {
  projekt: Projekt;
  cofnij: readonly Krok[];
  ponow: readonly Krok[];
}

export function nowaHistoria(projekt: Projekt): StanHistorii {
  return { projekt, cofnij: [], ponow: [] };
}

/** Wykonuje operację. Nowa operacja czyści stos ponawiania. */
export function wykonaj(
  stan: StanHistorii,
  operacja: unknown,
  czas?: Date,
): Wynik<StanHistorii, BladOperacji> {
  const wynik = zastosuj(stan.projekt, operacja, czas);
  if (!wynik.ok) return porazka(wynik.blad);
  const { op, projekt, latki, latkiOdwrotne } = wynik.wartosc;
  return sukces({
    projekt,
    cofnij: [...stan.cofnij, { op, latki, latkiOdwrotne }].slice(-LIMIT_COFANIA),
    ponow: [],
  });
}

export function cofnij(stan: StanHistorii): StanHistorii {
  const krok = stan.cofnij.at(-1);
  if (!krok) return stan;
  return {
    projekt: applyPatches(stan.projekt, krok.latkiOdwrotne),
    cofnij: stan.cofnij.slice(0, -1),
    ponow: [...stan.ponow, krok],
  };
}

export function ponow(stan: StanHistorii): StanHistorii {
  const krok = stan.ponow.at(-1);
  if (!krok) return stan;
  return {
    projekt: applyPatches(stan.projekt, krok.latki),
    cofnij: [...stan.cofnij, krok],
    ponow: stan.ponow.slice(0, -1),
  };
}
