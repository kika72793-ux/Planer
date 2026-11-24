import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import { poleObszaru } from '@/geometria/strefy';
import { pole } from '@/geometria/wielokat';
import type { Dom, Projekt, Schody } from '@/projekt/schemat';
import {
  ERGONOMIA_SCHODOW,
  ErgonomiaSchodowSchemat,
  ocenaErgonomii,
} from '@/wnetrza/ergonomiaSchodow';
import { geometriaSchodow, ostrzezeniaSchodow, podzielWysokosc } from '@/wnetrza/schody';
import { roznicaWielokatow } from '@/geometria/obszary';
import { wczytajTekst } from '@/zapis/plik';

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));

interface Oczekiwane {
  schody: {
    domId: string;
    floorId: string;
    schodyId: string;
    stopnie: { nr: number; rodzaj: string; wierzcholki: Punkt[] }[];
    poleOtworuMm2: number;
    tolerancjaMm: number;
    linia: Punkt[];
    hMm: number;
    sMm: number;
    ostrzezenia: string[];
  };
}

function wzorzec(nazwa: string) {
  const w = wczytajTekst(readFileSync(`${KATALOG}schody-${nazwa}.planer.json`, 'utf8'));
  if (!w.ok) throw new Error('wzorzec się nie wczytał');
  const o = JSON.parse(
    readFileSync(`${KATALOG}schody-${nazwa}.oczekiwane.json`, 'utf8'),
  ) as Oczekiwane;
  const dom = w.wartosc.projekt.objects[0] as Dom;
  const f = dom.floors[0];
  return { projekt: w.wartosc.projekt, oczekiwane: o.schody, f, schody: f?.stairs[0] as Schody };
}

/** Czy zbiory wierzchołków są równe z dokładnością `tol` mm (bez względu na kolejność). */
function zgodne(a: readonly Punkt[], b: readonly Punkt[], tol: number): boolean {
  return (
    a.length === b.length &&
    b.every((q) => a.some((p) => Math.abs(p[0] - q[0]) <= tol && Math.abs(p[1] - q[1]) <= tol))
  );
}

describe.each(['proste-16', 'l-8-plus-8', 'zabiegowe'])('wzorzec schodów %s', (nazwa) => {
  const { projekt, oczekiwane, f, schody } = wzorzec(nazwa);
  const H = (f?.height ?? 0) + (f?.slab ?? 0);
  const g = geometriaSchodow(schody, H);

  it('liczba i wymiary stopni zgodne z ręcznym rysunkiem ±1 mm', () => {
    expect(g.stopnie.map((s) => [s.nr, s.rodzaj])).toEqual(
      oczekiwane.stopnie.map((s) => [s.nr, s.rodzaj]),
    );
    expect(g.stopnie).toHaveLength(schody.risers - 1);
    for (const [i, s] of g.stopnie.entries()) {
      const o = oczekiwane.stopnie[i];
      expect(
        zgodne(s.wielokat, o?.wierzcholki ?? [], oczekiwane.tolerancjaMm),
        `stopień ${s.nr}`,
      ).toBe(true);
    }
  });

  it('otwór, linia ruchu, h i s zgodne z wzorcem', () => {
    expect(Math.abs(pole(g.otwor) - oczekiwane.poleOtworuMm2)).toBeLessThanOrEqual(2000);
    expect(g.linia).toEqual(oczekiwane.linia);
    expect([g.hMm, g.sMm]).toEqual([oczekiwane.hMm, oczekiwane.sMm]);
    expect(g.podniesieniaMm.reduce((a, b) => a + b, 0)).toBe(H);
  });

  it('wzorzec nie ma ostrzeżeń', () => {
    expect(
      ostrzezeniaSchodow(projekt, oczekiwane.domId, oczekiwane.floorId, oczekiwane.schodyId),
    ).toEqual([]);
  });
});

