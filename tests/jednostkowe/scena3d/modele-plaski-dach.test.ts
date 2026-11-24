import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { bledyDachu } from '@/projekt/dach';
import type { Budynek } from '@/projekt/obiekty';
import { ObiektSchemat } from '@/projekt/schemat';
import { PRZYCIAGANIE_WYSOKOSCI_SCIAN } from '@/scena3d/budynki';
import { ARCHITEKTURA_PELNA } from '@/scena3d/jakosc';
import { siatkaObiektu } from '@/scena3d/modele';
import { dom13, krawedzieOtwarte, obiekt, trojkaty } from './pomocnicze-modele';

/*
 * Regresja (E9-10, kontrprzykład z testu właściwości „bryła ścian jest zamknięta”, ziarno -2127945151):
 * dach o nachyleniu 0,01° i okno przy narożniku — otwór sięga stropu (`height`), a spód dachu nad ścianą jest
 * wyższy o ułamki mm, więc powstawał pas cieńszy niż 0,01 mm (trójkąty zdegenerowane po zaokrągleniu
 * wierzchołków do 0,01 mm, „krawędź zerowej długości”). Spód dachu bliższy `height` niż
 * `PRZYCIAGANIE_WYSOKOSCI_SCIAN` jest przyjmowany za `height`. Błąd nie wynikał ze szczegółów architektury
 * (test wołał `siatkaObiektu` bez nich) — te sprawdzamy tu osobno.
 */

const SRODEK: [number, number] = [20000, 25000];

/** Kontrprzykład z `modele-wzorcowe.test.ts` dosłownie. */
const KONTRPRZYKLAD = {
  id: 'dom-1',
  pos: [0, 0],
  rot: 0,
  size: [4000, 4000],
  type: 'house',
  height: 2000,
  roof: { type: 'gable', ridge: 'x', pitch: 1, overhang: 0, windows: [] },
  walls: [
    {
      side: 3,
      openings: [{ id: 'o0', kind: 'window', at: 1, width: 600, height: 1200, sill: 800 }],
    },
  ],
};

/** Drugi kontrprzykład (dach jednospadowy, wysokość 2400, okno 10 mm od narożnika) znaleziony przy sprawdzaniu poprawki. */
const KONTRPRZYKLAD_JEDNOSPADOWY = {
  id: 'dom-1',
  pos: [0, 0],
  rot: 0,
  size: [4000, 4000],
  type: 'house',
  height: 2400,
  roof: { type: 'shed', fall: 0, pitch: 1, overhang: 0, windows: [] },
  walls: [
    {
      side: 1,
      openings: [{ id: 'o0', kind: 'window', at: 10, width: 600, height: 1500, sill: 900 }],
    },
  ],
};

/** Pole (m²) zdegenerowanych trójkątów części: nie ma trójkątów o zerowym polu ani z NaN. */
function brakZdegenerowanych(
  s: ReturnType<typeof siatkaObiektu>,
  czesc: Parameters<typeof trojkaty>[1],
) {
  return trojkaty(s, czesc).every(([a, b, c]) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const pole = Math.hypot(
      (u[1] as number) * (w[2] as number) - (u[2] as number) * (w[1] as number),
      (u[2] as number) * (w[0] as number) - (u[0] as number) * (w[2] as number),
      (u[0] as number) * (w[1] as number) - (u[1] as number) * (w[0] as number),
    );
    return Number.isFinite(pole) && pole > 0;
  });
}

describe('regresja: bardzo płaski dach i otwór sięgający stropu przy narożniku', () => {
  it('kontrprzykład z testu właściwości: ściany zamknięte, bez NaN, bez szczegółów i ze szczegółami', () => {
    for (const dane of [KONTRPRZYKLAD, KONTRPRZYKLAD_JEDNOSPADOWY]) {
      const dom = obiekt(dane);
      for (const architektura of [undefined, ARCHITEKTURA_PELNA]) {
        const s = siatkaObiektu(dom, SRODEK, architektura);
        expect(s.pozycje.every(Number.isFinite)).toBe(true);
        expect(krawedzieOtwarte(trojkaty(s, 'sciany'))).toEqual([]);
        for (const c of s.czesci) expect(brakZdegenerowanych(s, c.nazwa), c.nazwa).toBe(true);
      }
    }
  });

  it('przyciąganie jest drobne (0,05 mm) i nie rusza spodu dachu różniącego się od wysokości ścian bardziej', () => {
    expect(PRZYCIAGANIE_WYSOKOSCI_SCIAN).toBe(0.05);
    // Nachylenie 0,5° nad ścianą szczytową: spód dachu odchodzi od `height` o tan(0,5°) · d — pełne wartości.
    const dom = obiekt({
      ...KONTRPRZYKLAD,
      roof: { type: 'gable', ridge: 'x', pitch: 50, overhang: 0, windows: [] },
    });
    const s = siatkaObiektu(dom, SRODEK);
    let najwyzszy = -Infinity;
    for (let i = 1; i < s.pozycje.length; i += 3)
      najwyzszy = Math.max(najwyzszy, s.pozycje[i] as number);
    // Kalenica w połowie głębokości (d = 2000): 2000 + tan(0,5°) · 2000 ≈ 2017,45 mm + 200 mm pokrycia.
    expect(najwyzszy).toBeCloseTo(2.2 + Math.tan((0.5 * Math.PI) / 180) * 2, 3);
  });
});

