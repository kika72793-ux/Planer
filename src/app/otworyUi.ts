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

/**
 * Kliknięcie w ścianę w trybie dodawania otworu (E20-00a: logika poza JS startowym). Brak
 * trafienia (`bok === null`) i odrzucenie zmiany dają komunikat; na telefonie panel bywa zwinięty
 * (rzut potrzebny do klikania), więc przy błędzie go rozwijamy.
 */
export function kliknijWSciane(
  magazyn: Magazyn,
  cel: Budynek,
  bok: number | null,
  rodzaj: RodzajOtworu,
  t: number,
  kondygnacja: string | undefined,
  ustawKomunikat: (k: { rodzaj: 'info' | 'blad'; tresc: string }) => void,
  rozwinPanel: () => void,
): void {
  if (bok === null) {
    ustawKomunikat({ rodzaj: 'info', tresc: 'Kliknij bliżej ściany budynku' });
    return;
  }
  const blad = wstawOtwor(magazyn, cel, bok, rodzaj, t, kondygnacja);
  if (blad) {
    ustawKomunikat({ rodzaj: 'blad', tresc: blad });
    rozwinPanel();
  }
}