describe('ergonomia 2h + s', () => {
  // n = 10, H = 1750 (h = 175): 2H + 10·s vs 600·10 … 650·10.
  it.each([
    [249, false, 'ponizej'],
    [250, true, null],
    [300, true, null],
    [301, false, 'powyzej'],
  ] as const)('s = %i → zgodna: %s, kierunek: %s', (s, zgodna, kierunek) => {
    const o = ocenaErgonomii(1750, 10, s);
    expect(o.zgodna).toBe(zgodna);
    expect(o.kierunek).toBe(kierunek);
  });

  it('wartości graniczne 599/600/650/651 mm po przeliczeniu całkowitym', () => {
    // n = 10, s = 250: 2h + s = (2H + 2500) / 10.
    const wyniki = [1745, 1750, 2000, 2005].map((H) => ocenaErgonomii(H, 10, 250));
    expect(wyniki.map((w) => w.dwaHPlusSMm)).toEqual([599, 600, 650, 651]);
    expect(wyniki.map((w) => w.zgodna)).toEqual([false, true, true, false]);
  });

  it('dane są poprawne, a schemat odrzuca opis bez „nie przepis”', () => {
    expect(ERGONOMIA_SCHODOW).toMatchObject({ min: 600, max: 650, rodzaj: 'ergonomia' });
    expect(
      ErgonomiaSchodowSchemat.safeParse({ ...ERGONOMIA_SCHODOW, opis: 'Przepis' }).success,
    ).toBe(false);
    expect(ErgonomiaSchodowSchemat.safeParse({ ...ERGONOMIA_SCHODOW, min: 700 }).success).toBe(
      false,
    );
  });
});

const schodyDomu = (d: Dom): Schody => d.floors[0]?.stairs[0] as Schody;

describe('ostrzeżenia', () => {
  const bazowy = () => wzorzec('proste-16');
  const zmien = (f: (d: Dom) => void): Projekt => {
    const p = structuredClone(bazowy().projekt);
    f(p.objects[0] as Dom);
    return p;
  };
  const ost = (p: Projekt) => ostrzezeniaSchodow(p, 'dom-1', 'dom-1-parter', 'schody-1');

  it('2h + s poza zakresem — komunikat z „nie przepis”', () => {
    const p = zmien((d) => {
      schodyDomu(d).going = 400;
    });
    const w = ost(p);
    expect(w.map((x) => x.rodzaj)).toEqual(['ergonomia']);
    expect(w[0]?.komunikat).toMatch(/powyżej/);
  });

  it('poniżej zakresu', () => {
    const p = zmien((d) => {
      schodyDomu(d).going = 200;
    });
    expect(ost(p)[0]?.komunikat).toMatch(/poniżej/);
  });

  it('żaden komunikat nie zawiera „przepis” bez „nie”', () => {
    const p = zmien((d) => {
      const s = schodyDomu(d);
      s.going = 400;
      s.pos = [-500, 1000];
    });
    const w = ost(p);
    expect(w.length).toBeGreaterThan(0);
    for (const x of w) {
      if (/przepis/i.test(x.komunikat)) expect(x.komunikat).toMatch(/\bnie\b/);
    }
  });

  it('schody poza wnętrzem domu', () => {
    const p = zmien((d) => {
      schodyDomu(d).pos = [-500, 1000];
    });
    expect(ost(p).map((x) => x.rodzaj)).toEqual(['poza-wnetrzem']);
  });

  it('obrys za wąski na ściany: poza wnętrzem', () => {
    const p = zmien((d) => {
      d.wallThickness = 5000;
    });
    expect(ost(p).map((x) => x.rodzaj)).toContain('poza-wnetrzem');
  });

  it('otwór koliduje ze ścianą działową kondygnacji wyżej (ale nie z parteru)', () => {
    const p = zmien(() => undefined);
    const sciana = (floor: string) => ({
      id: 'sciana-1',
      type: 'partition' as const,
      // dom (5000, 10000): ściana pionowa w lokalnym x = 2000, przez otwór (1000…5200 × 1000…1900).
      points: [
        [7000, 10500],
        [7000, 12500],
      ] as [number, number][],
      thickness: 100,
      height: 2600,
      doors: [],
      floor,
    });
    expect(
      ost({ ...p, objects: [...p.objects, sciana('dom-1-pietro')] }).map((x) => x.rodzaj),
    ).toEqual(['kolizja-sciany']);
    expect(ost({ ...p, objects: [...p.objects, sciana('dom-1-parter')] })).toEqual([]);
  });

  it('brak domu, kondygnacji albo schodów — pusta lista', () => {
    const { projekt } = bazowy();
    expect(ostrzezeniaSchodow(projekt, 'nie-ma', 'dom-1-parter', 'schody-1')).toEqual([]);
    expect(ostrzezeniaSchodow(projekt, 'dom-1', 'nie-ma', 'schody-1')).toEqual([]);
    expect(ostrzezeniaSchodow(projekt, 'dom-1', 'dom-1-parter', 'nie-ma')).toEqual([]);
  });
});

