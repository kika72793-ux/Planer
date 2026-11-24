/**
 * Prośba „pokaż punkt na liście” (E21-05d): karta „Co teraz” na pierwszym ekranie prosi panel list o
 * otwarcie etapu i fokus na kratce punktu. Panel list bywa jeszcze niezamontowany (zakładka niewybrana,
 * dane się doczytują) — prośba czeka w pamięci do pierwszego nasłuchu. Tylko w leniwych kawałkach.
 */
export interface ProsbaPokazania {
  readonly etapId: string;
  readonly punktId: string;
}

const sluchacze = new Set<(p: ProsbaPokazania) => void>();
let oczekujaca: ProsbaPokazania | null = null;

export function popros(p: ProsbaPokazania): void {
  if (sluchacze.size === 0) oczekujaca = p;
  else for (const s of sluchacze) s(p);
}

/** Zapisuje nasłuch; oczekująca prośba jest doręczana od razu. Zwraca funkcję wypisującą. */
export function nasluchuj(f: (p: ProsbaPokazania) => void): () => void {
  sluchacze.add(f);
  if (oczekujaca) {
    const p = oczekujaca;
    oczekujaca = null;
    f(p);
  }
  return () => void sluchacze.delete(f);
}
