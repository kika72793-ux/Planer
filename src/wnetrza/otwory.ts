import type { Punkt } from '@/geometria/odcinki';
import { naUkladLokalny } from '@/geometria/ukladLokalny';
import { kondygnacjaSciany } from '@/projekt/kondygnacje';
import type { ObiektTypu } from '@/projekt/obiekty';
import { obrysLokalny } from '@/projekt/obrys';
import { DOMYSLNY_OTWOR } from '@/projekt/otwory';
import type { Obiekt } from '@/projekt/schemat';
import { WYSOKOSC_DRZWI_WEWNETRZNYCH } from '@/projekt/scianyDzialowe';
import type { Mm } from '@/wspolne/jednostki';

/**
 * Otwory w ścianach kondygnacji jako odcinki w rzucie (E13-05): wspólne dla przedmiaru
 * powierzchni (`powierzchnie.ts`) i wykończeń w 3D (`scena3d/wykonczenia3d.ts`). Czyste.
 */

type Dom = ObiektTypu<'house'>;

/** Odcinek otworu na linii ściany (układ lokalny domu) i zakres wysokości od posadzki kondygnacji. */
export interface OdcinekOtworu {
  od: Punkt;
  do: Punkt;
  /** Wysokość od posadzki: dolna i górna krawędź. */
  z0: Mm;
  z1: Mm;
  /** Ściana działowa: połowa grubości — otwór leży na osi, lica są po obu stronach. */
  pol?: Mm;
}

/**
 * Okna i drzwi ścian zewnętrznych kondygnacji: odcinek na licu wewnętrznym (bok obrysu przesunięty
 * do wnętrza o grubość ściany). Boki zerowej długości pomijamy.
 */
export function otworyZewnetrzne(dom: Dom, floorId: string): OdcinekOtworu[] {
  const obrys = obrysLokalny(dom);
  const wynik: OdcinekOtworu[] = [];
  for (const s of dom.walls) {
    const a = obrys[s.side] as Punkt;
    const b = obrys[(s.side + 1) % obrys.length] as Punkt;
    const dl = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (dl === 0) continue;
    const u: Punkt = [(b[0] - a[0]) / dl, (b[1] - a[1]) / dl];
    const n: Punkt = [-u[1] * dom.wallThickness, u[0] * dom.wallThickness];
    const na = (t: number): Punkt => [a[0] + u[0] * t + n[0], a[1] + u[1] * t + n[1]];
    for (const o of s.openings) {
      if (o.floor !== floorId) continue;
      const wym = DOMYSLNY_OTWOR[o.kind];
      const z0 = o.sill ?? wym.sill ?? 0;
      wynik.push({
        od: na(o.at),
        do: na(o.at + o.width),
        z0,
        z1: z0 + (o.height ?? wym.height ?? 0),
      });
    }
  }
  return wynik;
}

/**
 * Drzwi ścian działowych kondygnacji: odcinek na osi ściany z `pol` = połowa grubości (obie strony
 * sprawdza odbiorca). Drzwi przypisujemy do odcinka łamanej, na którym leży ich środek (albo do
 * ostatniego); odcinki zerowej długości pomijamy.
 */
export function drzwiDzialowe(
  obiekty: readonly Obiekt[],
  dom: Dom,
  floorId: string,
): (OdcinekOtworu & { pol: Mm })[] {
  const wynik: (OdcinekOtworu & { pol: Mm })[] = [];
  for (const o of obiekty) {
    if (o.type !== 'partition' || kondygnacjaSciany(o, obiekty) !== floorId) continue;
    const pts = o.points.map((p) => naUkladLokalny(p, dom.pos, dom.rot));
    for (const d of o.doors) {
      let poczatek = 0;
      for (let i = 0; i + 1 < pts.length; i++) {
        const p = pts[i] as Punkt;
        const q = pts[i + 1] as Punkt;
        const dl = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (dl === 0) continue;
        if (d.at + d.width / 2 <= poczatek + dl || i + 2 === pts.length) {
          const u: Punkt = [(q[0] - p[0]) / dl, (q[1] - p[1]) / dl];
          const t0 = d.at - poczatek;
          wynik.push({
            od: [p[0] + u[0] * t0, p[1] + u[1] * t0],
            do: [p[0] + u[0] * (t0 + d.width), p[1] + u[1] * (t0 + d.width)],
            z0: 0,
            z1: WYSOKOSC_DRZWI_WEWNETRZNYCH,
            pol: o.thickness / 2,
          });
          break;
        }
        poczatek += dl;
      }
    }
  }
  return wynik;
}
