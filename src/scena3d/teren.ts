import type { Dzialka } from '@/projekt/schemat';
import type { Punkt } from '@/geometria/odcinki';
import { obwiednia } from '@/geometria/wielokat';
import { siatkaObrzeza } from './grafika/obrzeze';
import type { SiatkaObiektu } from './siatka';
import { punktNaScene, punktRzutuNaScene, srodekSceny } from './uklad';

/** Margines otoczenia wokół obwiedni granicy (ADR-021): 100 m. */
export const MARGINES_OTOCZENIA = 100_000;

/** Wysokość linii granicy nad terenem: 2 cm. */
export const WYSOKOSC_GRANICY = 20;

export type Punkt2M = [number, number];
export type Punkt3M = [number, number, number];

export interface ModelTerenu {
  /** Kontur działki (x, y) w metrach względem środka sceny — do `Shape`. */
  dzialka: Punkt2M[];
  /** Otoczenie: kwadrat zewnętrzny z otworem w kształcie granicy. */
  otoczenie: { zewnatrz: Punkt2M[]; otwor: Punkt2M[] };
  /** Zamknięta linia granicy (x, h, −y) w metrach, 2 cm nad terenem. */
  granica: Punkt3M[];
  /** Bok przy drodze (dwa punkty na wysokości linii granicy) albo `null`. */
  bokDrogi: [Punkt3M, Punkt3M] | null;
  /** Obrzeże działki (E9-04): niski pas wzdłuż granicy, krawężnik przy drodze; metry względem środka. */
  obrzeze: SiatkaObiektu;
}

/** Teren działki i otoczenia jako zwykłe tablice liczb (metry). Nie zmienia `site`. */
export function modelTerenu(site: Pick<Dzialka, 'boundary' | 'road'>, srodek?: Punkt): ModelTerenu {
  const granica = site.boundary as readonly Punkt[];
  const s = srodek ?? srodekSceny(granica);
  const { min, max } = obwiednia(granica);
  const dzialka = granica.map((p) => punktRzutuNaScene(p, s));
  const zewnatrz: Punkt[] = [
    [min[0] - MARGINES_OTOCZENIA, min[1] - MARGINES_OTOCZENIA],
    [max[0] + MARGINES_OTOCZENIA, min[1] - MARGINES_OTOCZENIA],
    [max[0] + MARGINES_OTOCZENIA, max[1] + MARGINES_OTOCZENIA],
    [min[0] - MARGINES_OTOCZENIA, max[1] + MARGINES_OTOCZENIA],
  ];
  const linia = granica.map((p) => punktNaScene(p, s, WYSOKOSC_GRANICY));
  const n = granica.length;
  const droga = site.road;
  const a = droga ? linia[droga.edge] : undefined;
  const b = droga ? linia[(droga.edge + 1) % n] : undefined;
  return {
    dzialka,
    otoczenie: { zewnatrz: zewnatrz.map((p) => punktRzutuNaScene(p, s)), otwor: dzialka },
    granica: [...linia, ...linia.slice(0, 1)],
    bokDrogi: a && b ? [a, b] : null,
    obrzeze: siatkaObrzeza(granica, droga?.edge, s),
  };
}
