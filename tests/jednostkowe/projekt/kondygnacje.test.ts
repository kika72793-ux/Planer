import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { obiektDomyslny, parterDomu } from '@/projekt/domyslne';
import { poziomyKondygnacji } from '@/projekt/kondygnacje';
import { zastosuj } from '@/projekt/operacje';
import { operacjaWklej, operacjaZPalety } from '@/projekt/schowek';
import {
  DomSchemat,
  DrzwiSchemat,
  opiszBledy,
  OtworSchemat,
  ProjektSchemat,
  SchodySchemat,
  type Dom,
  type Kondygnacja,
  type Obiekt,
  type Projekt,
  type Schody,
} from '@/projekt/schemat';

const CZAS = new Date('2026-11-03T10:00:00.000Z');

const bledyDomu = (d: unknown) => {
  const w = DomSchemat.safeParse(d);
  return w.success ? [] : opiszBledy(w.error);
};
const bledyProjektu = (p: unknown) => {
  const w = ProjektSchemat.safeParse(p);
  return w.success ? [] : opiszBledy(w.error);
};

const demo = (): Dom => structuredClone(projektDemo().objects[0] as Dom);

const kondygnacja = (
  id: string,
  kind: Kondygnacja['kind'],
  nad: Partial<Kondygnacja> = {},
): Kondygnacja => ({
  id,
  name: id,
  kind,
  height: 2600,
  slab: 300,
  rooms: [],
  stairs: [],
  furniture: [],
  ...nad,
});

const schody = (nad: Partial<Schody> = {}): Schody => ({
  id: 'schody-1',
  pos: [1000, 1000],
  rot: 0,
  kind: 'straight',
  width: 900,
  risers: 16,
  going: 280,
  ...nad,
});

const sciana = (floor?: string): Obiekt => ({
  ...obiektDomyslny('partition', 'sciana-1', [6000, 13_000]),
  ...(floor !== undefined && { floor }),
});

describe('poziomyKondygnacji (ADR-039)', () => {
  it('parter 0, wyżej + height + slab, piwnica − (height + slab)', () => {
    expect(
      poziomyKondygnacji([
        { kind: 'basement', height: 2400, slab: 250 },
        { kind: 'ground', height: 2700, slab: 300 },
        { kind: 'upper', height: 2600, slab: 280 },
        { kind: 'attic', height: 2400, slab: 0 },
      ]),
    ).toEqual([-2650, 0, 3000, 5880]);
    expect(poziomyKondygnacji([{ kind: 'upper', height: 2500, slab: 100 }])).toEqual([0]);
    expect(poziomyKondygnacji([])).toEqual([]);
  });
});

