import type { Punkt } from '@/geometria/odcinki';
import { srednicaPnia, srodekObiektu, type ObiektTypu } from '@/projekt/obiekty';
import type { Obiekt } from '@/projekt/schemat';
import { KOLORY_LINIOWE } from './materialy';
import {
  BudowniczySiatki,
  graniastoslup,
  okrag,
  wieko,
  type SiatkaObiektu,
  type V3,
} from './siatka';
import { punktNaScene, mmNaScene } from './uklad';
import {
  BOKI_KORONY,
  BOKI_PNIA,
  elipsoida,
  podstawaKoronyIglastej,
  stozek,
  wierzchPnia,
  wysokoscKoronyLisciastej,
} from './zielen';

/**
 * Instancje zieleni (E3-05, ADR-025). Drzewa i krzewy to jedyne liczne małe obiekty, więc
 * każdy rodzaj części rysujemy jednym `InstancedMesh` z siatki jednostkowej. Instancja to
 * tylko przesunięcie i skala wzdłuż osi (bez obrotu): pierścienie pnia i korony leżą w kątach
 * k · 60° i k · 30° od osi +x działki (faza w `zielen.ts` kompensuje `rot`), a zbiór tych kątów
 * jest symetryczny — wierzchołki są więc te same co w `siatkaObiektu` (ADR-023).
 * Metry tylko przez `uklad.ts`; siatki jednostkowe nie mają jednostki długości (r = 1, h = 1).
 */

export type RodzajInstancji = 'pien' | 'korona-lisciasta' | 'korona-iglasta' | 'krzew';

/** Stała kolejność rodzajów (i grup w `instancjeZieleni`). */
export const RODZAJE_INSTANCJI: readonly RodzajInstancji[] = [
  'pien',
  'korona-lisciasta',
  'korona-iglasta',
  'krzew',
];

/** Instancja: id obiektu, przesunięcie (m, układ sceny względem środka) i skala osi (m). */
export interface Instancja {
  id: string;
  przesuniecie: [number, number, number];
  skala: [number, number, number];
}

export interface GrupaInstancji {
  rodzaj: RodzajInstancji;
  siatka: SiatkaObiektu;
  instancje: Instancja[];
}

/** Czy obiekt idzie przez instancje: drzewo i krzew, poza iglastym z `height` < 3 mm (bez denka). */
export function czyInstancjonowany(o: Obiekt): boolean {
  if (o.type === 'shrub') return true;
  if (o.type !== 'tree') return false;
  return o.kind === 'deciduous' || podstawaKoronyIglastej(o) > 0;
}

/** Osie jednostkowe → układ sceny (x, h, −y) bez jednostek: tylko zamiana osi. */
const naOsieSceny = ([x, y, h]: V3): [number, number, number] => [x, h, y === 0 ? 0 : -y];

const BUDOWA_SIATKI: Readonly<Record<RodzajInstancji, () => SiatkaObiektu>> = {
  pien: () => {
    const bld = new BudowniczySiatki(naOsieSceny);
    graniastoslup(bld, 'pien', KOLORY_LINIOWE.kora, okrag([0, 0], 1, BOKI_PNIA, 0), 0, 1);
    return bld.zbuduj();
  },
  'korona-lisciasta': () => {
    const bld = new BudowniczySiatki(naOsieSceny);
    elipsoida(bld, [0, 0], 1, 1, 0, 0, KOLORY_LINIOWE.lisciaste);
    return bld.zbuduj();
  },
  'korona-iglasta': () => {
    const bld = new BudowniczySiatki(naOsieSceny);
    stozek(bld, [0, 0], 1, 0, 1, 0, KOLORY_LINIOWE.iglaste);
    // Denko na h = 0 (w `stozek` pomijane przy z0 = 0 — to wyjątek `czyInstancjonowany`).
    wieko(bld, 'korona', KOLORY_LINIOWE.iglaste, okrag([0, 0], 1, BOKI_KORONY, 0), 0, false);
    return bld.zbuduj();
  },
  krzew: () => {
    const bld = new BudowniczySiatki(naOsieSceny);
    elipsoida(bld, [0, 0], 1, 1, 0, 0, KOLORY_LINIOWE.krzew);
    return bld.zbuduj();
  },
};

