import type { Punkt } from '@/geometria/odcinki';
import { obwiednia, polozeniePunktu, type Wielokat } from '@/geometria/wielokat';
import type { Projekt } from '@/projekt/schemat';
import { miejsceEtykiety } from '@/widok2d/etykieta';
import { pomieszczeniaKondygnacji } from '@/wnetrza/pomieszczenia';

/**
 * Logika panelu pomieszczenia (E13-02c, ADR-039) bez Reacta: punkt przypięcia nadpisania,
 * identyfikator nadpisania i odnalezienie pokoju po punkcie (klucz pokoju zmienia się z `auto-N`
 * na id nadpisania po nadaniu nazwy).
 */

const wewnatrz = (p: Punkt, obrys: Wielokat, otwory: readonly Wielokat[]): boolean =>
  polozeniePunktu(p, obrys) === 'wewnatrz' &&
  otwory.every((o) => polozeniePunktu(p, o) === 'na-zewnatrz');

/**
 * Całkowity punkt (mm, układ lokalny domu) leżący ściśle wewnątrz pokoju: środek największego
 * koła, a gdy wypadnie w otworze (pokój w pokoju) — pierwszy punkt siatki wewnątrz.
 */
export function punktWPokoju(wielokat: Wielokat, otwory: readonly Wielokat[]): [number, number] {
  const m = miejsceEtykiety(wielokat).punkt;
  const kandydat: [number, number] = [Math.round(m[0]), Math.round(m[1])];
  if (wewnatrz(kandydat, wielokat, otwory)) return kandydat;
  const { min, max } = obwiednia(wielokat);
  for (const kroki of [8, 32, 128]) {
    for (let i = 1; i < kroki; i++) {
      for (let j = 1; j < kroki; j++) {
        const p: [number, number] = [
          Math.round(min[0] + ((max[0] - min[0]) * i) / kroki),
          Math.round(min[1] + ((max[1] - min[1]) * j) / kroki),
        ];
        if (wewnatrz(p, wielokat, otwory)) return p;
      }
    }
  }
  return kandydat;
}

/** Pierwszy wolny identyfikator `pokoj-N` wśród wszystkich identyfikatorów projektu. */
export function noweIdPokoju(projekt: Projekt): string {
  const zajete = new Set<string>();
  for (const o of projekt.objects) {
    zajete.add(o.id);
    if ('walls' in o) for (const w of o.walls) for (const x of w.openings) zajete.add(x.id);
    if ('doors' in o) for (const d of o.doors) zajete.add(d.id);
    if (o.type === 'house') {
      for (const x of o.roof.windows) zajete.add(x.id);
      for (const f of o.floors) {
        zajete.add(f.id);
        for (const x of [...f.rooms, ...f.stairs]) zajete.add(x.id);
      }
    }
  }
  let n = 1;
  while (zajete.has(`pokoj-${n}`)) n++;
  return `pokoj-${n}`;
}

/** Klucz pokoju zawierającego punkt (układ lokalny domu) w aktualnym projekcie albo null. */
export function kluczPokojuWPunkcie(
  projekt: Projekt,
  domId: string,
  floorId: string,
  punkt: Punkt,
): string | null {
  const { pomieszczenia } = pomieszczeniaKondygnacji(projekt, domId, floorId);
  return pomieszczenia.find((p) => wewnatrz(punkt, p.wielokat, p.otwory))?.klucz ?? null;
}