describe('schemat 13 — dom z kondygnacjami (ADR-039)', () => {
  it('dom demo i dom domyślny są poprawne; grubość ścian 100…1000 mm, całkowita', () => {
    expect(bledyDomu(demo())).toEqual([]);
    expect(bledyDomu(obiektDomyslny('house', 'dom-7'))).toEqual([]);
    expect(obiektDomyslny('house', 'dom-7').floors).toEqual([parterDomu('dom-7', 3000)]);
    expect(bledyDomu({ ...demo(), wallThickness: 99 })[0]).toMatch(/^wallThickness:/);
    expect(bledyDomu({ ...demo(), wallThickness: 1001 })[0]).toMatch(/^wallThickness:/);
    expect(bledyDomu({ ...demo(), wallThickness: 400.5 })[0]).toMatch(/^wallThickness:/);
    expect(bledyDomu({ ...demo(), wallThickness: undefined })[0]).toMatch(/^wallThickness:/);
  });

  it('kondygnacji 1…6; nazwa 1…40 znaków, nie same odstępy; wysokość 1800…6000, strop 0…1000', () => {
    expect(bledyDomu({ ...demo(), floors: [] })[0]).toMatch(/^floors:/);
    const szesc = [
      kondygnacja('p', 'ground'),
      ...[1, 2, 3, 4].map((i) => kondygnacja(`u${i}`, 'upper')),
      kondygnacja('a', 'attic'),
    ];
    const d = { ...demo(), walls: [], height: 20_000 };
    expect(bledyDomu({ ...d, floors: szesc })).toEqual([]);
    expect(bledyDomu({ ...d, floors: [...szesc, kondygnacja('x', 'attic')] })[0]).toMatch(
      /^floors:/,
    );
    const zle = (nad: Partial<Kondygnacja>) =>
      bledyDomu({ ...d, floors: [kondygnacja('p', 'ground', nad)] });
    expect(zle({ name: '' })).toHaveLength(1);
    expect(zle({ name: '   ' })).toEqual(['floors[0].name: Nazwa nie może być pusta']);
    expect(zle({ name: 'x'.repeat(41) })).toHaveLength(1);
    expect(zle({ name: 'x'.repeat(40) })).toEqual([]);
    expect(zle({ height: 1799 })[0]).toMatch(/^floors\[0\]\.height:/);
    expect(zle({ height: 6001 })[0]).toMatch(/^floors\[0\]\.height:/);
    expect(zle({ height: 1800, slab: 0 })).toEqual([]);
    expect(zle({ height: 6000, slab: 1000 })).toEqual([]);
    expect(zle({ slab: -1 })[0]).toMatch(/^floors\[0\]\.slab:/);
    expect(zle({ slab: 1001 })[0]).toMatch(/^floors\[0\]\.slab:/);
  });

  it('dokładnie jeden parter, rodzaje od dołu: piwnice, parter, piętra, poddasze', () => {
    const d = { ...demo(), walls: [], height: 12_000 };
    const z = (...floors: Kondygnacja[]) => bledyDomu({ ...d, floors });
    expect(
      z(
        kondygnacja('b2', 'basement'),
        kondygnacja('b1', 'basement'),
        kondygnacja('p', 'ground'),
        kondygnacja('u', 'upper'),
        kondygnacja('a', 'attic'),
      ),
    ).toEqual([]);
    expect(z(kondygnacja('u', 'upper'))).toEqual([
      'floors: Dom musi mieć dokładnie jeden parter (jest 0)',
    ]);
    expect(z(kondygnacja('p', 'ground'), kondygnacja('q', 'ground'))).toEqual([
      'floors: Dom musi mieć dokładnie jeden parter (jest 2)',
    ]);
    expect(z(kondygnacja('p', 'ground'), kondygnacja('b', 'basement'))).toEqual([
      'floors[1].kind: Kondygnacje od dołu: piwnice, parter, piętra, poddasze',
    ]);
    expect(
      z(kondygnacja('p', 'ground'), kondygnacja('a', 'attic'), kondygnacja('u', 'upper')),
    ).toEqual(['floors[2].kind: Kondygnacje od dołu: piwnice, parter, piętra, poddasze']);
    expect(
      z(kondygnacja('p', 'ground'), kondygnacja('a', 'attic'), kondygnacja('b', 'attic')),
    ).toEqual(['floors: Dom może mieć najwyżej jedno poddasze']);
    expect(z(kondygnacja('p', 'ground'), kondygnacja('p', 'upper'))).toEqual([
      'floors[1].id: Powtórzony identyfikator kondygnacji „p”',
    ]);
  });

  it('schody: nie na najwyższej kondygnacji; zakręt i podział tylko (i zawsze) w „l” i „winder”; split < risers', () => {
    const d = { ...demo(), walls: [], height: 6000 };
    const z = (s: Schody, naGorze = false) =>
      bledyDomu({
        ...d,
        floors: naGorze
          ? [kondygnacja('p', 'ground'), kondygnacja('u', 'upper', { stairs: [s] })]
          : [kondygnacja('p', 'ground', { stairs: [s] }), kondygnacja('u', 'upper')],
      });
    expect(z(schody())).toEqual([]);
    expect(z(schody(), true)).toEqual([
      'floors[1].stairs: Schody na najwyższej kondygnacji nie mają dokąd prowadzić',
    ]);
    expect(z(schody({ kind: 'l', turn: 'left', split: 8 }))).toEqual([]);
    expect(z(schody({ kind: 'winder', turn: 'right', split: 15 }))).toEqual([]);
    expect(z(schody({ kind: 'winder', turn: 'right', split: 16 }))).toEqual([
      'floors[0].stairs[0].split: Zakręt musi być przed ostatnim podniesieniem (podniesień: 16)',
    ]);
    expect(z(schody({ kind: 'l' }))).toEqual([
      'floors[0].stairs[0].turn: Podaj kierunek zakrętu schodów',
      'floors[0].stairs[0].split: Podaj liczbę podniesień przed zakrętem',
    ]);
    expect(z(schody({ turn: 'left', split: 3 }))).toEqual([
      'floors[0].stairs[0].turn: Schody proste nie mają zakrętu',
      'floors[0].stairs[0].split: Schody proste nie mają zakrętu',
    ]);
    const zakres = (nad: Partial<Schody>) => SchodySchemat.safeParse(schody(nad)).success;
    expect([zakres({ width: 599 }), zakres({ width: 600 }), zakres({ width: 2001 })]).toEqual([
      false,
      true,
      false,
    ]);
    expect([zakres({ risers: 1 }), zakres({ risers: 2 }), zakres({ risers: 31 })]).toEqual([
      false,
      true,
      false,
    ]);
    expect([zakres({ going: 149 }), zakres({ going: 400 }), zakres({ going: 401 })]).toEqual([
      false,
      true,
      false,
    ]);
    expect(zakres({ kind: 'l', turn: 'left', split: 0 })).toBe(false);
  });

  it('nadpisania pomieszczeń: funkcja z listy, wykończenia z kolorem #rrggbb; id wspólne z otworami domu', () => {
    const pokoj = {
      id: 'pokoj-1',
      at: [2000, 2000] as [number, number],
      name: 'Salon',
      use: 'living' as const,
      floorFinish: { material: 'deska-dab', color: '#a0522d' },
      wallFinish: { material: 'farba' },
      ceilingFinish: { material: 'farba', color: '#ffffff' },
    };
    const d = (rooms: unknown[], stairs: Schody[] = []) => ({
      ...demo(),
      height: 6000,
      floors: [
        { ...parterDomu('dom-1', 3000), rooms, stairs },
        kondygnacja('dom-1-pietro', 'upper'),
      ],
    });
    expect(bledyDomu(d([pokoj]))).toEqual([]);
    expect(bledyDomu(d([{ id: 'p', at: [0, 0] }]))).toEqual([]);
    expect(bledyDomu(d([{ ...pokoj, use: 'salon' }]))[0]).toMatch(/rooms\[0\]\.use/);
    expect(bledyDomu(d([{ ...pokoj, floorFinish: { material: 'x', color: '#FFF' } }]))).toEqual([
      'floors[0].rooms[0].floorFinish.color: Kolor w zapisie #rrggbb (małe litery)',
    ]);
    expect(bledyDomu(d([{ ...pokoj, id: 'drzwi-1' }]))).toEqual([
      'floors[0].rooms[0].id: Powtórzony identyfikator elementu domu „drzwi-1”',
    ]);
    expect(bledyDomu(d([pokoj], [schody({ id: 'pokoj-1' })]))).toEqual([
      'floors[0].rooms[0].id: Powtórzony identyfikator elementu domu „pokoj-1”',
    ]);
  });
});

