import type { Punkt } from '@/geometria/odcinki';
import {
  GRUBOSC_DACHU,
  polacieDachu,
  wysokoscDachu,
  type ObiektZDachemIWysokoscia,
} from '@/projekt/dach';
import type { ObiektTypu } from '@/projekt/obiekty';
import type { Mm } from '@/wspolne/jednostki';
import { dodajDach } from './dachy';
import { KOLORY_LINIOWE } from './materialy';
import { dodajSamochod, miesciSieSamochod } from './samochod';
import { pudelko, type BudowniczySiatki } from './siatka';
import { przeciecia } from './wielokaty2d';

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
  /**
   * Wysokość słupa (mm): najwyższy punkt spodu dachu nad przekrojem, ale nie wyżej niż spód
   * w najniższym punkcie przekroju + `GRUBOSC_DACHU` (słup nie wystaje ponad pokrycie).
   */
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
  const polacie = polacieDachu(o).map((p) => p.lokalnie);
  return srodki.map((srodek) => {
    const rogi: Punkt[] = [
      [srodek[0] - pol, srodek[1] - pol],
      [srodek[0] + pol, srodek[1] - pol],
      [srodek[0] + pol, srodek[1] + pol],
      [srodek[0] - pol, srodek[1] + pol],
    ];
    // Spód dachu to minimum płaszczyzn (wklęsły, kawałkami liniowy): maksimum leży w narożach
    // przekroju, na przecięciach boków przekroju z krawędziami połaci albo w wierzchołku połaci.
    const kandydaci: Punkt[] = [...rogi];
    rogi.forEach((a, i) => {
      const b = rogi[(i + 1) % 4] as Punkt;
      const dl = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (const t of przeciecia(a, b, polacie)) {
        kandydaci.push([a[0] + ((b[0] - a[0]) * t) / dl, a[1] + ((b[1] - a[1]) * t) / dl]);
      }
    });
    for (const w of polacie) {
      for (const v of w) {
        if (Math.abs(v[0] - srodek[0]) <= pol && Math.abs(v[1] - srodek[1]) <= pol)
          kandydaci.push(v);
      }
    }
    const najwyzej = Math.max(...kandydaci.map((k) => wysokoscDachu(o, k)));
    // Minimum wklęsłej funkcji leży w narożu przekroju.
    const najnizej = Math.min(...rogi.map((r) => wysokoscDachu(o, r)));
    return {
      srodek,
      przekroj,
      wysokosc: Math.min(najwyzej, najnizej + GRUBOSC_DACHU),
    };
  });
}

/** Przekrój słupa (kwadrat) w układzie lokalnym obiektu; model i kolizje spaceru (ADR-024). */
export function rogiSlupaZadaszenia(slup: SlupZadaszenia): Punkt[] {
  const pol = slup.przekroj / 2;
  const [cx, cy] = slup.srodek;
  return [
    [cx - pol, cy - pol],
    [cx + pol, cy - pol],
    [cx + pol, cy + pol],
    [cx - pol, cy + pol],
  ];
}

/** Wiata albo altana: słupy (część `slupy`), dach i — pod wiatą z `parking` — samochód. */
export function dodajZadaszenie(bld: BudowniczySiatki, o: ObiektTypu<'carport' | 'gazebo'>): void {
  for (const slup of slupyZadaszenia(o)) {
    pudelko(bld, 'slupy', KOLORY_LINIOWE.drewno, rogiSlupaZadaszenia(slup), 0, slup.wysokosc);
  }
  dodajDach(bld, o);
  if (o.type === 'carport' && miesciSieSamochod(o)) dodajSamochod(bld, o.size, 0);
}
