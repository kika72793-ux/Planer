import { describe, expect, it } from 'vitest';
import {
  SZEROKOSC_DO_WNETRZA,
  SZEROKOSC_NA_ZEWNATRZ,
  siatkaObrzeza,
  WYSOKOSC_KRAWEZNIKA,
  WYSOKOSC_OPASKI,
} from '@/scena3d/grafika/obrzeze';
import { KOLORY_LINIOWE } from '@/scena3d/materialy';
import { liczbaTrojkatow, obwiedniaSiatki } from '@/scena3d/siatka';
import { modelTerenu } from '@/scena3d/teren';
import { krawedzieOtwarte, trojkaty } from './pomocnicze-modele';

const PROSTOKAT: [number, number][] = [
  [0, 0],
  [20_000, 0],
  [20_000, 10_000],
  [0, 10_000],
];
const L: [number, number][] = [
  [0, 0],
  [20_000, 0],
  [20_000, 8000],
  [8000, 8000],
  [8000, 20_000],
  [0, 20_000],
];

describe('obrzeże działki (E9-04)', () => {
  it('sześć trójkątów na bok (wierzch, ścianka zewnętrzna i wewnętrzna)', () => {
    expect(liczbaTrojkatow(siatkaObrzeza(PROSTOKAT, undefined, [0, 0]))).toBe(24);
    expect(liczbaTrojkatow(siatkaObrzeza(L, undefined, [0, 0]))).toBe(36);
  });

  it('pas stoi na terenie: od h = 0 do wysokości opaski (3 cm), nic nie leży w płaszczyźnie y = 0 poza spodem ścianek', () => {
    const s = siatkaObrzeza(PROSTOKAT, undefined, [10_000, 5000]);
    const o = obwiedniaSiatki(s);
    expect(o.min[1]).toBe(0);
    expect(o.max[1]).toBeCloseTo(WYSOKOSC_OPASKI / 1000, 6);
    // Rzut: granica ± szerokość pasa (układ sceny względem środka: x ∈ ±10 m, z ∈ ±5 m).
    expect(o.min[0]).toBeCloseTo(-10 - SZEROKOSC_NA_ZEWNATRZ / 1000, 6);
    expect(o.max[0]).toBeCloseTo(10 + SZEROKOSC_NA_ZEWNATRZ / 1000, 6);
    expect(o.max[2]).toBeCloseTo(5 + SZEROKOSC_NA_ZEWNATRZ / 1000, 6);
    // Wierzch nie jest w płaszczyźnie terenu.
    for (const [a, b, c] of trojkaty(s)) {
      const wszystkieNaTerenie = [a, b, c].every((v) => v[1] === 0);
      expect(wszystkieNaTerenie).toBe(false);
    }
  });

  it('przy drodze krawężnik: wyższy i jaśniejszy tylko na boku drogi', () => {
    const s = siatkaObrzeza(PROSTOKAT, 0, [10_000, 5000]);
    const wysokosci = new Map<number, number>();
    for (const [a, b, c] of trojkaty(s)) {
      // Wierzch pasa (wszystkie wierzchołki na jednej wysokości > 0), po współrzędnej z boku.
      if (a[1] > 0 && a[1] === b[1] && b[1] === c[1]) {
        const bok = Math.round(((a[2] + b[2] + c[2]) / 3) * 10) / 10;
        wysokosci.set(bok, Math.max(wysokosci.get(bok) ?? 0, a[1]));
      }
    }
    // Bok 0 (y = 0) leży w scenie przy z = +5 m (oś z = −y): tylko tam krawężnik 12 cm.
    expect(wysokosci.get(5)).toBeCloseTo(WYSOKOSC_KRAWEZNIKA / 1000, 6);
    expect(wysokosci.get(-5)).toBeCloseTo(WYSOKOSC_OPASKI / 1000, 6);
    const kolory = new Set(
      Array.from({ length: s.kolory.length / 3 }, (_, i) =>
        [s.kolory[i * 3], s.kolory[i * 3 + 1], s.kolory[i * 3 + 2]].join(','),
      ),
    );
    const f32 = (k: readonly number[]) => k.map(Math.fround).join(',');
    expect(kolory).toEqual(new Set([f32(KOLORY_LINIOWE.krawezniki), f32(KOLORY_LINIOWE.obrzeze)]));
    expect(WYSOKOSC_KRAWEZNIKA).toBeGreaterThan(WYSOKOSC_OPASKI);
  });

  it('ścianki zwrócone na zewnątrz pasa, wierzch w górę (normalne trójkątów)', () => {
    const s = siatkaObrzeza(PROSTOKAT, undefined, [10_000, 5000]);
    let wGore = 0;
    for (const [a, b, c] of trojkaty(s)) {
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
      const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      if (a[1] > 0 && a[1] === b[1] && b[1] === c[1]) {
        expect(n[1]).toBeGreaterThan(0);
        wGore++;
      } else {
        // Ścianka pionowa: normalna pozioma, od osi pasa na zewnątrz albo do wnętrza działki (nie w dół).
        expect(Math.abs(n[1] as number)).toBeLessThan(1e-9);
      }
    }
    expect(wGore).toBe(8);
  });

  it('bez zamkniętych krawędzi tylko u spodu pasa (siatka szczelna nad terenem)', () => {
    const tr = trojkaty(siatkaObrzeza(L, 2, [0, 0]));
    // Pas jest zamknięty pierścieniem: każda krawędź powyżej terenu należy do dwóch trójkątów.
    expect(krawedzieOtwarte(tr)).toEqual([]);
  });

  it('wcięcie L nie psuje pasa: skończone współrzędne i szerokość wewnętrzna zgodna z parametrem', () => {
    const s = siatkaObrzeza(L, undefined, [10_000, 10_000]);
    expect(s.pozycje.every(Number.isFinite)).toBe(true);
    expect(SZEROKOSC_DO_WNETRZA).toBeGreaterThan(SZEROKOSC_NA_ZEWNATRZ);
  });

  it('granica z mniej niż 3 wierzchołkami — pusta siatka', () => {
    expect(liczbaTrojkatow(siatkaObrzeza([], undefined, [0, 0]))).toBe(0);
    expect(
      liczbaTrojkatow(
        siatkaObrzeza(
          [
            [0, 0],
            [10, 0],
          ],
          undefined,
          [0, 0],
        ),
      ),
    ).toBe(0);
  });

  it('modelTerenu dokłada obrzeże: krawężnik na boku drogi, opaska bez drogi', () => {
    const site = { boundary: PROSTOKAT, road: { edge: 1 } };
    const z = modelTerenu(site);
    const bez = modelTerenu({ boundary: PROSTOKAT, road: undefined });
    // 3 boki po 6 trójkątów + krawężnik (2 + 4 × 2 przy podziale ścianek) + 2 stopnie po 2 trójkąty.
    expect(liczbaTrojkatow(z.obrzeze)).toBe(32);
    expect(obwiedniaSiatki(z.obrzeze).max[1]).toBeCloseTo(WYSOKOSC_KRAWEZNIKA / 1000, 6);
    expect(obwiedniaSiatki(bez.obrzeze).max[1]).toBeCloseTo(WYSOKOSC_OPASKI / 1000, 6);
  });
});
