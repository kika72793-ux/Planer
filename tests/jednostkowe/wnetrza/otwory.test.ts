import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as OtworyProjektu from '@/projekt/otwory';
import type { Dom, Obiekt, Projekt } from '@/projekt/schemat';
import { drzwiDzialowe, otworyZewnetrzne } from '@/wnetrza/otwory';
import { wczytajTekst } from '@/zapis/plik';

/*
 * Otwory w ścianach kondygnacji jako odcinki w rzucie (wspólne dla przedmiaru i wykończeń 3D).
 * Wzorzec `dom-pietrowy-pokoje-schody`: dom w (5000, 10000), ściany 400 mm; wartości liczone ręcznie.
 */

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const wczytane = wczytajTekst(
  readFileSync(`${KATALOG}dom-pietrowy-pokoje-schody.planer.json`, 'utf8'),
);
if (!wczytane.ok) throw new Error(wczytane.blad.komunikat);
const projekt: Projekt = wczytane.wartosc.projekt;
const dom = projekt.objects.find((o): o is Dom => o.type === 'house') as Dom;
const PARTER = 'dom-1-parter';
const PIETRO = 'dom-1-pietro';

const kopia = <T>(x: T): T => structuredClone(x);

describe('otworyZewnetrzne', () => {
  it('okna i drzwi parteru na licu wewnętrznym (bok 0: y = 400), wymiary z projektu', () => {
    const w = otworyZewnetrzne(dom, PARTER);
    expect(w).toHaveLength(5);
    // Drzwi wejściowe: at 1000, szerokość 1000, wysokość 2100, parapet 0.
    expect(w[0]).toEqual({ od: [1000, 400], do: [2000, 400], z0: 0, z1: 2100 });
    // Okno parteru na boku 0: at 6500, 1200 x 1500, parapet 900.
    expect(w[1]).toEqual({ od: [6500, 400], do: [7700, 400], z0: 900, z1: 2400 });
    // Bok 1 (x = 9600, do wnętrza = −x), okno prawego dolnego pokoju: at 5000, szer. 1200.
    expect(w[2]).toEqual({ od: [9600, 5000], do: [9600, 6200], z0: 900, z1: 2400 });
  });

  it('piętro: inne otwory niż parter (wg `floor`), okno 1800 × 1400 na parapecie 1000', () => {
    const w = otworyZewnetrzne(dom, PIETRO);
    expect(w).toHaveLength(5);
    expect(w[0]).toEqual({ od: [1500, 400], do: [3300, 400], z0: 1000, z1: 2400 });
  });

  it('kondygnacja bez otworów albo nieznana — pusta lista', () => {
    expect(otworyZewnetrzne(dom, 'nie-ma-takiej')).toEqual([]);
  });

  it('otwór bez parapetu i wysokości dostaje wymiary domyślne (drzwi 0/2100, okno 900/1500)', () => {
    const d = kopia(dom);
    for (const s of d.walls) {
      for (const o of s.openings) {
        if (o.id === 'drzwi-wejsciowe' || o.id === 'okno-p-rt') {
          delete o.sill;
          delete o.height;
        }
      }
    }
    const w = otworyZewnetrzne(d, PARTER);
    expect(w[0]).toMatchObject({ z0: 0, z1: 2100 });
    expect(w[1]).toMatchObject({ z0: 900, z1: 2400 });
  });

  it('bok zerowej długości jest pomijany, pozostałe liczone od właściwych wierzchołków', () => {
    const d = kopia(dom);
    d.outline = [
      [0, 0],
      [0, 0],
      [10000, 0],
      [10000, 8000],
      [0, 8000],
    ];
    d.walls = [
      { side: 0, openings: [{ id: 'a', kind: 'door', at: 0, width: 900, floor: PARTER }] },
      {
        side: 1,
        openings: [
          {
            id: 'b',
            kind: 'window',
            at: 1000,
            width: 1000,
            height: 1000,
            sill: 1000,
            floor: PARTER,
          },
        ],
      },
    ];
    expect(otworyZewnetrzne(d, PARTER)).toEqual([
      { od: [1000, 400], do: [2000, 400], z0: 1000, z1: 2000 },
    ]);
  });
});

describe('drzwiDzialowe', () => {
  it('parter: 4 ściany z 4 drzwiami; odcinek na osi ściany, wysokość 2100, pol = grubość / 2', () => {
    const w = drzwiDzialowe(projekt.objects, dom, PARTER);
    expect(w).toHaveLength(4);
    // sciana-p-1: x lokalnie 5000, drzwi at 1500 szer. 900 → y 1500…2400, grubość 100.
    expect(w[0]).toEqual({ od: [5000, 1500], do: [5000, 2400], z0: 0, z1: 2100, pol: 50 });
    // sciana-p-3: y = 4400 gr. 150, start x = 5000, drzwi at 2000 szer. 800 → x 7000…7800.
    expect(w[3]).toEqual({ od: [7000, 4400], do: [7800, 4400], z0: 0, z1: 2100, pol: 75 });
  });

  it('piętro: trzy drzwi w ścianie x = 4000, ściany parteru pominięte', () => {
    const w = drzwiDzialowe(projekt.objects, dom, PIETRO);
    expect(w.map((x) => [x.od, x.do])).toEqual([
      [
        [4000, 1000],
        [4000, 1800],
      ],
      [
        [4000, 3500],
        [4000, 4300],
      ],
      [
        [4000, 5500],
        [4000, 6300],
      ],
    ]);
  });

  it('łamana: drzwi trafiają na odcinek ze swoim środkiem, ostatni odcinek przyjmuje resztę, zerowy odcinek pomijany', () => {
    const lamana: Obiekt = {
      id: 'lamana',
      type: 'partition',
      // lokalnie: (5000,0) → (5000,4000) → (5000,4000) [zerowy] → (9000,4000)
      points: [
        [10000, 10000],
        [10000, 14000],
        [10000, 14000],
        [14000, 14000],
      ],
      thickness: 100,
      height: 2600,
      doors: [
        { id: 'd1', at: 1000, width: 800 },
        { id: 'd2', at: 4600, width: 800 },
        { id: 'd3', at: 9000, width: 800 },
      ],
      floor: PARTER,
    };
    const w = drzwiDzialowe([dom, lamana], dom, PARTER);
    expect(w.map((x) => [x.od, x.do])).toEqual([
      [
        [5000, 1000],
        [5000, 1800],
      ],
      [
        [5600, 4000],
        [6400, 4000],
      ],
      [
        [10000, 4000],
        [10800, 4000],
      ],
    ]);
  });
});

describe('wartości domyślne bez wymiarów w katalogu', () => {
  afterEach(() => {
    vi.doUnmock('@/projekt/otwory');
    vi.resetModules();
  });

  it('brak parapetu i wysokości także w domyślnych → 0 i 0 (obronnie)', async () => {
    vi.resetModules();
    vi.doMock('@/projekt/otwory', async (oryginal) => ({
      ...(await oryginal<typeof OtworyProjektu>()),
      DOMYSLNY_OTWOR: { window: {}, door: {} },
    }));
    const { otworyZewnetrzne: bezDomyslnych } = await import('@/wnetrza/otwory');
    const d = kopia(dom);
    d.walls = [
      { side: 0, openings: [{ id: 'a', kind: 'door', at: 0, width: 900, floor: PARTER }] },
    ];
    expect(bezDomyslnych(d, PARTER)).toEqual([{ od: [0, 400], do: [900, 400], z0: 0, z1: 0 }]);
  });
});