const pamiec = new Map<RodzajInstancji, SiatkaObiektu>();

/** Siatka jednostkowa rodzaju (liczona raz): r = 1 w osiach poziomych, wysokość 0…1 albo −1…1. */
export function siatkaJednostkowa(rodzaj: RodzajInstancji): SiatkaObiektu {
  let siatka = pamiec.get(rodzaj);
  if (!siatka) {
    siatka = BUDOWA_SIATKI[rodzaj]();
    pamiec.set(rodzaj, siatka);
  }
  return siatka;
}

/** Wysokość terenu w punkcie (mm względem `y = 0` sceny, E11-03b): zieleń stoi na terenie w swoim punkcie. */
export type WysokoscTerenu = (p: Punkt) => number;

/** Instancja o środku rzutu `srodekRzutu`, podstawie/środku na `h0` i półosiach (mm). */
function instancja(
  id: string,
  srodekRzutu: Punkt,
  srodekSceny: Punkt,
  h0: number,
  promien: number,
  wysokosc: number,
  teren: WysokoscTerenu | undefined,
): Instancja {
  return {
    id,
    przesuniecie: punktNaScene(srodekRzutu, srodekSceny, h0 + (teren ? teren(srodekRzutu) : 0)),
    skala: [mmNaScene(promien), mmNaScene(wysokosc), mmNaScene(promien)],
  };
}

/**
 * Zieleń projektu pogrupowana w rodzaje instancji — zawsze 4 grupy w kolejności
 * `RODZAJE_INSTANCJI`; instancje w kolejności obiektów. Drzewo = pień + korona, krzew = jedna.
 */
export function instancjeZieleni(
  obiekty: readonly Obiekt[],
  srodek: Punkt,
  teren?: WysokoscTerenu,
): GrupaInstancji[] {
  const grupy = new Map<RodzajInstancji, Instancja[]>(RODZAJE_INSTANCJI.map((r) => [r, []]));
  const dodaj = (rodzaj: RodzajInstancji, i: Instancja) => grupy.get(rodzaj)?.push(i);
  for (const o of obiekty) {
    if (!czyInstancjonowany(o)) continue;
    if (o.type === 'shrub') {
      const s = srodekObiektu(o);
      dodaj('krzew', instancja(o.id, s, srodek, o.height / 2, o.size[0] / 2, o.height / 2, teren));
    } else if (o.type === 'tree') {
      dodajDrzewo(dodaj, o, srodekObiektu(o), srodek, teren);
    }
  }
  return RODZAJE_INSTANCJI.map((rodzaj) => ({
    rodzaj,
    siatka: siatkaJednostkowa(rodzaj),
    instancje: grupy.get(rodzaj) ?? [],
  }));
}

function dodajDrzewo(
  dodaj: (rodzaj: RodzajInstancji, i: Instancja) => void,
  o: ObiektTypu<'tree'>,
  s: Punkt,
  srodek: Punkt,
  teren: WysokoscTerenu | undefined,
): void {
  const promien = o.size[0] / 2;
  dodaj('pien', instancja(o.id, s, srodek, 0, srednicaPnia(o) / 2, wierzchPnia(o), teren));
  if (o.kind === 'deciduous') {
    const wysokoscKorony = wysokoscKoronyLisciastej(o);
    dodaj(
      'korona-lisciasta',
      instancja(o.id, s, srodek, o.height - wysokoscKorony / 2, promien, wysokoscKorony / 2, teren),
    );
  } else {
    const podstawa = podstawaKoronyIglastej(o);
    dodaj(
      'korona-iglasta',
      instancja(o.id, s, srodek, podstawa, promien, o.height - podstawa, teren),
    );
  }
}

/** Pojemność `InstancedMesh`: najbliższa potęga 2 ≥ n (min. 1) — `args` zmieniamy rzadko. */
export function pojemnoscInstancji(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}
