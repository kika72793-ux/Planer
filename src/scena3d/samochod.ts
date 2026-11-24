import type { Punkt } from '@/geometria/odcinki';
import type { ObiektTypu } from '@/projekt/obiekty';
import type { Mm } from '@/wspolne/jednostki';
import { KOLORY_LINIOWE, type Rgb } from './materialy';
import { okrag, type BudowniczySiatki, type V3 } from './siatka';

/**
 * Samochód osobowy z prostych brył (ADR-023): element modelu, nie dane projektu. Stoi na
 * każdym miejscu postojowym i pod wiatą z `parking: true`, o ile się mieści.
 */

/** Długość × szerokość × wysokość typowego auta klasy kompakt (mm). */
export const WYMIARY_SAMOCHODU = { dlugosc: 4500, szerokosc: 1800, wysokosc: 1500 } as const;

/** Słupy wiaty zabierają po 120 mm z każdej strony (`PRZEKROJ_SLUPA.carport`, ADR-022). */
const ZAJETE_PRZEZ_SLUPY: Mm = 2 * 120;
/** Wiata musi mieć 100 mm zapasu nad dachem auta. */
const ZAPAS_POD_DACHEM: Mm = 100;

const PROMIEN_KOLA: Mm = 300;
const SZEROKOSC_OPONY: Mm = 200;
const WCIECIE_KOLA: Mm = 20;
const ROZSTAW_OD_KRAWEDZI: Mm = 800;
const BOKI_KOLA = 8;
const DNO_NADWOZIA: Mm = 300;
const GORA_NADWOZIA: Mm = 900;

function miesci(rozmiar: readonly [Mm, Mm], odjete: Mm): boolean {
  const krotszy = Math.min(rozmiar[0], rozmiar[1]) - odjete;
  const dluzszy = Math.max(rozmiar[0], rozmiar[1]) - odjete;
  return krotszy >= WYMIARY_SAMOCHODU.szerokosc && dluzszy >= WYMIARY_SAMOCHODU.dlugosc;
}

/**
 * Czy samochód mieści się na miejscu postojowym (krótszy bok ≥ 1800, dłuższy ≥ 4500) albo
 * pod wiatą z `parking: true` (to samo po odjęciu słupów i wysokość ≥ 1600).
 */
export function miesciSieSamochod(o: ObiektTypu<'parking'> | ObiektTypu<'carport'>): boolean {
  if (o.type === 'parking') return miesci(o.size, 0);
  return (
    o.parking &&
    miesci(o.size, ZAJETE_PRZEZ_SLUPY) &&
    o.height >= WYMIARY_SAMOCHODU.wysokosc + ZAPAS_POD_DACHEM
  );
}

/** Ustawienie auta w prostokącie obiektu: oś jazdy (x albo y lokalnie) i przesunięcia. */
function ustawienieSamochodu(rozmiar: readonly [Mm, Mm]) {
  const wzdluzX = rozmiar[0] > rozmiar[1];
  const [dl, szer] = wzdluzX ? [rozmiar[0], rozmiar[1]] : [rozmiar[1], rozmiar[0]];
  return {
    wzdluzX,
    u0: (dl - WYMIARY_SAMOCHODU.dlugosc) / 2,
    v0: (szer - WYMIARY_SAMOCHODU.szerokosc) / 2,
  };
}

/**
 * Obrys nadwozia auta w rzucie, w układzie lokalnym obiektu (4 wierzchołki). Jedyne miejsce,
 * które wylicza położenie auta: używa go model (`dodajSamochod`) i kolizje spaceru (ADR-024).
 */
export function obrysSamochodu(rozmiar: readonly [Mm, Mm]): [Punkt, Punkt, Punkt, Punkt] {
  const { wzdluzX, u0, v0 } = ustawienieSamochodu(rozmiar);
  const { dlugosc: L, szerokosc: W } = WYMIARY_SAMOCHODU;
  const p = (u: number, v: number): Punkt => (wzdluzX ? [u0 + u, v0 + v] : [v0 + v, u0 + u]);
  return [p(0, 0), p(L, 0), p(L, W), p(0, W)];
}

/**
 * Samochód wyśrodkowany w prostokącie `rozmiar` obiektu, wzdłuż jego dłuższego boku (kwadrat —
 * wzdłuż lokalnego y), przodem w stronę rosnącej współrzędnej lokalnej; stoi na wysokości `z0`.
 * Części: nadwozie [300, 900] z dnem, kabina [900, 1500] bez dna (boki w kolorze szyby),
 * cztery koła — graniastosłupy 8-kątne o osi poprzecznej, licem zewnętrznym 20 mm wewnątrz
 * boku nadwozia (brak ścian współpłaszczyznowych).
 */
