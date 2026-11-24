import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { cofnij, nowaHistoria, wykonaj } from '@/projekt/historia';
import {
  DomSchemat,
  MAKS_MEBLI_KONDYGNACJI,
  MebelSchemat,
  ObiektSchemat,
  OperacjaSchemat,
  opiszBledy,
  ProjektSchemat,
  type Dom,
  type Mebel,
  type Projekt,
} from '@/projekt/schemat';

// E15-01a (ADR-040): meble w kondygnacjach domu — schemat 14.

const CZAS = new Date('2026-11-08T12:00:00.000Z');

const bledy = (schemat: { safeParse: (x: unknown) => unknown }, x: unknown): string[] => {
  const w = schemat.safeParse(x) as { success: boolean; error?: Parameters<typeof opiszBledy>[0] };
  return w.success || !w.error ? [] : opiszBledy(w.error);
};

const mebel = (nad: Partial<Mebel> = {}): Mebel => ({
  id: 'mebel-1',
  catalogId: 'szafka-dolna-600',
  pos: [1000, 1000],
  rot: 0,
  size: [600, 560, 850],
  ...nad,
});

/** Dom demo z piętrem (`dom-1-pietro`, schody na parterze, pokoje na obu) i meblami. */
function dom(meble: { parter?: Mebel[]; pietro?: Mebel[] } = {}, nad: Partial<Dom> = {}): Dom {
  const d = structuredClone(projektDemo().objects[0]) as Dom;
  const [parter] = d.floors;
  if (!parter) throw new Error('brak parteru');
  return {
    ...d,
    height: 6000,
    floors: [
      {
        ...parter,
        slab: 300,
        rooms: [{ id: 'pokoj-1', at: [2000, 2000], use: 'living' }],
        stairs: [
          {
            id: 'schody-1',
            pos: [600, 4000],
            rot: 0,
            kind: 'straight',
            width: 900,
            risers: 14,
            going: 250,
          },
        ],
        furniture: meble.parter ?? [],
      },
      {
        id: 'dom-1-pietro',
        name: 'Piętro',
        kind: 'upper',
        height: 2500,
        slab: 200,
        rooms: [{ id: 'pokoj-2', at: [2000, 2000] }],
        stairs: [],
        furniture: meble.pietro ?? [],
      },
    ],
    roof: {
      ...d.roof,
      windows: [{ id: 'okno-dachowe-1', pos: [1000, 1000], size: [780, 980] }],
    } as Dom['roof'],
    ...nad,
  };
}

const projekt = (...objects: Projekt['objects']): Projekt => ({ ...projektDemo(), objects });

describe('MebelSchemat (ADR-040): zakresy w mm całkowitych i setnych stopnia', () => {
  it('poprawny mebel — także z kolorem, odbiciem i poza wnętrzem domu (to tylko ostrzeżenie)', () => {
    expect(bledy(MebelSchemat, mebel())).toEqual([]);
    expect(bledy(MebelSchemat, mebel({ color: '#a0522d', mirror: true }))).toEqual([]);
    expect(bledy(MebelSchemat, mebel({ mirror: false }))).toEqual([]);
    expect(bledy(MebelSchemat, mebel({ pos: [-5000, 99_000] }))).toEqual([]);
  });

  it.each([
    ['szerokość', 0],
    ['głębokość', 1],
  ])('%s: 49 — błąd, 50 — poprawne, 6000 — poprawne, 6001 — błąd', (_, i) => {
    const rozmiar = (v: number) => {
      const size: [number, number, number] = [600, 560, 850];
      size[i] = v;
      return mebel({ size });
    };
    expect(bledy(MebelSchemat, rozmiar(49))).not.toEqual([]);
    expect(bledy(MebelSchemat, rozmiar(50))).toEqual([]);
    expect(bledy(MebelSchemat, rozmiar(6000))).toEqual([]);
    expect(bledy(MebelSchemat, rozmiar(6001))).not.toEqual([]);
  });

  it('wysokość: 4 — błąd, 5 — poprawne, 3500 — poprawne, 3501 — błąd', () => {
    const h = (v: number) => mebel({ size: [600, 560, v] });
    expect(bledy(MebelSchemat, h(4))).not.toEqual([]);
    expect(bledy(MebelSchemat, h(5))).toEqual([]);
    expect(bledy(MebelSchemat, h(3500))).toEqual([]);
    expect(bledy(MebelSchemat, h(3501))).not.toEqual([]);
  });

  it('ułamki mm i stopni, obrót poza 0…35 999 — błąd', () => {
    expect(bledy(MebelSchemat, mebel({ pos: [1000.5, 0] }))).not.toEqual([]);
    expect(bledy(MebelSchemat, mebel({ size: [600.5, 560, 850] }))).not.toEqual([]);
    expect(bledy(MebelSchemat, mebel({ rot: 4500.5 }))).not.toEqual([]);
    expect(bledy(MebelSchemat, mebel({ rot: -1 }))).not.toEqual([]);
    expect(bledy(MebelSchemat, mebel({ rot: 36_000 }))).not.toEqual([]);
    expect(bledy(MebelSchemat, mebel({ rot: 35_999 }))).toEqual([]);
    expect(bledy(MebelSchemat, mebel({ pos: [10_000_001, 0] }))).not.toEqual([]);
  });

  it('pozycja katalogu: małe litery, cyfry, pojedyncze myślniki; kolor #rrggbb małymi', () => {
    for (const catalogId of ['wc-kompakt', 'szafka-dolna-600', 'a', 'x1']) {
      expect(bledy(MebelSchemat, mebel({ catalogId }))).toEqual([]);
    }
    for (const catalogId of ['', 'Szafka', 'a--b', '-a', 'a-', 'a_b', 'a'.repeat(65)]) {
      expect(bledy(MebelSchemat, mebel({ catalogId })), catalogId).not.toEqual([]);
    }
    for (const color of ['#A0522D', 'a0522d', '#a052', 'red']) {
      expect(bledy(MebelSchemat, mebel({ color })), color).not.toEqual([]);
    }
  });

  it('brak pól obowiązkowych i nieznane pola — błąd', () => {
    const { size: _, ...bezRozmiaru } = mebel();
    expect(bledy(MebelSchemat, bezRozmiaru)).not.toEqual([]);
    expect(bledy(MebelSchemat, { ...mebel(), level: 0 })).not.toEqual([]);
    expect(
      bledy(MebelSchemat, mebel({ size: [600, 560] as unknown as Mebel['size'] })),
    ).not.toEqual([]);
    expect(bledy(MebelSchemat, mebel({ id: 'Mebel 1' }))).not.toEqual([]);
  });
});

