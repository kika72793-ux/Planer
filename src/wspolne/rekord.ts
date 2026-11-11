/**
 * Bezpieczny odczyt z rekordu o kluczach pochodzących z pliku projektu (recenzja etapu 17, B1).
 * Zwykłe `r[k]` sięga do `Object.prototype` — klucz `constructor` albo `toString` zwróciłby funkcję.
 */
export function wartoscRekordu<T>(
  rekord: Readonly<Record<string, T>> | undefined,
  klucz: string,
): T | undefined {
  return rekord !== undefined && Object.hasOwn(rekord, klucz) ? rekord[klucz] : undefined;
}
