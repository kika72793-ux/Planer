import type { Punkt } from '@/geometria/odcinki';
import type { ObiektTypu } from '@/projekt/obiekty';
import type { Mm } from '@/wspolne/jednostki';
import { KOLORY_LINIOWE } from './materialy';
import { dodajSamochod, miesciSieSamochod } from './samochod';
import { graniastoslup, wieko, type BudowniczySiatki } from './siatka';

/**
 * Nawierzchnie (ADR-023): płyty rzutu bez spodu (ściany boczne od h = 0, nic nie leży
 * w płaszczyźnie terenu), z ciemniejszą krawędzią (boki w kolorze `krawedz`). Wierzchy różnią się o co najmniej 20 mm, więc nachodzące na siebie
 * nawierzchnie nie migoczą.
 */

export const WYSOKOSC_PODJAZDU: Mm = 50;
export const WYSOKOSC_MIEJSCA_POSTOJOWEGO: Mm = 70;
/** Najmniejsza wysokość tarasu: taras na gruncie (`elevation` < 90) też wystaje nad teren. */
export const MIN_WYSOKOSC_TARASU: Mm = 90;

export type Nawierzchnia = ObiektTypu<'terrace'> | ObiektTypu<'driveway'> | ObiektTypu<'parking'>;

/** Wysokość wierzchu płyty (mm) nad terenem. */
export function wysokoscNawierzchni(o: Nawierzchnia): Mm {
  switch (o.type) {
    case 'driveway':
      return WYSOKOSC_PODJAZDU;
    case 'parking':
      return WYSOKOSC_MIEJSCA_POSTOJOWEGO;
    case 'terrace':
      return Math.max(o.elevation, MIN_WYSOKOSC_TARASU);
  }
}

const KOLOR = {
  driveway: KOLORY_LINIOWE.kostka,
  parking: KOLORY_LINIOWE.postoj,
  terrace: KOLORY_LINIOWE.deski,
} as const;

/** Płyta rzutu (część `nawierzchnia`); na miejscu postojowym — samochód, jeśli się mieści. */
export function dodajNawierzchnie(bld: BudowniczySiatki, o: Nawierzchnia): void {
  const [w, d] = o.size;
  const rogi: Punkt[] = [
    [0, 0],
    [w, 0],
    [w, d],
    [0, d],
  ];
  const wysokosc = wysokoscNawierzchni(o);
  // Krawędź (E9-04): boki płyty w kolorze betonowego obrzeża, wierzch w kolorze nawierzchni —
  // ta sama bryła i liczba trójkątów, tylko podział koloru.
  graniastoslup(bld, 'nawierzchnia', KOLORY_LINIOWE.krawedz, rogi, 0, wysokosc);
  wieko(bld, 'nawierzchnia', KOLOR[o.type], rogi, wysokosc, true);
  if (o.type === 'parking' && miesciSieSamochod(o)) dodajSamochod(bld, o.size, wysokosc);
}
