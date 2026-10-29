import type { Obiekt } from '@/projekt/schemat';
import { KATEGORIA, maPolozenie, maWysokosc, rzutObiektu, type Kategoria } from '@/projekt/obiekty';
import type { Punkt } from '@/geometria/odcinki';
import { mmNaScene, punktRzutuNaScene } from './uklad';

/** Wysokość nawierzchni i instalacji w bryłach zastępczych (ADR-021): 5 cm. */
export const WYSOKOSC_NAWIERZCHNI = 50;

export interface BrylaZastepcza {
  id: string;
  /** Rzut (x, y) w metrach względem środka sceny, do `Shape`. */
  kontur: [number, number][];
  /** Wysokość graniastosłupa w metrach. */
  wysokosc: number;
  kategoria: Kategoria;
}

function wysokoscMm(o: Obiekt): number {
  if (maWysokosc(o)) return o.height;
  if (o.type === 'terrace' && o.elevation > 0) return o.elevation;
  return WYSOKOSC_NAWIERZCHNI;
}

/** Bryły zastępcze obiektów (ADR-021): graniastosłup rzutu; ogrodzenia pomijamy. */
export function brylyZastepcze(obiekty: readonly Obiekt[], srodek: Punkt): BrylaZastepcza[] {
  const wynik: BrylaZastepcza[] = [];
  for (const o of obiekty) {
    if (!maPolozenie(o)) continue;
    wynik.push({
      id: o.id,
      kontur: rzutObiektu(o).map((p) => punktRzutuNaScene(p, srodek)),
      wysokosc: mmNaScene(wysokoscMm(o)),
      kategoria: KATEGORIA[o.type],
    });
  }
  return wynik;
}