describe('geometria — warianty', () => {
  const baza: Schody = {
    id: 's',
    pos: [0, 0],
    rot: 0,
    kind: 'l',
    width: 900,
    risers: 16,
    going: 280,
    turn: 'right',
    split: 8,
  };

  it('zakręt w prawo to odbicie zakrętu w lewo', () => {
    const lewo = geometriaSchodow({ ...baza, turn: 'left' }, 2800);
    const prawo = geometriaSchodow(baza, 2800);
    expect(pole(prawo.otwor)).toBe(pole(lewo.otwor));
    expect(prawo.linia[2]).toEqual([lewo.linia[2]?.[0], 900 - (lewo.linia[2]?.[1] ?? 0)]);
  });

  it('obrót o 90° obraca rzut wokół pos', () => {
    const p = geometriaSchodow(
      {
        ...baza,
        kind: 'straight',
        turn: undefined,
        split: undefined,
        pos: [1000, 1000],
        rot: 9000,
      },
      2800,
    );
    expect(p.linia).toEqual([
      [550, 1000],
      [550, 5200],
    ]);
  });

  it('zabiegowe z jednym i dwoma klinami oraz split tuż przed końcem', () => {
    for (const split of [15, 14]) {
      const g = geometriaSchodow({ ...baza, kind: 'winder', turn: 'left', split }, 2800);
      expect(g.stopnie).toHaveLength(15);
      expect(g.stopnie.filter((s) => s.rodzaj === 'zabiegowy')).toHaveLength(16 - split);
    }
  });

  it('podział wysokości: suma dokładna, różnice ≤ 1 mm', () => {
    const d = podzielWysokosc(2801, 16);
    expect(d.reduce((a, b) => a + b, 0)).toBe(2801);
    expect(Math.max(...d) - Math.min(...d)).toBe(1);
  });
});

describe('właściwości', () => {
  const schody = fc
    .record({
      kind: fc.constantFrom('straight', 'l', 'winder'),
      width: fc.integer({ min: 600, max: 2000 }),
      risers: fc.integer({ min: 4, max: 30 }),
      going: fc.integer({ min: 150, max: 400 }),
      turn: fc.constantFrom('left', 'right'),
      rot: fc.constantFrom(0, 9000, 18000, 27000),
      H: fc.integer({ min: 2000, max: 7000 }),
      u: fc.double({ min: 0, max: 1, noNaN: true }),
    })
    .map(({ kind, risers, turn, u, H, ...r }) => ({
      H,
      s: {
        id: 's',
        pos: [3000, 3000] as [number, number],
        kind,
        risers,
        turn: kind === 'straight' ? undefined : turn,
        split: kind === 'straight' ? undefined : 1 + Math.floor(u * (risers - 2)),
        ...r,
      } as Schody,
    }));

  it('stopnie nie nachodzą na siebie, ich suma = otwór, suma podniesień = wysokość', () => {
    fc.assert(
      fc.property(schody, ({ s, H }) => {
        const g = geometriaSchodow(s, H);
        expect(g.stopnie).toHaveLength(s.risers - 1);
        expect(g.podniesieniaMm.reduce((a, b) => a + b, 0)).toBe(H);
        // Stopnie rozłączne: nałożenie na pozostałe = 0 (tolerancja zaokrągleń do mm).
        let suma = 0;
        for (const [i, st] of g.stopnie.entries()) {
          suma += pole(st.wielokat);
          const inne = g.stopnie.filter((_, j) => j !== i).map((x) => x.wielokat);
          const zostaje = poleObszaru(roznicaWielokatow(st.wielokat, inne));
          expect(pole(st.wielokat) - zostaje).toBeLessThanOrEqual(0);
        }
        expect(Math.abs(suma - pole(g.otwor))).toBeLessThanOrEqual(1);
      }),
      { numRuns: 150 },
    );
  });
});
