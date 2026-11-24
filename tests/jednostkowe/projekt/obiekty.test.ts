import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { pole, prostokat } from '@/geometria/wielokat';
import { projektDemo } from '@/projekt/demo';
import { obiektDomyslny, TYPY_OBIEKTOW } from '@/projekt/domyslne';
import { odlegloscPunktOdcinek, odlegloscPunktow, type Punkt } from '@/geometria/odcinki';
import {
  dlugoscOgrodzenia,
  ATRYBUTY_TYPU,
  czyOkragly,
  KATEGORIA,
  liniaOgrodzenia,
  NAZWA_TYPU,
  pienDrzewa,
  srednicaPnia,
  type ObiektTypu,
  srodekObiektu,
  type ObiektProstokatny,
  poleRzutu,
  powierzchniaZabudowy,
  powierzchniaZabudowyObiektu,
  rzutObiektu,
  type TypObiektu,
} from '@/projekt/obiekty';
import { obrysL } from '@/projekt/obrys';
import { zastosuj } from '@/projekt/operacje';
import { wczytajTekst } from '@/zapis/plik';
import { ObiektSchemat, opiszBledy, type Projekt } from '@/projekt/schemat';

const CZAS = new Date('2026-10-28T12:00:00.000Z');

function ok(projekt: Projekt, op: unknown): Projekt {
  const w = zastosuj(projekt, op, CZAS);
  if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
  return w.wartosc.projekt;
}

const bledy = (o: unknown) => {
  const w = ObiektSchemat.safeParse(o);
  return w.success ? [] : opiszBledy(w.error);
};

/** Projekt demo z dodanym obiektem domyślnym danego typu. */
const zObiektem = (typ: TypObiektu, id = 'x') =>
  ok(projektDemo(), { type: 'addObject', object: obiektDomyslny(typ, id, [1000, 30_000]) });

const M2 = 1_000_000;

