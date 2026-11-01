import { describe, expect, it } from 'vitest';
import {
  macierzObrazu,
  obrazNaSwiat,
  polozenieTablicy,
  scianaDoZdjecia,
  skalaPoKalibracji,
  wysokoscZdjecia,
  type Podklad,
  type ZdjecieDomu,
} from '@/ui/podklad';
import type { Obiekt } from '@/projekt/schemat';

const podklad = (o: Partial<Podklad> = {}): Podklad => ({
  id: 'p1',
  obraz: 'data:image/png;base64,AA==',
  szerokoscPx: 200,
  wysokoscPx: 100,
  pos: [1000, 2000],
  rot: 0,
  skala: 10,
  przezroczystosc: 0.5,
  widoczny: true,
  ...o,
});

describe('skalaPoKalibracji', () => {
  it('skaluje tak, by dwa punkty były oddalone o podaną długość', () => {
    // Punkty 2000 mm od siebie przy skali 10, a naprawdę 5000 mm: skala rośnie 2,5 raza.
    expect(skalaPoKalibracji(10, [0, 0], [2000, 0], 5000)).toBeCloseTo(25);
    expect(skalaPoKalibracji(10, [0, 0], [300, 400], 1000)).toBeCloseTo(20);
  });
  it('odrzuca pokrywające się punkty i niedodatnie wartości', () => {
    expect(skalaPoKalibracji(10, [5, 5], [5, 5], 1000)).toBeNull();
    expect(skalaPoKalibracji(10, [0, 0], [1, 0], 0)).toBeNull();
    expect(skalaPoKalibracji(0, [0, 0], [1, 0], 10)).toBeNull();
  });
});

describe('transformacja obrazu', () => {
  it('środek obrazu wypada w położeniu podkładu, górny róg wyżej (północ)', () => {
    const p = podklad();
    expect(obrazNaSwiat(p, [100, 50])).toEqual([1000, 2000]);
    const [x, y] = obrazNaSwiat(p, [0, 0]);
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(2500);
  });
  it('obrót o 90° przeciwnie do zegara przenosi lewy górny róg na lewo-dół', () => {
    const [x, y] = obrazNaSwiat(podklad({ rot: 9000 }), [0, 0]);
    // Przed obrotem (−1000, +500) względem środka; po obrocie o 90°: (−500, −1000).
    expect(x).toBeCloseTo(500);
    expect(y).toBeCloseTo(1000);
  });
  it('macierz SVG odwzorowuje piksele obrazu na ekran (skala i odbicie osi y)', () => {
    const naEkran = ([x, y]: readonly number[]): [number, number] => [
      (x ?? 0) / 10,
      -(y ?? 0) / 10,
    ];
    const [a, b, c, d, e, f] = macierzObrazu(podklad(), naEkran);
    // 1 px obrazu = 10 mm = 1 px ekranu; oś y obrazu w dół = oś y ekranu w dół.
    expect([a, b, c, d]).toEqual([1, 0, 0, 1].map((v) => v + 0));
    expect(e).toBeCloseTo(0);
    expect(f).toBeCloseTo(-250);
  });
  it('macierz uwzględnia obrót', () => {
    const [a, b, c, d] = macierzObrazu(
      podklad({ rot: 9000 }),
      ([x, y]) => [x, -y] as [number, number],
    );
    expect(a).toBeCloseTo(0);
    expect(b).toBeCloseTo(-10);
    expect(c).toBeCloseTo(10);
    expect(d).toBeCloseTo(0);
  });
});

describe('zdjęcie domu', () => {
  const zdjecie: ZdjecieDomu = {
    id: 'z1',
    obraz: 'data:image/png;base64,AA==',
    szerokoscPx: 400,
    wysokoscPx: 300,
    pos: [0, 0],
    kierunek: 9000,
    szerokosc: 8000,
    widoczny: true,
  };
  it('wysokość z proporcji obrazu', () => expect(wysokoscZdjecia(zdjecie)).toBe(6000));
  it('tablica leży 50 mm przed licem', () => {
    const [x, y] = polozenieTablicy(zdjecie);
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(50);
  });
  it('ściana budynku: środek i kierunek na zewnątrz', () => {
    const dom = {
      id: 'o1',
      type: 'house',
      pos: [0, 0],
      size: [10_000, 6000],
      rot: 0,
    } as unknown as Obiekt;
    // Bok 0 prostokąta od pos wzdłuż osi x: dolna ściana, na zewnątrz — na południe (−90°).
    const s = scianaDoZdjecia(dom, 0);
    expect(s?.pos).toEqual([5000, 0]);
    expect(s?.kierunek).toBe(27_000);
    expect(scianaDoZdjecia(dom, 99)).toBeNull();
  });
});
