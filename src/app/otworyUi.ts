import type { Magazyn } from '@/projekt/magazyn';
import { operacjaDodajOtwor, type RodzajOtworu } from '@/projekt/otwory';
import type { Budynek } from '@/projekt/obiekty';

/** Wstawia otwór w ścianę budynku; zwraca powód odrzucenia (np. miejsce zajęte) albo null. */
export function wstawOtwor(
  magazyn: Magazyn,
  cel: Budynek,
  bok: number,
  rodzaj: RodzajOtworu,
  t: number,
  kondygnacja: string | undefined,
): string | null {
  const op = operacjaDodajOtwor(cel, bok, rodzaj, t, kondygnacja);
  if (!op.ok) return op.blad;
  magazyn.getState().wykonaj(op.wartosc);
  return null;
}
