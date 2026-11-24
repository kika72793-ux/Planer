import type { Punkt } from '@/geometria/odcinki';
import { czyWielokatWWielokacie } from '@/geometria/wielokat';
import {
  GRUBOSC_DACHU,
  polacieDachu,
  wysokoscPolaci,
  type ObiektZDachemIWysokoscia,
  type PolacDachu,
} from '@/projekt/dach';
import type { Mm } from '@/wspolne/jednostki';
import { KOLORY_LINIOWE, type Rgb } from './materialy';
import type { BudowniczySiatki, V3 } from './siatka';
import { triangulacja } from './wielokaty2d';

/** Rama okna dachowego z każdej strony (mm): wycięcie w pokryciu jest o tyle mniejsze od okna. */
export const RAMA_OKNA_DACHOWEGO: Mm = 50;

/** Głębokość szyby okna dachowego pod wierzchem pokrycia (mm). */
export const GLEBOKOSC_SZYBY: Mm = 50;

const ROWNE = 1e-6;

const rowne = (a: Punkt, b: Punkt) =>
  Math.abs(a[0] - b[0]) < ROWNE && Math.abs(a[1] - b[1]) < ROWNE;

/** Czy bok p→q połaci jest też bokiem q→p innej połaci (kalenica, naroże) — wtedy leży wewnątrz bryły. */
function bokWspolny(polacie: readonly PolacDachu[], numer: number, p: Punkt, q: Punkt): boolean {
  return polacie.some(
    (inna, i) =>
      i !== numer &&
      inna.lokalnie.some((c, j) => {
        const d = inna.lokalnie[(j + 1) % inna.lokalnie.length] as Punkt;
        return rowne(c, q) && rowne(d, p);
      }),
  );
}

function narozniki(pos: Punkt, size: readonly [number, number], margines: number): Punkt[] {
  return [
    [pos[0] + margines, pos[1] + margines],
    [pos[0] + size[0] - margines, pos[1] + margines],
    [pos[0] + size[0] - margines, pos[1] + size[1] - margines],
    [pos[0] + margines, pos[1] + size[1] - margines],
  ];
}

/**
 * Dach: dla każdej połaci spód (podbitka), wierzch pokrycia o `GRUBOSC_DACHU` wyżej, czoła na
 * bokach leżących na obrysie okapu i okna dachowe jako płytkie wycięcia w wierzchu (część
 * `okna-dachowe`: ościeża w kolorze ramy i szyba 50 mm pod wierzchem). Połać jest płaska
 * w 3D, więc triangulacja jej rzutu podniesiona na płaszczyznę jest dokładna.
 * `kolorSzyby` — szyba okien dachowych (domyślnie `szyba`; szczegóły architektury E9-10 dają ciemne szkło).
 */
export function dodajDach(
  bld: BudowniczySiatki,
  o: ObiektZDachemIWysokoscia,
  kolorSzyby: Rgb = KOLORY_LINIOWE.szyba,
): void {
  const polacie = polacieDachu(o);
  const kolorPokrycia = o.roof.type === 'flat' ? KOLORY_LINIOWE.papa : KOLORY_LINIOWE.dachowka;
  const okna = o.roof.windows.filter(
    (w) => w.size[0] > 2 * RAMA_OKNA_DACHOWEGO && w.size[1] > 2 * RAMA_OKNA_DACHOWEGO,
  );
  polacie.forEach((polac, numer) => {
    const wysoko = (p: Punkt, dodatek: number): V3 => [
      p[0],
      p[1],
      wysokoscPolaci(o, polac, p) + dodatek,
    ];
    const kontur = polac.lokalnie;

    // Spód.
    const spod = triangulacja(kontur);
    for (const [i, j, k] of spod.trojkaty) {
      const [a, b, c] = [spod.punkty[i], spod.punkty[j], spod.punkty[k]] as [Punkt, Punkt, Punkt];
      bld.trojkat(
        'dach',
        wysoko(a, 0),
        wysoko(b, 0),
        wysoko(c, 0),
        KOLORY_LINIOWE.podbitka,
        [0, 0, -1],
      );
    }

    // Wierzch z wycięciami okien dachowych leżących na tej połaci.
    const naPolaci = okna.filter((w) =>
      czyWielokatWWielokacie(narozniki(w.pos, w.size, 0), kontur),
    );
    const dziury = naPolaci.map((w) => narozniki(w.pos, w.size, RAMA_OKNA_DACHOWEGO));
    const wierzch = triangulacja(kontur, dziury);
    for (const [i, j, k] of wierzch.trojkaty) {
      const [a, b, c] = [wierzch.punkty[i], wierzch.punkty[j], wierzch.punkty[k]] as [
        Punkt,
        Punkt,
        Punkt,
      ];
      bld.trojkat(
        'dach',
        wysoko(a, GRUBOSC_DACHU),
        wysoko(b, GRUBOSC_DACHU),
        wysoko(c, GRUBOSC_DACHU),
        kolorPokrycia,
        [0, 0, 1],
      );
    }

    // Czoła: tylko boki na obrysie okapu.
    kontur.forEach((p, i) => {
      const q = kontur[(i + 1) % kontur.length] as Punkt;
      if (bokWspolny(polacie, numer, p, q)) return;
      bld.czworokat(
        'dach',
        wysoko(p, 0),
        wysoko(q, 0),
        wysoko(q, GRUBOSC_DACHU),
        wysoko(p, GRUBOSC_DACHU),
        kolorPokrycia,
        [q[1] - p[1], p[0] - q[0], 0],
      );
    });

    // Okna dachowe: ościeża do szyby.
    for (const dziura of dziury) {
      const srodek: Punkt = [
        dziura.reduce((s, p) => s + p[0], 0) / dziura.length,
        dziura.reduce((s, p) => s + p[1], 0) / dziura.length,
      ];
      dziura.forEach((p, i) => {
        const q = dziura[(i + 1) % dziura.length] as Punkt;
        bld.czworokat(
          'okna-dachowe',
          wysoko(p, GRUBOSC_DACHU),
          wysoko(q, GRUBOSC_DACHU),
          wysoko(q, GRUBOSC_DACHU - GLEBOKOSC_SZYBY),
          wysoko(p, GRUBOSC_DACHU - GLEBOKOSC_SZYBY),
          KOLORY_LINIOWE.rama,
          [srodek[0] - (p[0] + q[0]) / 2, srodek[1] - (p[1] + q[1]) / 2, 0],
        );
      });
      const [a, b, c, d] = dziura as [Punkt, Punkt, Punkt, Punkt];
      const szyba = (p: Punkt) => wysoko(p, GRUBOSC_DACHU - GLEBOKOSC_SZYBY);
      bld.czworokat('okna-dachowe', szyba(a), szyba(b), szyba(c), szyba(d), kolorSzyby, [0, 0, 1]);
    }
  });
}
