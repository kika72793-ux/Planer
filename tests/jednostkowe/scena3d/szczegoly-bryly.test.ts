import { describe, expect, it } from 'vitest';
import { KOLORY_LINIOWE } from '@/scena3d/materialy';
import { BudowniczySiatki, liczbaTrojkatow, type NazwaCzesci, type V3 } from '@/scena3d/siatka';
import {
  dodaj,
  naWysokosc,
  odejmij,
  ODCINKI_LUKU_RYNNY,
  prostopadloscian,
  razy,
  rura,
  rynna,
} from '@/scena3d/szczegolyBryly';
import { krawedzieOtwarte, objetosc, trojkaty } from './pomocnicze-modele';

/** Układ jak w modelach: (x, y, h) → (x, h, −y) (obrót, więc obieg trójkątów zostaje). */
const budowniczy = () => new BudowniczySiatki(([x, y, h]) => [x, h, -y]);
const KOLOR = KOLORY_LINIOWE.rama;
const CZESC: NazwaCzesci = 'szczegoly';

describe('wektory pomocnicze', () => {
  it('dodaj, odejmij, razy, naWysokosc', () => {
    expect(dodaj([1, 2, 3], [4, 5, 6])).toEqual([5, 7, 9]);
    expect(odejmij([4, 5, 6], [1, 2, 3])).toEqual([3, 3, 3]);
    expect(razy([1, 2, 3], 2)).toEqual([2, 4, 6]);
    expect(naWysokosc([7, 8], 9)).toEqual([7, 8, 9]);
  });
});

describe('prostopadloscian', () => {
  it('pełny: 12 trójkątów, zamknięty, objętość = iloczyn krawędzi, ścianki na zewnątrz', () => {
    const b = budowniczy();
    // Ukośny: krawędzie obrócone o 30° w rzucie, wysokość 2 (objętość 4 · 2 · 3 = 24 w mm³, tu metry).
    const c = Math.cos(Math.PI / 6);
    const s = Math.sin(Math.PI / 6);
    prostopadloscian(b, KOLOR, [1, 1, 1], [4 * c, 4 * s, 0], [-2 * s, 2 * c, 0], [0, 0, 3]);
    const tr = trojkaty(b.zbuduj(), CZESC);
    expect(tr).toHaveLength(12);
    expect(krawedzieOtwarte(tr)).toEqual([]);
    expect(objetosc(tr)).toBeGreaterThan(0);
    expect(objetosc(tr)).toBeCloseTo(24, 4);
  });

  it('`pomin` pomija wskazane ścianki, `rodzaj` nadpisuje rodzaj powierzchni', () => {
    const b = budowniczy();
    prostopadloscian(b, KOLOR, [0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], {
      pomin: [0, 1, 4],
      rodzaj: 5,
    });
    const s = b.zbuduj();
    expect(liczbaTrojkatow(s)).toBe(6);
    expect(new Set(s.powierzchnie)).toEqual(new Set([5]));
    expect(s.czesci.map((c) => c.nazwa)).toEqual([CZESC]);
  });
});