describe('schemat 13 — otwory na kondygnacjach (ADR-039)', () => {
  /** Dom 10 × 10 m, ściany 6,30 m: parter 2,70 + strop 0,30, piętro 2,70. */
  const pietrowy = (openings: unknown[]): unknown => ({
    ...demo(),
    height: 6300,
    walls: [{ side: 0, openings }],
    floors: [
      parterDomu('dom-1', 2700),
      { ...parterDomu('dom-1', 2700, 'dom-1-pietro'), name: 'Piętro', kind: 'upper' },
    ].map((f, i) => (i === 0 ? { ...f, slab: 300 } : f)),
  });
  const okno = (id: string, floor: string | undefined, at: number, nad = {}) => ({
    id,
    kind: 'window',
    at,
    width: 1200,
    sill: 900,
    height: 1500,
    ...(floor !== undefined && { floor }),
    ...nad,
  });

  it('otwór w domu musi mieć istniejącą kondygnację; w garażu kondygnacji nie ma', () => {
    expect(bledyDomu(pietrowy([okno('o1', undefined, 0)]))).toEqual([
      'walls[0].openings[0].floor: Otwór w ścianie domu musi mieć kondygnację',
    ]);
    expect(bledyDomu(pietrowy([okno('o1', 'nie-ma', 0)]))).toEqual([
      'walls[0].openings[0].floor: Dom nie ma kondygnacji „nie-ma”',
    ]);
    const garaz = obiektDomyslny('garage', 'g');
    const zGarazu = (floor?: string) =>
      bledyProjektu({
        ...projektDemo(),
        objects: [{ ...garaz, walls: [{ side: 0, openings: [okno('o1', floor, 0)] }] }],
      });
    expect(zGarazu()).toEqual([]);
    expect(zGarazu('g-parter')).toEqual([
      'objects[0].walls[0].openings[0].floor: Kondygnacje ma tylko dom — otwór w tym budynku nie ma kondygnacji',
    ]);
  });

  it('nachodzenie sprawdzane w parze (ściana, kondygnacja)', () => {
    expect(
      bledyDomu(pietrowy([okno('o1', 'dom-1-parter', 0), okno('o2', 'dom-1-pietro', 0)])),
    ).toEqual([]);
    expect(
      bledyDomu(pietrowy([okno('o1', 'dom-1-pietro', 0), okno('o2', 'dom-1-pietro', 1000)])),
    ).toEqual(['walls[0].openings[1].at: Otwory na ścianie nachodzą na siebie']);
  });

  it('poziom kondygnacji + parapet + wysokość ≤ wysokość domu (piętro od 3000 mm)', () => {
    // Piętro: 3000 + 900 + 2400 = 6300 — mieści się; 1 mm więcej — nie.
    expect(bledyDomu(pietrowy([okno('o1', 'dom-1-pietro', 0, { height: 2400 })]))).toEqual([]);
    expect(bledyDomu(pietrowy([okno('o1', 'dom-1-pietro', 0, { height: 2401 })]))).toEqual([
      'walls[0].openings[0].height: Otwór jest wyższy niż ściana',
    ]);
    // Ten sam otwór na parterze mieści się (900 + 2401 < 6300).
    expect(bledyDomu(pietrowy([okno('o1', 'dom-1-parter', 0, { height: 2401 })]))).toEqual([]);
  });

  it('skrzydło: hinge i swing tylko w drzwiach i tylko razem', () => {
    const drzwi = { id: 'd', kind: 'door', at: 0, width: 900, floor: 'p' };
    const z = (o: unknown) => {
      const w = OtworSchemat.safeParse(o);
      return w.success ? [] : opiszBledy(w.error);
    };
    expect(z({ ...drzwi, hinge: 'start', swing: 'in' })).toEqual([]);
    expect(z({ ...drzwi, hinge: 'end', swing: 'out' })).toEqual([]);
    expect(z({ ...drzwi, hinge: 'start' })).toEqual([
      'swing: Drzwi: podaj zawiasy i kierunek otwierania razem albo żadne z nich',
    ]);
    expect(z({ ...drzwi, swing: 'in' })).toEqual([
      'hinge: Drzwi: podaj zawiasy i kierunek otwierania razem albo żadne z nich',
    ]);
    expect(z({ ...drzwi, kind: 'window', hinge: 'start', swing: 'in' })).toEqual([
      'hinge: Zawiasy i kierunek otwierania mają tylko drzwi',
    ]);
    expect(z({ ...drzwi, swing: 'left', hinge: 'start' }).length).toBeGreaterThan(0);
    const dz = (d: unknown) => {
      const w = DrzwiSchemat.safeParse(d);
      return w.success ? [] : opiszBledy(w.error);
    };
    const wew = { id: 'd', at: 0, width: 900 };
    expect(dz(wew)).toEqual([]);
    expect(dz({ ...wew, hinge: 'end', swing: 'right' })).toEqual([]);
    expect(dz({ ...wew, hinge: 'end' })).toHaveLength(1);
    expect(dz({ ...wew, hinge: 'end', swing: 'in' }).length).toBeGreaterThan(0);
  });
});