/** Dom z małym nachyleniem, otworami blisko narożników i oknami sięgającymi stropu. */
const plaskiDom = fc
  .record({
    typ: fc.constantFrom('shed', 'gable', 'hip'),
    kalenica: fc.constantFrom('x', 'y'),
    spadek: fc.integer({ min: 0, max: 3 }),
    nachylenie: fc.integer({ min: 0, max: 6 }),
    szerokosc: fc.integer({ min: 4000, max: 12000 }),
    glebokosc: fc.integer({ min: 4000, max: 12000 }),
    wysokosc: fc.integer({ min: 2000, max: 2400 }),
    okap: fc.constantFrom(0, 500),
    otwory: fc.array(
      fc.record({
        bok: fc.integer({ min: 0, max: 3 }),
        rodzaj: fc.constantFrom('window', 'door'),
        at: fc.constantFrom(0, 1, 2, 3, 10, 50, 300, 900),
        szerokosc: fc.integer({ min: 600, max: 1500 }),
        parapet: fc.constantFrom(800, 900, 1000),
        wysokosc: fc.constantFrom(1200, 1500, 2000, 2100),
      }),
      { maxLength: 3 },
    ),
    // Losowe kondygnacje (E13-01e): okna kolejnych pięter leżą nad sobą, a stropy są osobnymi bryłami.
    pietra: fc.array(
      fc.record({
        wysokosc: fc.integer({ min: 1800, max: 2600 }),
        strop: fc.constantFrom(0, 20, 50, 250),
      }),
      { maxLength: 3 },
    ),
    // Schody i skrzydła drzwi (E13-03d).
    schody: fc.array(
      fc.record({
        kind: fc.constantFrom('straight', 'l', 'winder'),
        width: fc.integer({ min: 600, max: 1200 }),
        risers: fc.integer({ min: 3, max: 16 }),
        going: fc.integer({ min: 200, max: 350 }),
        turn: fc.constantFrom('left', 'right'),
        podzial: fc.integer({ min: 0, max: 100 }),
        pos: fc.tuple(fc.integer({ min: 0, max: 8000 }), fc.integer({ min: 0, max: 8000 })),
        rot: fc.integer({ min: 0, max: 35999 }),
      }),
      { maxLength: 2 },
    ),
    skrzydla: fc.boolean(),
  })
  .map((r) => {
    const walls = new Map<number, unknown[]>();
    r.otwory.forEach((x, i) => {
      const poprzednie = walls.get(x.bok) ?? [];
      walls.set(x.bok, [
        ...poprzednie,
        {
          id: `o${i}`,
          kind: x.rodzaj,
          at: x.at + poprzednie.length * 1600,
          width: x.szerokosc,
          height: x.wysokosc,
          sill: x.rodzaj === 'door' ? 0 : x.parapet,
        },
      ]);
    });
    const roof: Record<string, unknown> = {
      type: r.typ,
      pitch: r.nachylenie,
      overhang: r.okap,
      windows: [],
    };
    if (r.typ === 'shed') roof['fall'] = r.spadek;
    if (r.typ === 'gable') roof['ridge'] = r.kalenica;
    return ObiektSchemat.safeParse(
      dom13({
        id: 'dom-1',
        type: 'house',
        pos: [0, 0],
        rot: 0,
        size: [r.szerokosc, r.glebokosc],
        height: r.wysokosc,
        roof,
        walls: [...walls].map(([side, openings]) => ({ side, openings })),
        pietra: r.pietra,
        schody: r.schody,
        skrzydla: r.skrzydla,
      }),
    );
  })
  .filter((w) => w.success && bledyDachu(w.data as Budynek).length === 0)
  .map((w) => (w.success ? (w.data as Budynek) : (null as never)));

describe('własność: płaski dach, otwory przy narożnikach', () => {
  it('ściany zamknięte i bez NaN, a szczegóły architektury bez trójkątów zdegenerowanych', () => {
    fc.assert(
      fc.property(plaskiDom, (dom) => {
        const bez = siatkaObiektu(dom, SRODEK);
        expect(bez.pozycje.every(Number.isFinite)).toBe(true);
        expect(krawedzieOtwarte(trojkaty(bez, 'sciany'))).toEqual([]);
        expect(krawedzieOtwarte(trojkaty(bez, 'stropy'))).toEqual([]);
        expect(krawedzieOtwarte(trojkaty(bez, 'schody'))).toEqual([]);
        expect(krawedzieOtwarte(trojkaty(bez, 'skrzydla'))).toEqual([]);
        const z = siatkaObiektu(dom, SRODEK, ARCHITEKTURA_PELNA);
        expect(z.pozycje.every(Number.isFinite)).toBe(true);
        expect(krawedzieOtwarte(trojkaty(z, 'sciany'))).toEqual([]);
        expect(brakZdegenerowanych(z, 'szczegoly')).toBe(true);
      }),
      { numRuns: 300 },
    );
  });
});
