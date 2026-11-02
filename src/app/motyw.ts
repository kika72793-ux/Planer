import { pamiecPreferencji, type PamiecPreferencji } from './preferencje';

/**
 * Motyw wyglądu (E9-11a): „jasny”, „ciemny” albo „systemowy” (wg `prefers-color-scheme`).
 * Wybór jest preferencją interfejsu, nie częścią projektu — zapisujemy go w `localStorage`
 * i ustawiamy jako `data-motyw` na `<html>`; tokeny kolorów w `style.css` reagują na ten atrybut.
 * Ten sam odczyt wykonuje mały skrypt w `index.html` przed pierwszym malowaniem (bez migotania);
 * test `tests/jednostkowe/app/motyw.test.ts` pilnuje, że oba zachowują się jednakowo.
 */
export type Motyw = 'jasny' | 'ciemny' | 'systemowy';

export const MOTYWY: readonly Motyw[] = ['jasny', 'ciemny', 'systemowy'];
export const MOTYW_DOMYSLNY: Motyw = 'systemowy';
export const KLUCZ_MOTYWU = 'planer-dzialki-motyw';

/** Odczyt zapamiętanego motywu; zła lub niedostępna wartość daje „systemowy”, bez komunikatu. */
export function wczytajMotyw(
  pamiec: Pick<Storage, 'getItem'> | undefined = pamiecPreferencji(),
): Motyw {
  try {
    const zapisany = pamiec?.getItem(KLUCZ_MOTYWU);
    return MOTYWY.find((m) => m === zapisany) ?? MOTYW_DOMYSLNY;
  } catch {
    return MOTYW_DOMYSLNY;
  }
}

/** Zapis wyboru; `false`, gdy pamięć jest niedostępna lub pełna (motyw działa wtedy do końca sesji). */
export function zapiszMotyw(
  pamiec: Pick<PamiecPreferencji, 'setItem'> | undefined,
  motyw: Motyw,
): boolean {
  if (!pamiec) return false;
  try {
    pamiec.setItem(KLUCZ_MOTYWU, motyw);
    return true;
  } catch {
    return false;
  }
}

/** Ustawia `data-motyw` na elemencie głównym dokumentu. */
export function zastosujMotyw(
  motyw: Motyw,
  korzen: Pick<HTMLElement, 'dataset'> = document.documentElement,
): void {
  korzen.dataset.motyw = motyw;
}
