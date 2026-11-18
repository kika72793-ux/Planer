import type { Obwiednia } from '@/geometria/wielokat';
import { obwiednia } from '@/geometria/wielokat';
import type { Punkt } from '@/geometria/odcinki';
import type { Projekt } from '@/projekt/schemat';
import { rysunekObiektu } from '@/widok2d/obiekty2d';

/**
 * Koniec asystenta (E23-02b): czyste przeliczenie dla „wow” — obwiednia domów do dopasowania rzutu 2D
 * (kadr 3D: `ustawKadrOdDrogi`). Bez Reacta; ładowane tylko z leniwego kawałka asystenta.
 */

/** Obwiednia (mm świata) obrysów i okapów wszystkich domów; brak domów → `null` (rzut zostaje dopasowany do działki). */
export function obwiedniaDomow(projekt: Projekt): Obwiednia | null {
  const punkty: Punkt[] = [];
  for (const o of projekt.objects) {
    if (o.type !== 'house') continue;
    const r = rysunekObiektu(o);
    punkty.push(...(r.obrys ?? []), ...(r.okap ?? []));
  }
  return punkty.length > 0 ? obwiednia(punkty) : null;
}
