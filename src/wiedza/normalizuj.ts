/** Małe litery, bez znaków diakrytycznych (`ą → a`), `ł → l`; wynik bez zmiany odstępów. */
export function normalizuj(tekst: string): string {
  return tekst
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/[łŁ]/g, 'l')
    .toLowerCase();
}

/** Słowa znormalizowanego tekstu (litery i cyfry). */
export function slowaTekstu(tekst: string): string[] {
  return normalizuj(tekst).match(/[\p{L}\p{N}]+/gu) ?? [];
}