describe('rura', () => {
  const pion = (boki: number, denka = {}) => {
    const b = budowniczy();
    rura(b, KOLOR, [0, 0, 0], [0, 0, 2], 0.5, boki, { denka });
    return b.zbuduj();
  };

  it('boki × 2 trójkąty, z denkami + boki każde', () => {
    expect(liczbaTrojkatow(pion(6))).toBe(12);
    expect(liczbaTrojkatow(pion(6, { a: true }))).toBe(18);
    expect(liczbaTrojkatow(pion(6, { a: true, b: true }))).toBe(24);
  });

  it('rura z obu denkami jest zamknięta, a jej objętość to pole sześciokąta × długość', () => {
    const tr = trojkaty(pion(6, { a: true, b: true }), CZESC);
    expect(krawedzieOtwarte(tr)).toEqual([]);
    // Sześciokąt foremny o promieniu opisanym r: 3√3/2 · r².
    expect(objetosc(tr)).toBeCloseTo(((3 * Math.sqrt(3)) / 2) * 0.25 * 2, 6);
  });

  it('skośna rura (kolanko) ma przekrój prostopadły do osi, a oś pionowa i pozioma też działają', () => {
    for (const koniec of [
      [0, 0, 2],
      [2, 0, 0],
      [1, 1, 1],
      [0, 0, -2],
    ] as V3[]) {
      const b = budowniczy();
      rura(b, KOLOR, [0, 0, 0], koniec, 0.1, 6, { denka: { a: true, b: true } });
      const tr = trojkaty(b.zbuduj(), CZESC);
      expect(krawedzieOtwarte(tr), `oś ${koniec}`).toEqual([]);
      const dl = Math.hypot(...koniec);
      expect(objetosc(tr)).toBeCloseTo(((3 * Math.sqrt(3)) / 2) * 0.01 * dl, 6);
    }
  });

  it('rura o zerowej długości nic nie dodaje', () => {
    const b = budowniczy();
    rura(b, KOLOR, [1, 1, 1], [1, 1, 1], 0.5, 6);
    expect(liczbaTrojkatow(b.zbuduj())).toBe(0);
  });
});

describe('rynna', () => {
  const par = { promien: 0.05, wysuniecie: 0.07, zSrodka: 3 };
  const zbuduj = () => {
    const b = budowniczy();
    rynna(b, KOLOR, [0, 0], [10, 0], [0, -1], par);
    return b.zbuduj();
  };

  it('powierzchnia zewnętrzna i wewnętrzna (po 4 odcinki łuku × 2 trójkąty) oraz dwa denka', () => {
    expect(ODCINKI_LUKU_RYNNY).toBe(4);
    expect(liczbaTrojkatow(zbuduj())).toBe(ODCINKI_LUKU_RYNNY * 4 + 2 * ODCINKI_LUKU_RYNNY);
  });

  it('łuk leży na zewnątrz okapu (normalna zewnętrzna −y), pod linią środka i od ściany odsunięty', () => {
    const s = zbuduj();
    // Układ sceny: z = −y, więc „na zewnątrz” (−y w działce) to dodatnie z sceny.
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < s.pozycje.length; i += 3) {
      minY = Math.min(minY, s.pozycje[i + 1] as number);
      maxY = Math.max(maxY, s.pozycje[i + 1] as number);
      minZ = Math.min(minZ, s.pozycje[i + 2] as number);
      maxZ = Math.max(maxZ, s.pozycje[i + 2] as number);
    }
    expect(maxY).toBeCloseTo(3, 6); // górne krawędzie na wysokości środka łuku
    expect(minY).toBeCloseTo(3 - par.promien, 6); // dno
    expect(minZ).toBeCloseTo(par.wysuniecie - par.promien, 6);
    expect(maxZ).toBeCloseTo(par.wysuniecie + par.promien, 6);
  });

  it('powierzchnia zewnętrzna jest zwrócona od środka łuku, wewnętrzna do środka', () => {
    const tr = trojkaty(zbuduj(), CZESC);
    const srodek: V3 = [5, 3, par.wysuniecie]; // środek łuku (x, y, z sceny)
    let zewnetrzne = 0;
    let wewnetrzne = 0;
    for (const [a, b, c] of tr) {
      const n: V3 = [
        (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
        (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
        (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
      ];
      if (Math.abs(n[0]) > 1e-12 && Math.abs(n[1]) < 1e-12 && Math.abs(n[2]) < 1e-12) continue; // denko
      const sr: V3 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
      const odSrodka: V3 = [0, sr[1] - srodek[1], sr[2] - srodek[2]];
      const iloczyn = n[1] * odSrodka[1] + n[2] * odSrodka[2];
      if (iloczyn > 0) zewnetrzne++;
      else wewnetrzne++;
    }
    expect(zewnetrzne).toBe(ODCINKI_LUKU_RYNNY * 2);
    expect(wewnetrzne).toBe(ODCINKI_LUKU_RYNNY * 2);
  });
});