export function dodajSamochod(bld: BudowniczySiatki, rozmiar: readonly [Mm, Mm], z0: Mm): void {
  const H = WYMIARY_SAMOCHODU.wysokosc;
  const { wzdluzX } = ustawienieSamochodu(rozmiar);
  // Nadwozie z obrysu (jedno źródło prostokąta): początek (u0, v0) i wymiary L × W w osiach auta.
  const [o00, oL0, , o0W] = obrysSamochodu(rozmiar);
  const [u0, v0] = wzdluzX ? [o00[0], o00[1]] : [o00[1], o00[0]];
  const L = wzdluzX ? oL0[0] - o00[0] : oL0[1] - o00[1];
  const W = wzdluzX ? o0W[1] - o00[1] : o0W[0] - o00[0];
  // (u, v, h) w układzie auta → układ lokalny obiektu; zamiana osi jest odbiciem, ale
  // kierunek przodu trójkąta wyznacza normalna, którą przekształcamy tak samo.
  const punkt = (u: number, v: number, h: number): V3 =>
    wzdluzX ? [u0 + u, v0 + v, z0 + h] : [v0 + v, u0 + u, z0 + h];
  const kierunek = (nu: number, nv: number, nh: number): V3 =>
    wzdluzX ? [nu, nv, nh] : [nv, nu, nh];

  /** Prostopadłościan [ua, ub] × [va, vb] × [ha, hb]: boki w `kolorBokow`, góra w `kolorGory`. */
  const kostka = (
    [ua, ub, va, vb, ha, hb]: readonly [number, number, number, number, number, number],
    kolorBokow: Rgb,
    kolorGory: Rgb,
    dno: boolean,
  ) => {
    const sciana = (a: V3, b: V3, c: V3, d: V3, n: V3, kolor: Rgb) =>
      bld.czworokat(
        'samochod',
        punkt(...a),
        punkt(...b),
        punkt(...c),
        punkt(...d),
        kolor,
        kierunek(...n),
      );
    sciana([ua, va, ha], [ub, va, ha], [ub, va, hb], [ua, va, hb], [0, -1, 0], kolorBokow);
    sciana([ub, va, ha], [ub, vb, ha], [ub, vb, hb], [ub, va, hb], [1, 0, 0], kolorBokow);
    sciana([ub, vb, ha], [ua, vb, ha], [ua, vb, hb], [ub, vb, hb], [0, 1, 0], kolorBokow);
    sciana([ua, vb, ha], [ua, va, ha], [ua, va, hb], [ua, vb, hb], [-1, 0, 0], kolorBokow);
    sciana([ua, va, hb], [ub, va, hb], [ub, vb, hb], [ua, vb, hb], [0, 0, 1], kolorGory);
    if (dno) sciana([ua, va, ha], [ub, va, ha], [ub, vb, ha], [ua, vb, ha], [0, 0, -1], kolorBokow);
  };

  const karoseria = KOLORY_LINIOWE.karoseria;
  kostka([0, L, 0, W, DNO_NADWOZIA, GORA_NADWOZIA], karoseria, karoseria, true);
  kostka(
    [0.25 * L, 0.8 * L, 0.05 * W, 0.95 * W, GORA_NADWOZIA, H],
    KOLORY_LINIOWE.szyba,
    karoseria,
    false,
  );

  const opona = KOLORY_LINIOWE.opona;
  // Przekrój koła w płaszczyźnie (u, h): wierzchołki na okręgu, jeden na samym dole.
  const przekroj = okrag([0, 0], PROMIEN_KOLA, BOKI_KOLA, 0);
  for (const uKola of [ROZSTAW_OD_KRAWEDZI, L - ROZSTAW_OD_KRAWEDZI]) {
    for (const [vOd, vDo] of [
      [WCIECIE_KOLA, WCIECIE_KOLA + SZEROKOSC_OPONY],
      [W - WCIECIE_KOLA - SZEROKOSC_OPONY, W - WCIECIE_KOLA],
    ] as const) {
      const na = (p: Punkt, v: number): V3 => punkt(uKola + p[0], v, PROMIEN_KOLA + p[1]);
      przekroj.forEach((p, i) => {
        const q = przekroj[(i + 1) % BOKI_KOLA] as Punkt;
        const sr: Punkt = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        bld.czworokat(
          'samochod',
          na(p, vOd),
          na(q, vOd),
          na(q, vDo),
          na(p, vDo),
          opona,
          kierunek(sr[0], 0, sr[1]),
        );
        // Denka wachlarzem od pierwszego wierzchołka (wielokąt wypukły).
        if (i > 0 && i < BOKI_KOLA - 1) {
          bld.trojkat(
            'samochod',
            na(przekroj[0] as Punkt, vOd),
            na(p, vOd),
            na(q, vOd),
            opona,
            kierunek(0, -1, 0),
          );
          bld.trojkat(
            'samochod',
            na(przekroj[0] as Punkt, vDo),
            na(p, vDo),
            na(q, vDo),
            opona,
            kierunek(0, 1, 0),
          );
        }
      });
    }
  }
}