describe('meble w kondygnacjach domu (ADR-040)', () => {
  it('dom z meblami na obu kondygnacjach jest poprawny; furniture obowiązkowe', () => {
    const d = dom({ parter: [mebel()], pietro: [mebel({ id: 'mebel-2' })] });
    expect(bledy(DomSchemat, d)).toEqual([]);
    expect(bledy(ProjektSchemat, projekt(d))).toEqual([]);
    const { furniture: _, ...bezMebli } = d.floors[0] as Dom['floors'][number];
    expect(bledy(DomSchemat, { ...d, floors: [bezMebli, d.floors[1]] })).not.toEqual([]);
  });

  it(`limit ${MAKS_MEBLI_KONDYGNACJI} mebli na kondygnację, nie na dom`, () => {
    const lista = (n: number, prefiks: string) =>
      Array.from({ length: n }, (_, i) => mebel({ id: `${prefiks}-${i + 1}` }));
    expect(MAKS_MEBLI_KONDYGNACJI).toBe(150);
    expect(bledy(DomSchemat, dom({ parter: lista(150, 'p') }))).toEqual([]);
    expect(bledy(DomSchemat, dom({ parter: lista(151, 'p') }))).not.toEqual([]);
    expect(bledy(DomSchemat, dom({ parter: lista(150, 'p'), pietro: lista(150, 'g') }))).toEqual(
      [],
    );
  });

  it.each([
    ['otworu w ścianie', 'drzwi-1'],
    ['okna dachowego', 'okno-dachowe-1'],
    ['schodów', 'schody-1'],
    ['pomieszczenia', 'pokoj-1'],
    ['pomieszczenia na innej kondygnacji', 'pokoj-2'],
  ])('id mebla równe id %s w tym samym domu — błąd', (_, id) => {
    const b = bledy(DomSchemat, dom({ pietro: [mebel({ id })] }));
    expect(b).toEqual([expect.stringContaining(`Powtórzony identyfikator elementu domu „${id}”`)]);
    expect(b[0]).toContain('floors[1].furniture[0].id');
  });

  it('dwa meble o tym samym id — na jednej albo na dwóch kondygnacjach — błąd', () => {
    expect(bledy(DomSchemat, dom({ parter: [mebel(), mebel()] }))).not.toEqual([]);
    expect(bledy(DomSchemat, dom({ parter: [mebel()], pietro: [mebel()] }))).not.toEqual([]);
  });

  it('to samo id mebla co otwór, okno dachowe, schody, pokój lub mebel w innym domu — poprawne', () => {
    const pierwszy = dom({ parter: [mebel()] });
    // Drugi dom bez otworów, schodów i pokojów — jego meble mają id elementów pierwszego domu.
    const szablon = dom();
    const inny: Dom = {
      ...szablon,
      id: 'dom-2',
      pos: [5400, 30_000],
      walls: [],
      roof: { ...szablon.roof, windows: [] },
      // Id kondygnacji są unikalne w projekcie (ADR-039) — drugi dom ma własne.
      floors: szablon.floors.map((f, i) => ({
        ...f,
        id: `dom-2-${f.kind}`,
        rooms: [],
        stairs: [],
        furniture:
          i === 0
            ? [mebel({ id: 'drzwi-1' }), mebel({ id: 'okno-dachowe-1' }), mebel({ id: 'pokoj-1' })]
            : [mebel({ id: 'schody-1' }), mebel({ id: 'pokoj-2' }), mebel()],
      })),
    };
    expect(bledy(ProjektSchemat, projekt(pierwszy, inny))).toEqual([]);
    // Kontrola: te same meble w pierwszym domu dają błędy.
    const wPierwszym: Dom = {
      ...pierwszy,
      floors: pierwszy.floors.map((f, i) => ({ ...f, furniture: inny.floors[i]?.furniture ?? [] })),
    };
    expect(bledy(ProjektSchemat, projekt(wPierwszym, inny))).toHaveLength(5);
  });

  it('id mebla równe id kondygnacji albo obiektu — poprawne (inne przestrzenie nazw)', () => {
    expect(bledy(ProjektSchemat, projekt(dom({ parter: [mebel({ id: 'dom-1' })] })))).toEqual([]);
    expect(bledy(DomSchemat, dom({ parter: [mebel({ id: 'dom-1-pietro' })] }))).toEqual([]);
  });

  it('interiorStyle: id stylu w domu (opcjonalny); w garażu i ze złym id — błąd', () => {
    expect(bledy(DomSchemat, dom({}, { interiorStyle: 'skandynawski' }))).toEqual([]);
    expect(bledy(DomSchemat, dom({}, { interiorStyle: 'Skandynawski' }))).not.toEqual([]);
    const garaz = {
      id: 'garaz-1',
      type: 'garage',
      pos: [0, 0],
      rot: 0,
      size: [3000, 6000],
      height: 2500,
      roof: { type: 'flat', pitch: 0, overhang: 0, windows: [] },
      walls: [],
    };
    expect(bledy(ObiektSchemat, garaz)).toEqual([]);
    expect(bledy(ObiektSchemat, { ...garaz, interiorStyle: 'skandynawski' })).not.toEqual([]);
  });
});