describe('kryterium E2-03: każdy typ ma schemat, wartości domyślne i powierzchnię zabudowy', () => {
  it('jest 14 typów (E3-03: drzewo i krzew, E8-01: ściana działowa), każdy z kategorią', () => {
    expect(TYPY_OBIEKTOW).toHaveLength(14);
    for (const t of TYPY_OBIEKTOW) expect(KATEGORIA[t]).toBeTruthy();
  });

  it.each<[TypObiektu, number]>([
    ['house', 100],
    ['garage', 18],
    ['outbuilding', 12],
    ['carport', 15],
    ['gazebo', 9],
    ['terrace', 0],
    ['driveway', 0],
    ['parking', 0],
    ['septic', 0],
    ['well', 0],
    ['tree', 0],
    ['shrub', 0],
    ['fence', 0],
  ])('%s: domyślny przechodzi schemat i operację addObject; zabudowa %d m²', (typ, m2) => {
    const o = obiektDomyslny(typ, 'nowy-1', [2000, 3000]);
    expect(o.type).toBe(typ);
    expect(bledy(o)).toEqual([]);
    expect(zObiektem(typ).objects).toHaveLength(2);
    expect(powierzchniaZabudowyObiektu(o)).toBe(m2 * M2);
  });

  it('powierzchnia zabudowy projektu: dom 100 m² + garaż 18 m² + wiata 15 m² (podjazd się nie wlicza)', () => {
    let p = projektDemo();
    for (const [typ, id, pos] of [
      ['garage', 'garaz-1', [16_000, 2000]],
      ['carport', 'wiata-1', [1000, 2000]],
      ['driveway', 'podjazd-1', [16_000, 9000]],
    ] as const) {
      p = ok(p, { type: 'addObject', object: obiektDomyslny(typ, id, pos) });
    }
    expect(powierzchniaZabudowy(p)).toBe(133 * M2);
  });

  it('wzorzec „wszystkie obiekty”: zabudowa = dom + garaż + gospodarczy + wiata + altana', () => {
    const tekst = readFileSync(
      new URL('../../wzorcowe/wszystkie-obiekty.planer.json', import.meta.url),
      'utf8',
    );
    const w = wczytajTekst(tekst);
    if (!w.ok) throw new Error(w.blad.komunikat);
    // Plik w wersji 4 — sprzed zieleni (schemat 8, ADR-023) i ściany działowej (schemat 12).
    expect(new Set(w.wartosc.projekt.objects.map((o) => o.type))).toEqual(
      new Set(TYPY_OBIEKTOW.filter((t) => KATEGORIA[t] !== 'zielen' && t !== 'partition')),
    );
    expect(powierzchniaZabudowy(w.wartosc.projekt)).toBe((100 + 18 + 12 + 15 + 9) * M2);
  });

  it('rzut prostokąta ma pole size[0] · size[1] przy dowolnym obrocie; koło — π r² z zapasem', () => {
    const okragle = (typ: TypObiektu, rot: number): ObiektProstokatny | null => {
      if (typ === 'well' || typ === 'tree' || typ === 'shrub')
        return { ...obiektDomyslny(typ, 'o', [1234, -567]), rot };
      if (typ === 'septic')
        return {
          ...obiektDomyslny('septic', 'o', [1234, -567]),
          rot,
          shape: 'circle',
          size: [2000, 2000],
        };
      return null;
    };
    fc.assert(
      fc.property(
        fc.constantFrom(...TYPY_OBIEKTOW.filter((t) => t !== 'fence' && t !== 'partition')),
        fc.integer({ min: 0, max: 35_999 }),
        (typ, rot) => {
          const kolo = okragle(typ, rot);
          if (kolo) {
            const w = rzutObiektu(kolo);
            const r = kolo.size[0] / 2;
            // Środek koła = środek obróconego prostokąta `size` (recenzja E2-03, uwaga 2).
            const [a, , c] = prostokat(kolo.pos, kolo.size, kolo.rot) as Punkt[];
            const srodek: Punkt = [
              ((a?.[0] ?? 0) + (c?.[0] ?? 0)) / 2,
              ((a?.[1] ?? 0) + (c?.[1] ?? 0)) / 2,
            ];
            expect(odlegloscPunktow(srodekObiektu(kolo), srodek)).toBeLessThan(1e-6);
            const sr: Punkt = [
              w.reduce((x, p) => x + p[0], 0) / w.length,
              w.reduce((y, p) => y + p[1], 0) / w.length,
            ];
            expect(odlegloscPunktow(sr, srodek)).toBeLessThan(1e-6);
            // Wielokąt opisany: każdy bok co najmniej r od środka (koło w środku).
            w.forEach((p, i) => {
              const q = w[(i + 1) % w.length] as Punkt;
              expect(odlegloscPunktOdcinek(srodek, p, q)).toBeGreaterThanOrEqual(r - 1e-6);
            });
            expect(pole(w)).toBeGreaterThanOrEqual(poleRzutu(kolo));
            expect(pole(w) / poleRzutu(kolo)).toBeLessThan(1.002);
          }
          const o = { ...obiektDomyslny(typ, 'o', [1234, -567]), rot } as ObiektProstokatny;
          if (!okragle(typ, 0)) expect(pole(rzutObiektu(o))).toBeCloseTo(poleRzutu(o), 0);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('ogrodzenie: linia otwarta, długość wzdłuż punktów, pole 0', () => {
    const o = obiektDomyslny('fence', 'p', [0, 0]);
    expect(poleRzutu(o)).toBe(0);
    expect(liniaOgrodzenia(o)).toEqual([
      [0, 0],
      [10_000, 0],
    ]);
    expect(
      dlugoscOgrodzenia({
        ...o,
        points: [
          [0, 0],
          [3000, 4000],
          [3000, 0],
        ],
      }),
    ).toBe(9000);
  });
});

describe('walidacja obiektów', () => {
  it.each([
    ['studnia nie-kwadratowa', { ...obiektDomyslny('well', 's'), size: [1000, 1200] }, /średnica/],
    [
      'okrągłe szambo nie-kwadratowe',
      { ...obiektDomyslny('septic', 's'), shape: 'circle' },
      /średnica/,
    ],
    ['wiata ze ścianami', { ...obiektDomyslny('carport', 'w'), walls: [] }, /walls/],
    [
      'taras z dachem',
      { ...obiektDomyslny('terrace', 't'), roof: obiektDomyslny('gazebo', 'a').roof },
      /roof/,
    ],
    ['szambo bez pojemności', { ...obiektDomyslny('septic', 's'), capacity: 0 }, /capacity/],
    [
      'ogrodzenie z jednym punktem',
      { ...obiektDomyslny('fence', 'p'), points: [[0, 0]] },
      /points/,
    ],
    [
      'ogrodzenie z powtórzonym punktem',
      {
        ...obiektDomyslny('fence', 'p'),
        points: [
          [0, 0],
          [0, 0],
          [10, 0],
        ],
      },
      /tym samym miejscu/,
    ],
  ])('%s — odrzucone', (_, o, komunikat) => {
    expect(bledy(o).join('; ')).toMatch(komunikat);
  });

  it('okrągłe szambo kwadratowe i prostokątne szambo — poprawne', () => {
    expect(
      bledy({ ...obiektDomyslny('septic', 's'), shape: 'circle', size: [2000, 2000] }),
    ).toEqual([]);
    expect(bledy(obiektDomyslny('septic', 's'))).toEqual([]);
  });

  const brama = (id: string, at: number, width = 3000, kind = 'gate') => ({ id, kind, at, width });

  it.each([
    ['poza ogrodzeniem', [brama('b', 8000)], /poza ogrodzenie/],
    ['nachodzące', [brama('b', 0), brama('f', 2900, 1000, 'wicket')], /nachodzą/],
    ['powtórzony identyfikator', [brama('b', 0), brama('b', 5000)], /Powtórzony/],
  ])('bramy %s — odrzucone', (_, gates, komunikat) => {
    expect(bledy({ ...obiektDomyslny('fence', 'p'), gates }).join('; ')).toMatch(komunikat);
  });

  it('brama na przekątnej: tolerancja długości rzeczywistej (ADR-009)', () => {
    // Długość 1414,21… mm: brama do 1414 mm mieści się, do 1415 mm — nie.
    const p = {
      ...obiektDomyslny('fence', 'p'),
      points: [
        [0, 0],
        [1000, 1000],
      ],
    };
    expect(bledy({ ...p, gates: [brama('b', 0, 1414)] })).toEqual([]);
    expect(bledy({ ...p, gates: [brama('b', 0, 1415)] }).join('; ')).toMatch(/poza ogrodzenie/);
  });

  it('brama przez załamanie linii — odrzucona; dokładnie do załamania — poprawna', () => {
    const p = {
      ...obiektDomyslny('fence', 'p'),
      points: [
        [0, 0],
        [5000, 0],
        [5000, 5000],
      ],
    };
    expect(bledy({ ...p, gates: [brama('b', 4000, 2000)] }).join('; ')).toMatch(/załamanie/);
    expect(bledy({ ...p, gates: [brama('b', 2000, 3000), brama('c', 5000, 3000)] })).toEqual([]);
  });

  it('brama do końca ogrodzenia i stykające się bramy — poprawne', () => {
    const gates = [brama('b', 0), brama('f', 3000, 1000, 'wicket'), brama('c', 7000)];
    expect(bledy({ ...obiektDomyslny('fence', 'p'), gates })).toEqual([]);
  });

  it('okna dachowe wiaty są sprawdzane jak w domu', () => {
    const w = obiektDomyslny('carport', 'w');
    const roof = { ...w.roof, windows: [{ id: 'o', pos: [2000, 0], size: [2000, 1000] }] };
    expect(bledy({ ...w, roof }).join('; ')).toMatch(/poza dach/);
  });
});

describe('operacje na obiektach różnych typów', () => {
  it.each([
    ['move ogrodzenia', 'fence', { type: 'move', id: 'x', to: [0, 0] }, /zmień jego punkty/],
    [
      'dach tarasu',
      'terrace',
      { type: 'setRoof', id: 'x', roof: obiektDomyslny('gazebo', 'a').roof },
      /nie ma dachu/,
    ],
    [
      'wysokość podjazdu',
      'driveway',
      { type: 'setHeight', id: 'x', height: 1000 },
      /nie ma wysokości/,
    ],
    [
      'otwór w wiacie',
      'carport',
      {
        type: 'setOpening',
        objectId: 'x',
        side: 0,
        opening: { id: 'o', kind: 'door', at: 0, width: 900 },
      },
      /nie ma ścian/,
    ],
    [
      'linia domu',
      'house',
      {
        type: 'setFencePath',
        id: 'x',
        points: [
          [0, 0],
          [1, 0],
        ],
      },
      /nie jest ogrodzeniem/,
    ],
    [
      'brama w garażu',
      'garage',
      { type: 'setGate', objectId: 'x', gate: { id: 'b', kind: 'gate', at: 0, width: 1 } },
      /nie jest ogrodzeniem/,
    ],
  ] as const)('%s → niepoprawna-operacja z powodem', (_, typ, op, komunikat) => {
    const p = zObiektem(typ);
    const w = zastosuj(p, op, CZAS);
    expect(w.ok).toBe(false);
    if (!w.ok) {
      expect(w.blad.kod).toBe('niepoprawna-operacja');
      expect(w.blad.komunikaty.join('; ')).toMatch(komunikat);
    }
  });

  it('garaż i budynek gospodarczy mają ściany z otworami i dach jak dom', () => {
    let p = zObiektem('garage', 'g');
    p = ok(p, {
      type: 'setOpening',
      objectId: 'g',
      side: 0,
      opening: { id: 'brama-g', kind: 'door', at: 250, width: 2500, height: 2125 },
    });
    p = ok(p, { type: 'setHeight', id: 'g', height: 2600 });
    const g = p.objects.find((o) => o.id === 'g');
    expect(g?.type === 'garage' && g.walls[0]?.openings[0]?.id).toBe('brama-g');
    // Brama garażowa szersza niż ściana — odrzucona.
    const zla = zastosuj(
      p,
      {
        type: 'setOpening',
        objectId: 'g',
        side: 0,
        opening: { id: 'brama-g', kind: 'door', at: 1000, width: 2500 },
      },
      CZAS,
    );
    expect(!zla.ok && zla.blad.kod).toBe('niepoprawny-wynik');
  });

  it('ogrodzenie: zmiana linii, brama, usunięcie bramy; skrócenie linii pod bramą — odrzucone', () => {
    let p = zObiektem('fence', 'p');
    p = ok(p, {
      type: 'setGate',
      objectId: 'p',
      gate: { id: 'b', kind: 'gate', at: 6000, width: 4000 },
    });
    const krotsza = zastosuj(
      p,
      {
        type: 'setFencePath',
        id: 'p',
        points: [
          [1000, 30_000],
          [8000, 30_000],
        ],
      },
      CZAS,
    );
    expect(!krotsza.ok && krotsza.blad.kod).toBe('niepoprawny-wynik');
    p = ok(p, {
      type: 'setFencePath',
      id: 'p',
      points: [
        [1000, 30_000],
        [11_000, 30_000],
        [11_000, 40_000],
      ],
    });
    p = ok(p, {
      type: 'setGate',
      objectId: 'p',
      gate: { id: 'b', kind: 'gate', at: 12_000, width: 4000 },
    });
    const f = p.objects.find((o) => o.id === 'p');
    expect(f?.type === 'fence' && f.gates).toEqual([
      { id: 'b', kind: 'gate', at: 12_000, width: 4000 },
    ]);
    p = ok(p, { type: 'removeGate', objectId: 'p', gateId: 'b' });
    const brak = zastosuj(p, { type: 'removeGate', objectId: 'p', gateId: 'b' }, CZAS);
    expect(!brak.ok && brak.blad.kod).toBe('brak-bramy');
  });

  it('setAttributes: atrybuty właściwe typowi przyjęte, obce — odrzucone', () => {
    const w = ok(zObiektem('carport', 'w'), {
      type: 'setAttributes',
      id: 'w',
      attributes: { parking: false },
    });
    expect(w.objects.find((o) => o.id === 'w')).toMatchObject({ parking: false });
    const s = ok(zObiektem('septic', 's'), {
      type: 'setAttributes',
      id: 's',
      attributes: { kind: 'treatment', capacity: 2000 },
    });
    expect(s.objects.find((o) => o.id === 's')).toMatchObject({
      kind: 'treatment',
      capacity: 2000,
    });
    const t = ok(zObiektem('terrace', 't'), {
      type: 'setAttributes',
      id: 't',
      attributes: { elevation: 450 },
    });
    expect(t.objects.find((o) => o.id === 't')).toMatchObject({ elevation: 450 });
  });

  it.each([
    ['parking w domu', 'house', { parking: true }, 'niepoprawna-operacja'],
    ['pojemność studni', 'well', { capacity: 100 }, 'niepoprawna-operacja'],
    ['rodzaj studni dla szamba', 'septic', { kind: 'dug' }, 'niepoprawny-wynik'],
    ['okrągłe szambo 2 × 3 m', 'septic', { shape: 'circle' }, 'niepoprawny-wynik'],
    ['wyniesienie podjazdu', 'driveway', { elevation: 100 }, 'niepoprawna-operacja'],
    ['bez atrybutów', 'carport', {}, 'niepoprawna-operacja'],
    ['nieznany atrybut', 'carport', { kolor: 'czerwony' }, 'niepoprawna-operacja'],
  ] as const)('setAttributes: %s → %s', (_, typ, attributes, kod) => {
    const p = zObiektem(typ);
    const w = zastosuj(p, { type: 'setAttributes', id: 'x', attributes }, CZAS);
    expect(!w.ok && w.blad.kod).toBe(kod);
  });

  it('setAttributes z obcym atrybutem — powód z listą atrybutów typu', () => {
    const w = zastosuj(
      zObiektem('well'),
      { type: 'setAttributes', id: 'x', attributes: { capacity: 1 } },
      CZAS,
    );
    expect(!w.ok && w.blad.komunikaty.join('; ')).toMatch(/nie ma atrybutu capacity \(ma: kind\)/);
    const d = zastosuj(
      zObiektem('driveway'),
      { type: 'setAttributes', id: 'x', attributes: { elevation: 1 } },
      CZAS,
    );
    expect(!d.ok && d.blad.komunikaty.join('; ')).toMatch(/nie ma atrybutów/);
  });

  it('resize studni do nie-kwadratu — odrzucony, do kwadratu — przyjęty', () => {
    const p = zObiektem('well', 's');
    const w = zastosuj(p, { type: 'resize', id: 's', size: [1000, 1500] }, CZAS);
    expect(!w.ok && w.blad.kod).toBe('niepoprawny-wynik');
    expect(ok(p, { type: 'resize', id: 's', size: [1500, 1500] }).objects[1]).toMatchObject({
      size: [1500, 1500],
    });
  });
});

describe('zieleń: drzewo i krzew (E3-03, ADR-023)', () => {
  const drzewo = (d: number, zmiany: Partial<ObiektTypu<'tree'>> = {}): ObiektTypu<'tree'> => ({
    ...obiektDomyslny('tree', 'd', [1000, 2000]),
    size: [d, d],
    ...zmiany,
  });

  it('kategoria, nazwy, atrybuty i wartości domyślne; kolejność palety: po studni, przed ogrodzeniem', () => {
    expect(KATEGORIA.tree).toBe('zielen');
    expect(KATEGORIA.shrub).toBe('zielen');
    expect(NAZWA_TYPU.tree).toBe('drzewo');
    expect(NAZWA_TYPU.shrub).toBe('krzew');
    expect(ATRYBUTY_TYPU.tree).toEqual(['kind']);
    expect(ATRYBUTY_TYPU.shrub).toBeUndefined();
    expect(TYPY_OBIEKTOW.slice(-5)).toEqual(['well', 'tree', 'shrub', 'fence', 'partition']);
    expect(obiektDomyslny('tree', 'd')).toMatchObject({
      size: [4000, 4000],
      height: 6000,
      kind: 'deciduous',
      rot: 0,
    });
    expect(obiektDomyslny('shrub', 'k')).toMatchObject({ size: [1500, 1500], height: 1500 });
    expect(czyOkragly(obiektDomyslny('tree', 'd'))).toBe(true);
    expect(czyOkragly(obiektDomyslny('shrub', 'k'))).toBe(true);
  });

  it('korona jest kołem: pole π r², nie wlicza się do zabudowy', () => {
    const d = obiektDomyslny('tree', 'd');
    expect(poleRzutu(d)).toBeCloseTo(Math.PI * 2000 * 2000, 6);
    expect(powierzchniaZabudowyObiektu(d)).toBe(0);
    expect(powierzchniaZabudowyObiektu(obiektDomyslny('shrub', 'k'))).toBe(0);
    const p = ok(zObiektem('tree', 'd'), {
      type: 'addObject',
      object: obiektDomyslny('shrub', 'k', [5000, 30_000]),
    });
    expect(powierzchniaZabudowy(p)).toBe(powierzchniaZabudowy(projektDemo()));
  });

  it.each([
    [
      'drzewo z nierównymi bokami',
      { ...obiektDomyslny('tree', 'd'), size: [4000, 4100] },
      /średnica/,
    ],
    [
      'krzew z nierównymi bokami',
      { ...obiektDomyslny('shrub', 'k'), size: [1500, 1400] },
      /średnica/,
    ],
    ['drzewo wyższe niż 60 m', { ...obiektDomyslny('tree', 'd'), height: 60_001 }, /height/],
    ['krzew wyższy niż 10 m', { ...obiektDomyslny('shrub', 'k'), height: 10_001 }, /height/],
    ['drzewo o wysokości 0', { ...obiektDomyslny('tree', 'd'), height: 0 }, /height/],
    ['drzewo o wysokości ułamkowej', { ...obiektDomyslny('tree', 'd'), height: 6000.5 }, /height/],
    ['nieznany rodzaj drzewa', { ...obiektDomyslny('tree', 'd'), kind: 'palm' }, /kind/],
    ['krzew z rodzajem', { ...obiektDomyslny('shrub', 'k'), kind: 'deciduous' }, /kind/],
    ['drzewo bez rodzaju', { ...obiektDomyslny('tree', 'd'), kind: undefined }, /kind/],
  ])('%s — odrzucone', (_, o, komunikat) => {
    expect(bledy(o).join('; ')).toMatch(komunikat);
  });

  it('wartości graniczne wysokości przyjęte: drzewo 1 i 60 000, krzew 1 i 10 000; iglaste', () => {
    for (const height of [1, 60_000]) expect(bledy(drzewo(4000, { height }))).toEqual([]);
    for (const height of [1, 10_000]) {
      expect(bledy({ ...obiektDomyslny('shrub', 'k'), height })).toEqual([]);
    }
    expect(bledy(drzewo(4000, { kind: 'conifer' }))).toEqual([]);
  });

  it('pień: 1/10 korony w granicach 100…400 mm, nie więcej niż pół korony; środek = środek korony', () => {
    expect(srednicaPnia(drzewo(4000))).toBe(400);
    expect(srednicaPnia(drzewo(10_000))).toBe(400);
    expect(srednicaPnia(drzewo(2500))).toBe(250);
    expect(srednicaPnia(drzewo(2504))).toBe(250);
    expect(srednicaPnia(drzewo(2505))).toBe(251);
    expect(srednicaPnia(drzewo(1000))).toBe(100);
    expect(srednicaPnia(drzewo(200))).toBe(100);
    expect(srednicaPnia(drzewo(150))).toBe(75);
    const o = drzewo(3000, { rot: 3000 });
    expect(pienDrzewa(o)).toEqual({ srodek: srodekObiektu(o), srednica: 300 });
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 100_000 }), (d) => {
        const s = srednicaPnia(drzewo(d));
        expect(s).toBeGreaterThan(0);
        expect(s).toBeLessThanOrEqual(Math.min(400, d / 2));
      }),
    );
  });

  it('operacje: setHeight, resize do koła, setAttributes kind; atrybuty krzewu i obce — odrzucone', () => {
    let p = zObiektem('tree');
    p = ok(p, { type: 'setHeight', id: 'x', height: 12_000 });
    p = ok(p, { type: 'resize', id: 'x', size: [6000, 6000] });
    p = ok(p, { type: 'setAttributes', id: 'x', attributes: { kind: 'conifer' } });
    expect(p.objects.at(-1)).toMatchObject({ height: 12_000, size: [6000, 6000], kind: 'conifer' });
    const kod = (pr: Projekt, op: unknown) => {
      const w = zastosuj(pr, op, CZAS);
      return !w.ok && w.blad.kod;
    };
    expect(kod(p, { type: 'resize', id: 'x', size: [6000, 5000] })).toBe('niepoprawny-wynik');
    expect(kod(p, { type: 'setHeight', id: 'x', height: 60_001 })).toBe('niepoprawny-wynik');
    expect(kod(p, { type: 'setAttributes', id: 'x', attributes: { kind: 'dug' } })).toBe(
      'niepoprawny-wynik',
    );
    const k = zObiektem('shrub');
    expect(kod(k, { type: 'setHeight', id: 'x', height: 10_001 })).toBe('niepoprawny-wynik');
    expect(kod(k, { type: 'setAttributes', id: 'x', attributes: { kind: 'conifer' } })).toBe(
      'niepoprawna-operacja',
    );
    // Rozszerzony enum `kind` nie otwiera rodzajów drzewa dla szamba i studni.
    expect(
      kod(zObiektem('septic'), { type: 'setAttributes', id: 'x', attributes: { kind: 'conifer' } }),
    ).toBe('niepoprawny-wynik');
    expect(
      kod(zObiektem('well'), { type: 'setAttributes', id: 'x', attributes: { kind: 'deciduous' } }),
    ).toBe('niepoprawny-wynik');
  });
});

describe('rzut, pole i zabudowa budynku „L” (E2-11, ADR-020)', () => {
  const domL = (rot: number) => ({
    ...(obiektDomyslny('house', 'dom-1', [2000, 3000]) as ObiektProstokatny & { type: 'house' }),
    rot,
    size: [12_000, 10_000] as [number, number],
    outline: obrysL(12_000, 10_000, 5000, 4000),
    roof: { type: 'flat' as const, pitch: 0, overhang: 0, windows: [] },
  });

  it('rzut = obrys w układzie działki (rot 0 i 9000), środek obwiedni bez zmian', () => {
    expect(rzutObiektu(domL(0))).toEqual([
      [2000, 3000],
      [14_000, 3000],
      [14_000, 9000],
      [9000, 9000],
      [9000, 13_000],
      [2000, 13_000],
    ]);
    expect(rzutObiektu(domL(9000))).toEqual([
      [2000, 3000],
      [2000, 15_000],
      [-4000, 15_000],
      [-4000, 10_000],
      [-8000, 10_000],
      [-8000, 3000],
    ]);
    expect(srodekObiektu(domL(0))).toEqual([8000, 8000]);
  });

  it('pole i powierzchnia zabudowy: 120 − 20 = 100 m²', () => {
    expect(poleRzutu(domL(0))).toBe(100_000_000);
    expect(powierzchniaZabudowyObiektu(domL(3000))).toBe(100_000_000);
    const p: Projekt = { ...projektDemo(), objects: [domL(0)] };
    expect(powierzchniaZabudowy(p)).toBe(100_000_000);
  });
});
