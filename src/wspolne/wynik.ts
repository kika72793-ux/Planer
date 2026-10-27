/**
 * Wynik operacji, która może się nie udać w przewidywalny sposób (błędne dane od
 * użytkownika, uszkodzony plik). Wyjątki zostają dla błędów programisty.
 */
export type Wynik<T, E = string> = { ok: true; wartosc: T } | { ok: false; blad: E };

export function sukces<T>(wartosc: T): { ok: true; wartosc: T } {
  return { ok: true, wartosc };
}

export function porazka<E>(blad: E): { ok: false; blad: E } {
  return { ok: false, blad };
}
