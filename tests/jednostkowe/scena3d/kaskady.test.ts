import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  czyKaskadaAktywna,
  czyPrzesunacOkno,
  MAKS_UDZIAL_PROMIENIA,
  osieOkna,
  polowyKaskad,
  PRZESUNIECIE_KASKADY,
  srodekKaskady,
  tekselKaskady,
  ZASIEG_WLACZENIA,
  ZASIEG_WYLACZENIA,
  type Wektor3,
} from '@/scena3d/kaskady';

const iloczyn = (a: Wektor3, b: Wektor3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const SLONCE: Wektor3 = [-0.6, -0.5, 0.4];

describe('polowyKaskad (kaskady bliskie wokół kamery, E9-03c)', () => {
  it('jedna kaskada (albo brak cieni) nie ma okien bliskich', () => {
    expect(polowyKaskad(37, 1)).toEqual([null, null]);
    expect(polowyKaskad(37, 0)).toEqual([null, null]);
  });
  it('trzy kaskady: okno pośrednie i bliskie, stopniowane mniej więcej ×2,5', () => {
    const [srednie, bliskie] = polowyKaskad(37, 3);
    expect(srednie).toBeCloseTo(14.8, 5);
    expect(bliskie).toBeCloseTo(5.55, 5);
    expect((srednie as number) / (bliskie as number)).toBeGreaterThan(2);
    expect((srednie as number) / (bliskie as number)).toBeLessThan(3.5);
  });
  it('dwie kaskady: tylko okno bliskie, szersze niż przy trzech', () => {
    const [srednie, bliskie] = polowyKaskad(37, 2);
    expect(srednie).toBeNull();
    expect(bliskie).toBeCloseTo(11.1, 5);
    expect(bliskie as number).toBeGreaterThan(polowyKaskad(37, 3)[1] as number);
  });
  it('okno nie jest szersze niż 0,8 promienia mapy dalekiej — inaczej jest wyłączone', () => {
    // Mała działka: okno pośrednie (min. 10 m) przekraczałoby 0,8·R.
    expect(polowyKaskad(11, 3)).toEqual([null, 4]);
    expect(polowyKaskad(11, 2)).toEqual([null, 6]);
    // Skrajnie mała mapa: nawet okno bliskie byłoby prawie tak szerokie jak mapa.
    expect(polowyKaskad(6, 2)).toEqual([null, null]);
    for (const r of [5, 11, 21, 37, 60, 100, 400]) {
      for (const n of [2, 3]) {
        for (const h of polowyKaskad(r, n)) {
          if (h !== null) expect(h).toBeLessThanOrEqual(r * MAKS_UDZIAL_PROMIENIA + 1e-9);
        }
      }
    }
  });
  it('duża działka: okna ograniczone od góry (ostre w pobliżu pieszego)', () => {
    expect(polowyKaskad(200, 3)).toEqual([30, 9]);
    expect(polowyKaskad(200, 2)).toEqual([null, 14]);
  });
  it('nieprawidłowy promień: bez okien', () => {
    expect(polowyKaskad(0, 3)).toEqual([null, null]);
    expect(polowyKaskad(Number.NaN, 3)).toEqual([null, null]);
  });
  it('okno pośrednie obejmuje bliskie także po przesunięciu środków (histereza ¼)', () => {
    for (const r of [21, 37, 60, 100, 250]) {
      const [s, b] = polowyKaskad(r, 3);
      if (s === null || b === null) continue;
      expect(b * (1 + PRZESUNIECIE_KASKADY) + s * PRZESUNIECIE_KASKADY).toBeLessThanOrEqual(s);
    }
  });
});

describe('czyKaskadaAktywna (histereza włączania)', () => {
  it('okno null nigdy nie działa', () => {
    expect(czyKaskadaAktywna(null, 0, true)).toBe(false);
  });
  it('spacer (odległość 0): zawsze', () => {
    expect(czyKaskadaAktywna(5, 0, false)).toBe(true);
  });
  it('włącza się do 2,5 połowy boku, wyłącza dopiero powyżej 3', () => {
    expect(czyKaskadaAktywna(10, 10 * ZASIEG_WLACZENIA, false)).toBe(true);
    expect(czyKaskadaAktywna(10, 10 * ZASIEG_WLACZENIA + 0.01, false)).toBe(false);
    expect(czyKaskadaAktywna(10, 10 * ZASIEG_WYLACZENIA, true)).toBe(true);
    expect(czyKaskadaAktywna(10, 10 * ZASIEG_WYLACZENIA + 0.01, true)).toBe(false);
    // Między progami wynik zależy od poprzedniego stanu (bez migotania).
    expect(czyKaskadaAktywna(10, 27, false)).toBe(false);
    expect(czyKaskadaAktywna(10, 27, true)).toBe(true);
  });
});

describe('osieOkna i srodekKaskady (siatka tekseli)', () => {
  it('osie są ortonormalne i prostopadłe do światła', () => {
    const { prawo, gora } = osieOkna(SLONCE);
    expect(Math.hypot(...prawo)).toBeCloseTo(1, 9);
    expect(Math.hypot(...gora)).toBeCloseTo(1, 9);
    expect(iloczyn(prawo, gora)).toBeCloseTo(0, 9);
    expect(iloczyn(prawo, SLONCE)).toBeCloseTo(0, 9);
    expect(iloczyn(gora, SLONCE)).toBeCloseTo(0, 9);
  });
  it('światło pionowo w dół: osie nadal poprawne (bez NaN)', () => {
    const { prawo, gora } = osieOkna([0, -1, 0]);
    for (const v of [...prawo, ...gora]) expect(Number.isFinite(v)).toBe(true);
    expect(iloczyn(prawo, gora)).toBeCloseTo(0, 9);
  });
  it('środek leży na siatce tekseli i jest bliżej ogniska niż teksel', () => {
    fc.assert(
      fc.property(
        fc.tuple(
          fc.double({ min: -80, max: 80, noNaN: true }),
          fc.double({ min: -80, max: 80, noNaN: true }),
        ),
        fc.double({ min: 3, max: 30, noNaN: true }),
        ([x, z], polowa) => {
          const ognisko: Wektor3 = [x, 0, z];
          const srodek = srodekKaskady(ognisko, SLONCE, polowa, 2048);
          const teksel = tekselKaskady(polowa, 2048);
          const { prawo, gora } = osieOkna(SLONCE);
          for (const os of [prawo, gora]) {
            const wspolrzedna = iloczyn(srodek, os) / teksel;
            expect(Math.abs(wspolrzedna - Math.round(wspolrzedna))).toBeLessThan(1e-6);
          }
          const odleglosc = Math.hypot(srodek[0] - x, srodek[1], srodek[2] - z);
          expect(odleglosc).toBeLessThanOrEqual(teksel * Math.SQRT1_2 + 1e-9);
        },
      ),
    );
  });
  it('ognisko przesunięte o całkowitą liczbę tekseli daje środek przesunięty o tyle samo (bez pływania)', () => {
    const polowa = 6;
    const teksel = tekselKaskady(polowa, 1024);
    const { prawo } = osieOkna(SLONCE);
    const a = srodekKaskady([3.3, 0, -2.1], SLONCE, polowa, 1024);
    const przesuniecie = 40 * teksel;
    const ognisko: Wektor3 = [
      3.3 + prawo[0] * przesuniecie,
      prawo[1] * przesuniecie,
      -2.1 + prawo[2] * przesuniecie,
    ];
    const b = srodekKaskady(ognisko, SLONCE, polowa, 1024);
    for (let i = 0; i < 3; i++) {
      expect((b[i] as number) - (a[i] as number)).toBeCloseTo(
        (prawo[i] as number) * przesuniecie,
        6,
      );
    }
  });
});

describe('czyPrzesunacOkno (histereza ćwierci połowy boku)', () => {
  it('tuż przy środku okno stoi, dalej niż ¼ połowy boku — przeliczenie', () => {
    const srodek: Wektor3 = [10, 0, 5];
    expect(czyPrzesunacOkno([10, 0, 5], srodek, 8)).toBe(false);
    expect(czyPrzesunacOkno([11.9, 0, 5], srodek, 8)).toBe(false);
    expect(czyPrzesunacOkno([12.1, 0, 5], srodek, 8)).toBe(true);
    expect(czyPrzesunacOkno([10, 0, 7.1], srodek, 8)).toBe(true);
  });
  it('po przeliczeniu ognisko jest w środku okna, więc kolejny ruch o < ¼ nic nie zmienia', () => {
    const polowa = 9;
    let srodek = srodekKaskady([0, 0, 0], SLONCE, polowa, 2048);
    let przeliczen = 0;
    // Marsz 60 m prostą: przeliczenie co ok. ¼ połowy boku (2,25 m) — nie co klatkę.
    for (let x = 0; x <= 60; x += 0.05) {
      const ognisko: Wektor3 = [x, 0, 0];
      if (czyPrzesunacOkno(ognisko, srodek, polowa)) {
        srodek = srodekKaskady(ognisko, SLONCE, polowa, 2048);
        przeliczen++;
      }
    }
    expect(przeliczen).toBeGreaterThan(20);
    expect(przeliczen).toBeLessThan(40);
  });
});
