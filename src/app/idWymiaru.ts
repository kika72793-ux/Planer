import type { WymiarReczny } from '@/projekt/schemat';

/** Pierwszy wolny identyfikator „wymiar-N”. */
export function noweIdWymiaru(wymiary: readonly WymiarReczny[]): string {
  const zajete = new Set(wymiary.map((w) => w.id));
  let n = 1;
  while (zajete.has(`wymiar-${n}`)) n++;
  return `wymiar-${n}`;
}
