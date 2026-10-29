import type { Punkt } from '@/geometria/odcinki';
import { wysokoscDachu, type ObiektZDachemIWysokoscia } from '@/projekt/dach';
import type { Mm } from '@/wspolne/jednostki';
import { dodajDach } from './dachy';
import { KOLORY_LINIOWE } from './materialy';
import { pudelko, type BudowniczySiatki } from './siatka';

/** Przekrój słupa (mm): wiata 120 × 120, altana 100 × 100 (ADR-022). */
export const PRZEKROJ_SLUPA: Readonly<Record<'carport' | 'gazebo', Mm>> = {
  carport: 120,
  gazebo: 100,
};

/** Największy rozstaw osi słupów (mm). */
export const MAKS_ROZSTAW_SLUPOW: Mm = 3000;

export interface SlupZadaszenia {
  /** Środek przekroju w układzie lokalnym obiektu (mm). */
  srodek: Punkt;
  przekroj: Mm;
  /** Wysokość słupa: najwyższy punkt spodu dachu nad jego przekrojem (mm). */
  wysokosc: number;
}

/** Położenia słupów na jednym boku: równo między końcami, rozstaw ≤ `MAKS_ROZSTAW_SLUPOW`. */
function posrednie(od: number, doS: number): number[] {
  const przeslo = Math.max(0, doS - od);
  const liczba = Math.max(1, Math.ceil(przeslo / MAKS_ROZSTAW_SLUPOW - 1e-9));
  return Array.from({ length: liczba - 1 }, (_, i) => od + (przeslo * (i + 1)) / liczba);
}

/**
 * Słupy wiaty i altany: w narożnikach rzutu licem zewnętrznym w obrysie oraz pośrednie na
 * bokach tak, by rozstaw osi nie przekraczał 3000 mm. Każdy sięga do najwyższego punktu
 * spodu dachu nad swoim przekrojem — wchodzi w pokrycie, bez szczeliny.
 */
export function slupyZadaszenia(
  o: ObiektZDachemIWysokoscia & { type: 'carport' | 'gazebo' },
): SlupZadaszenia[] {
  const przekroj = PRZEKROJ_SLUPA[o.type];
  const pol = przekroj / 2;
  const [w, d] = o.size;
  const x0 = pol;
  const x1 = w - pol;
  const y0 = pol;
  const y1 = d - pol;
  const srodki: Punkt[] = [
    [x0, y0],
    ...posrednie(x0, x1).map((x): Punkt => [x, y0]),
    [x1, y0],
    ...posrednie(y0, y1).map((y): Punkt => [x1, y]),
    [x1, y1],
    ...posrednie(x0, x1)
      .reverse()
      .map((x): Punkt => [x, y1]),
    [x0, y1],
    ...posrednie(y0, y1)
      .reverse()
      .map((y): Punkt => [x0, y]),
  ];
  return srodki.map((srodek) => {
    const rogi: Punkt[] = [
      [srodek[0] - pol, srodek[1] - pol],
      [srodek[0] + pol, srodek[1] - pol],
      [srodek[0] + pol, srodek[1] + pol],
      [srodek[0] - pol, srodek[1] + pol],
    ];
    return {
      srodek,
      przekroj,
      wysokosc: Math.max(...rogi.map((r) => wysokoscDachu(o, r))),
    };
  });
}

/** Wiata albo altana: słupy (część `slupy`) i dach. */
export function dodajZadaszenie(
  bld: BudowniczySiatki,
  o: ObiektZDachemIWysokoscia & { type: 'carport' | 'gazebo' },
): void {
  for (const slup of slupyZadaszenia(o)) {
    const pol = slup.przekroj / 2;
    const [cx, cy] = slup.srodek;
    const rogi: Punkt[] = [
      [cx - pol, cy - pol],
      [cx + pol, cy - pol],
      [cx + pol, cy + pol],
      [cx - pol, cy + pol],
    ];
    pudelko(bld, 'slupy', KOLORY_LINIOWE.drewno, rogi, 0, slup.wysokosc);
  }
  dodajDach(bld, o);
}
