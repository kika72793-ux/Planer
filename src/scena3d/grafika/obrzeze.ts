import type { Punkt } from '@/geometria/odcinki';
import { odsunWielokat } from '@/geometria/wielokat';
import type { Mm } from '@/wspolne/jednostki';
import { KOLORY_LINIOWE } from '@/scena3d/materialy';
import { BudowniczySiatki, type SiatkaObiektu, type V3 } from '@/scena3d/siatka';
import { punktNaScene } from '@/scena3d/uklad';

/**
 * Obrzeże działki w 3D (E9-04): niski pas wzdłuż granicy zamiast cienkiej linii — krawężnik przy
 * drodze (wyższy i jasny) i betonowa opaska na pozostałych bokach. Czysty (bez Three.js).
 * Pas leży na obu stronach granicy (kilka cm na zewnątrz, reszta do wnętrza), od h = 0, więc nic
 * nie leży w płaszczyźnie terenu; ścianki boczne i wierzch to 6 trójkątów na bok.
 */

/** Szerokość pasa w głąb działki i na zewnątrz granicy (mm). */
export const SZEROKOSC_DO_WNETRZA: Mm = 90;
export const SZEROKOSC_NA_ZEWNATRZ: Mm = 60;
/** Wysokość opaski i krawężnika przy drodze (mm). */
export const WYSOKOSC_OPASKI: Mm = 30;
export const WYSOKOSC_KRAWEZNIKA: Mm = 120;

/**
 * Siatka obrzeża: `granica` w mm (układ działki), `bokDrogi` — numer boku przy drodze (krawężnik)
 * albo `undefined`. Siatka w metrach w układzie sceny względem `srodek`; pusta dla granicy
 * o mniej niż 3 wierzchołkach.
 */
export function siatkaObrzeza(
  granica: readonly Punkt[],
  bokDrogi: number | undefined,
  srodek: Punkt,
): SiatkaObiektu {
  const n = granica.length;
  const bld = new BudowniczySiatki(([x, y, h]: V3) => punktNaScene([x, y], srodek, h));
  if (n < 3) return bld.zbuduj();
  const zewn = odsunWielokat(granica, SZEROKOSC_NA_ZEWNATRZ);
  const wewn = odsunWielokat(granica, -SZEROKOSC_DO_WNETRZA);
  const wysokosc = (i: number) => (i === bokDrogi ? WYSOKOSC_KRAWEZNIKA : WYSOKOSC_OPASKI);
  const na = (p: Punkt, z: number): V3 => [p[0], p[1], z];
  for (let i = 0; i < n; i++) {
    const k = (i + 1) % n;
    const [zi, zk, wi, wk] = [zewn[i], zewn[k], wewn[i], wewn[k]] as [Punkt, Punkt, Punkt, Punkt];
    const h = wysokosc(i);
    const poprzedni = wysokosc((i + n - 1) % n);
    const nastepny = wysokosc(k);
    const kolor = i === bokDrogi ? KOLORY_LINIOWE.krawezniki : KOLORY_LINIOWE.obrzeze;
    // Kierunek „na zewnątrz” boku: od linii wewnętrznej do zewnętrznej (obieg dobiera budowniczy).
    const naZewnatrz: V3 = [zi[0] - wi[0] + (zk[0] - wk[0]), zi[1] - wi[1] + (zk[1] - wk[1]), 0];
    const doWewnatrz: V3 = [-naZewnatrz[0], -naZewnatrz[1], 0];
    bld.czworokat('nawierzchnia', na(zi, h), na(zk, h), na(wk, h), na(wi, h), kolor, [0, 0, 1]);
    // Ścianki dzielimy na wysokościach sąsiednich boków: pierścień jest szczelny (bez węzłów T).
    const progi = [...new Set([0, poprzedni, nastepny, h])]
      .filter((z) => z <= h)
      .sort((a, b) => a - b);
    for (let j = 0; j + 1 < progi.length; j++) {
      const [z0, z1] = [progi[j] as number, progi[j + 1] as number];
      bld.czworokat(
        'nawierzchnia',
        na(zi, z0),
        na(zk, z0),
        na(zk, z1),
        na(zi, z1),
        kolor,
        naZewnatrz,
      );
      bld.czworokat(
        'nawierzchnia',
        na(wi, z0),
        na(wk, z0),
        na(wk, z1),
        na(wi, z1),
        kolor,
        doWewnatrz,
      );
    }
    // Stopień między bokami o różnej wysokości (koniec krawężnika): ścianka czołowa wyższego pasa
    // od wysokości niższego do swojej, zwrócona w stronę niższego boku.
    if (nastepny !== h) {
      const wyzszy = h > nastepny;
      const dokad = (wyzszy ? granica[(k + 1) % n] : granica[i]) as Punkt;
      const od = granica[k] as Punkt;
      bld.czworokat(
        'nawierzchnia',
        na(zk, Math.min(h, nastepny)),
        na(wk, Math.min(h, nastepny)),
        na(wk, Math.max(h, nastepny)),
        na(zk, Math.max(h, nastepny)),
        KOLORY_LINIOWE.krawezniki,
        [dokad[0] - od[0], dokad[1] - od[1], 0],
      );
    }
  }
  return bld.zbuduj();
}