describe('schemat 13 — projekt: kondygnacje w całym projekcie (ADR-039)', () => {
  it('ściana działowa: `floor` istniejącej kondygnacji albo brak (reguła domyślna)', () => {
    const p = (floor?: string) => ({
      ...projektDemo(),
      objects: [...projektDemo().objects, sciana(floor)],
    });
    expect(bledyProjektu(p())).toEqual([]);
    expect(bledyProjektu(p('dom-1-parter'))).toEqual([]);
    expect(bledyProjektu(p('dom-1-pietro'))).toEqual([
      'objects[1].floor: Nie ma kondygnacji „dom-1-pietro”',
    ]);
  });

  it('id kondygnacji unikalne w całym projekcie', () => {
    const drugi = {
      ...obiektDomyslny('house', 'dom-2', [0, 30_000]),
      floors: [parterDomu('dom-1', 3000, 'dom-1-parter')],
    };
    expect(bledyProjektu({ ...projektDemo(), objects: [...projektDemo().objects, drugi] })).toEqual(
      ['objects[1].floors[0].id: Powtórzony identyfikator kondygnacji „dom-1-parter”'],
    );
  });
});

describe('operacje i schowek na schemacie 13 (minimalnie, ADR-039)', () => {
  const ok = (p: Projekt, op: unknown): Projekt => {
    const w = zastosuj(p, op, CZAS);
    if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
    return w.wartosc.projekt;
  };

  it('setOpening w domu bez `floor` — odrzucony przed zmianą; z nieistniejącą — „brak-kondygnacji”', () => {
    const okno = { id: 'okno-1', kind: 'window', at: 0, width: 1000, sill: 900, height: 1500 };
    const bez = zastosuj(
      projektDemo(),
      { type: 'setOpening', objectId: 'dom-1', side: 0, opening: okno },
      CZAS,
    );
    expect(!bez.ok && bez.blad).toEqual({
      kod: 'niepoprawna-operacja',
      komunikaty: ['Otwór w ścianie domu: podaj kondygnację (floor)'],
    });
    const w = zastosuj(
      projektDemo(),
      { type: 'setOpening', objectId: 'dom-1', side: 0, opening: { ...okno, floor: 'x' } },
      CZAS,
    );
    expect(!w.ok && w.blad).toEqual({
      kod: 'brak-kondygnacji',
      komunikaty: ['Dom „dom-1” nie ma kondygnacji „x”'],
    });
    const p = ok(projektDemo(), {
      type: 'setOpening',
      objectId: 'dom-1',
      side: 0,
      opening: { ...okno, floor: 'dom-1-parter' },
    });
    expect((p.objects[0] as Dom).walls.find((s) => s.side === 0)?.openings).toEqual([
      { ...okno, floor: 'dom-1-parter' },
    ]);
  });

  it('setOpening w garażu — bez kondygnacji', () => {
    const p = ok(
      { ...projektDemo(), objects: [obiektDomyslny('garage', 'g', [1000, 1000])] },
      {
        type: 'setOpening',
        objectId: 'g',
        side: 0,
        opening: { id: 'b', kind: 'door', at: 0, width: 900, height: 2000, sill: 0 },
      },
    );
    const g = p.objects[0];
    expect(g?.type === 'garage' && 'floor' in (g.walls[0]?.openings[0] ?? {})).toBe(false);
  });

  it('wklejenie domu: nowe id kondygnacji, otwory i ściana działowa na kondygnacji kopii', () => {
    const demoP = projektDemo();
    const dom = demoP.objects[0] as Dom;
    const sc = sciana('dom-1-parter');
    const luzna = { ...sciana('nie-ma'), id: 'sciana-2' };
    const w = operacjaWklej([dom, sc, luzna], [...demoP.objects, sc]);
    if (!w) throw new Error('brak operacji');
    const p = ok({ ...demoP, objects: [...demoP.objects, sc] }, w.op);
    const kopia = p.objects.find((o) => o.id === 'dom-2') as Dom;
    expect(kopia.floors.map((f) => f.id)).toEqual(['dom-2-parter']);
    expect(kopia.walls.flatMap((s) => s.openings.map((o) => o.floor))).toEqual(['dom-2-parter']);
    const sciany = p.objects.filter((o) => o.type === 'partition');
    expect(sciany.map((o) => [o.id, o.type === 'partition' ? o.floor : null])).toEqual([
      ['sciana-1', 'dom-1-parter'],
      ['sciana-2', 'dom-2-parter'],
      ['sciana-3', undefined],
    ]);
    // Ściana bez domu w schowku zachowuje istniejącą kondygnację.
    const sama = operacjaWklej([sc], [...demoP.objects, sc]);
    expect(sama?.op).toMatchObject({ object: { floor: 'dom-1-parter' } });
  });

  it('wklejenie: id kondygnacji spoza wzorca „<id domu>-…” i kolizje dostają przyrostek', () => {
    const inny: Dom = {
      ...(projektDemo().objects[0] as Dom),
      id: 'dom-5',
      floors: [parterDomu('dom-5', 3000, 'parter')],
      walls: [],
    };
    const istniejace: Obiekt[] = [
      { ...obiektDomyslny('house', 'dom-1'), floors: [parterDomu('x', 3000, 'dom-1-parter')] },
      {
        ...obiektDomyslny('house', 'dom-3', [0, 20_000]),
        floors: [parterDomu('x', 3000, 'dom-2-parter')],
      },
    ];
    const w = operacjaWklej([inny, projektDemo().objects[0] as Dom], istniejace);
    const ops = w?.op.type === 'batch' ? w.op.ops : [];
    const floors = ops.map((o) =>
      o.type === 'addObject' && o.object.type === 'house' ? o.object.floors.map((f) => f.id) : [],
    );
    expect(floors).toEqual([['dom-2-parter-2'], ['dom-4-parter']]);
  });

  it('dom z palety nie powtarza id kondygnacji innego domu', () => {
    const istniejace: Obiekt[] = [
      { ...obiektDomyslny('house', 'dom-5'), floors: [parterDomu('x', 3000, 'dom-1-parter')] },
    ];
    const { op } = operacjaZPalety(istniejace, 'house', [5000, 5000]);
    expect(op.type === 'addObject' && op.object.type === 'house' && op.object.floors[0]?.id).toBe(
      'dom-1-parter-2',
    );
    const zwykly = operacjaZPalety([], 'house', [5000, 5000]).op;
    expect(
      zwykly.type === 'addObject' && zwykly.object.type === 'house' && zwykly.object.floors[0]?.id,
    ).toBe('dom-1-parter');
  });
});
