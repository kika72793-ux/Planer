/** Formy rzeczownika po liczebniku: 1 dzień, 2 dni, 5 dni (ADR-050). */
export type FormyLiczebnika = readonly [jeden: string, kilka: string, wiele: string];

/**
 * Wybiera formę po polsku (bez `Intl`): 1 → jeden; 2–4 poza 12–14 → kilka; reszta, 0 i ułamki → wiele.
 * Znak liczby nie ma znaczenia (−2 → „kilka”).
 */
export function odmien(n: number, formy: FormyLiczebnika): string {
  const a = Math.abs(n);
  if (!Number.isInteger(a)) return formy[2];
  if (a === 1) return formy[0];
  const j = a % 10;
  const d = a % 100;
  return j >= 2 && j <= 4 && (d < 12 || d > 14) ? formy[1] : formy[2];
}

/** Liczba z odmienionym rzeczownikiem: `zLiczba(3, ['zdjęcie','zdjęcia','zdjęć'])` → „3 zdjęcia”. */
export function zLiczba(n: number, formy: FormyLiczebnika): string {
  return `${n} ${odmien(n, formy)}`;
}

/** Gotowe formy rzeczowników z liczebnikiem (w jednym pliku z `odmien` — osobny plik to dodatkowy kawałek w mapie podglądu startu). */
export const DNI: FormyLiczebnika = ['dzień', 'dni', 'dni'];
export const ZDJECIA: FormyLiczebnika = ['zdjęcie', 'zdjęcia', 'zdjęć'];
export const POZYCJE: FormyLiczebnika = ['pozycja', 'pozycje', 'pozycji'];
export const PUNKTY: FormyLiczebnika = ['punkt', 'punkty', 'punktów'];
export const SKANY: FormyLiczebnika = ['skan', 'skany', 'skanów'];
export const WYDATKI: FormyLiczebnika = ['wydatek', 'wydatki', 'wydatków'];