describe('setFloor pomija meble (ADR-040)', () => {
  const zMeblami = () => {
    const d = dom({ parter: [mebel()], pietro: [mebel({ id: 'mebel-2' })] });
    return projekt(d);
  };

  it('operacja z polem furniture — błąd schematu', () => {
    const op = {
      type: 'setFloor',
      objectId: 'dom-1',
      floor: { id: 'dom-1-pietro', name: 'Piętro', kind: 'upper', height: 2500, slab: 200 },
    };
    expect(bledy(OperacjaSchemat, op)).toEqual([]);
    expect(bledy(OperacjaSchemat, { ...op, floor: { ...op.floor, furniture: [] } })).not.toEqual(
      [],
    );
  });

  it('zastąpienie zachowuje meble, dodanie daje pustą listę; cofnięcie przywraca projekt', () => {
    const p = zMeblami();
    const zastap = wykonaj(
      nowaHistoria(p),
      {
        type: 'setFloor',
        objectId: 'dom-1',
        floor: { id: 'dom-1-pietro', name: 'Sypialnie', kind: 'upper', height: 2400, slab: 200 },
      },
      CZAS,
    );
    if (!zastap.ok) throw new Error(zastap.blad.komunikaty.join('; '));
    const d = zastap.wartosc.projekt.objects[0] as Dom;
    expect(d.floors[1]).toMatchObject({ name: 'Sypialnie', furniture: [mebel({ id: 'mebel-2' })] });
    expect(cofnij(zastap.wartosc).projekt).toEqual(p);

    const dodaj = wykonaj(
      zastap.wartosc,
      {
        type: 'setFloor',
        objectId: 'dom-1',
        floor: { id: 'dom-1-poddasze', name: 'Poddasze', kind: 'attic', height: 2200, slab: 0 },
      },
      CZAS,
    );
    if (!dodaj.ok) throw new Error(dodaj.blad.komunikaty.join('; '));
    const po = dodaj.wartosc.projekt.objects[0] as Dom;
    expect(po.floors.map((f) => f.id)).toEqual(['dom-1-parter', 'dom-1-pietro', 'dom-1-poddasze']);
    expect(po.floors[2]).toMatchObject({ rooms: [], stairs: [], furniture: [] });
    expect(po.floors[0]?.furniture).toEqual([mebel()]);
  });
});
