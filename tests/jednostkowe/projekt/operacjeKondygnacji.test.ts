import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { obiektDomyslny } from '@/projekt/domyslne';
import { cofnij, nowaHistoria, ponow, wykonaj } from '@/projekt/historia';
import {
  kondygnacjaSciany,
  poziomKondygnacji,
  poziomyKondygnacji,
  zgodnoscWysokosci,
} from '@/projekt/kondygnacje';
import { zastosuj } from '@/projekt/operacje';
import { operacjaDodajOtwor, wolneMiejsce } from '@/projekt/otwory';
import { operacjaWklej } from '@/projekt/schowek';
import type { Dom, Obiekt, Projekt } from '@/projekt/schemat';
import { wczytajTekst } from '@/zapis/plik';

const CZAS = new Date('2026-11-03T12:00:00.000Z');
const KATALOG = new URL('../../wzorcowe/', import.meta.url);

function wzorzec(): Projekt {
  const w = wczytajTekst(readFileSync(new URL('dom-3-kondygnacje.planer.json', KATALOG), 'utf8'));
  if (!w.ok) throw new Error('wzorzec');
  return w.wartosc.projekt;
}
const oczekiwane = JSON.parse(
  readFileSync(new URL('dom-3-kondygnacje.oczekiwane.json', KATALOG), 'utf8'),
) as { poziomyKondygnacjiMm: Record<string, number>; sumaKondygnacjiNadziemnychMm: number };

const dom = (p: Projekt, id = 'dom-1'): Dom => {
  const d = p.objects.find((o) => o.id === id);
  if (d?.type !== 'house') throw new Error(`brak domu ${id}`);
  return d;
};

/**
 * Wykonanie, cofnięcie i ponowienie: cofnij przywraca projekt identyczny (`toEqual`),
 * ponów — stan po operacji.
 */
function wykonajICofnij(p: Projekt, op: unknown): Projekt {
  const w = wykonaj(nowaHistoria(p), op, CZAS);
  if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
  const cofniety = cofnij(w.wartosc);
  expect(cofniety.projekt).toEqual(p);
  expect(ponow(cofniety).projekt).toEqual(w.wartosc.projekt);
  return w.wartosc.projekt;
}

const odrzuc = (p: Projekt, op: unknown) => {
  const w = zastosuj(p, op, CZAS);
  if (w.ok) throw new Error('operacja przyjęta');
  return w.blad;
};

const pietro = {
  id: 'dom-1-pietro-2',
  name: 'Piętro 2',
  kind: 'upper' as const,
  height: 2500,
  slab: 200,
};

describe('kondygnacje — poziomy wzorca 3-kondygnacyjnego (ręcznie, ADR-039)', () => {
  it('piwnica −2650, parter 0, piętro 3000; suma nadziemnych = height domu 5880', () => {
    const d = dom(wzorzec());
    expect(Object.fromEntries(d.floors.map((f) => [f.id, poziomKondygnacji(d, f.id)]))).toEqual(
      oczekiwane.poziomyKondygnacjiMm,
    );
    expect(poziomyKondygnacji(d.floors)).toEqual([-2650, 0, 3000]);
    expect(poziomKondygnacji(d, 'nie-ma')).toBeNull();
    expect(zgodnoscWysokosci(d)).toEqual({
      zgodna: true,
      sumaKondygnacji: oczekiwane.sumaKondygnacjiNadziemnychMm,
      wysokoscScian: 5880,
    });
    expect(zgodnoscWysokosci({ ...d, height: 6000 }).zgodna).toBe(false);
  });

  it('kondygnacjaSciany: zapisany floor, inaczej parter domu z pierwszym punktem, poza domem null', () => {
    const p = wzorzec();
    const sc = p.objects.find((o) => o.id === 'sciana-1');
    if (sc?.type !== 'partition') throw new Error('sciana');
    expect(kondygnacjaSciany(sc, p.objects)).toBe('dom-1-pietro');
    const { floor: _f, ...bez } = sc;
    expect(kondygnacjaSciany(bez, p.objects)).toBe('dom-1-parter');
    // Punkt na obrysie domu też należy do domu.
    expect(kondygnacjaSciany({ points: [[5000, 12_000]] }, p.objects)).toBe('dom-1-parter');
    expect(kondygnacjaSciany({ points: [[1000, 1000]] }, p.objects)).toBeNull();
    expect(kondygnacjaSciany({ points: [] }, p.objects)).toBeNull();
    // Dom obrócony o 90° wokół pos: rzut x 2000…5000, y 1000…9000 (dla 8 × 3 m).
    const obrocony = {
      ...obiektDomyslny('house', 'd'),
      pos: [5000, 1000],
      rot: 9000,
      size: [8000, 3000],
    };
    expect(kondygnacjaSciany({ points: [[4000, 5000]] }, [obrocony as Obiekt])).toBe('d-parter');
    expect(kondygnacjaSciany({ points: [[6000, 5000]] }, [obrocony as Obiekt])).toBeNull();
  });
});

describe('setFloor (ADR-039)', () => {
  it('dodanie: miejsce według rodzaju (piętro nad piętrami, piwnica na dole, poddasze na górze) albo index', () => {
    const p = wykonajICofnij(wzorzec(), { type: 'setFloor', objectId: 'dom-1', floor: pietro });
    expect(dom(p).floors.map((f) => f.id)).toEqual([
      'dom-1-piwnica',
      'dom-1-parter',
      'dom-1-pietro',
      'dom-1-pietro-2',
    ]);
    expect(dom(p).floors[3]).toEqual({ ...pietro, rooms: [], stairs: [], furniture: [] });
    const zPiwnica = wykonajICofnij(wzorzec(), {
      type: 'setFloor',
      objectId: 'dom-1',
      floor: { ...pietro, id: 'dom-1-piwnica-2', kind: 'basement' },
    });
    expect(dom(zPiwnica).floors[0]?.id).toBe('dom-1-piwnica-2');
    const zPoddaszem = wykonajICofnij(wzorzec(), {
      type: 'setFloor',
      objectId: 'dom-1',
      floor: { ...pietro, id: 'dom-1-poddasze', kind: 'attic' },
    });
    const zPietrem = wykonajICofnij(zPoddaszem, {
      type: 'setFloor',
      objectId: 'dom-1',
      floor: pietro,
    });
    expect(dom(zPietrem).floors.map((f) => f.kind)).toEqual([
      'basement',
      'ground',
      'upper',
      'upper',
      'attic',
    ]);
    const zIndeksem = wykonajICofnij(wzorzec(), {
      type: 'setFloor',
      objectId: 'dom-1',
      floor: { ...pietro, id: 'dom-1-piwnica-2', kind: 'basement' },
      index: 1,
    });
    expect(dom(zIndeksem).floors.map((f) => f.id)[1]).toBe('dom-1-piwnica-2');
  });

  it('zastąpienie: pomieszczenia i schody zostają, dane kondygnacji zmienione', () => {
    const p = wykonajICofnij(wzorzec(), {
      type: 'setFloor',
      objectId: 'dom-1',
      floor: { id: 'dom-1-parter', name: 'Parter wysoki', kind: 'ground', height: 2800, slab: 200 },
    });
    const parter = dom(p).floors[1];
    expect(parter).toMatchObject({ name: 'Parter wysoki', height: 2800, slab: 200 });
    expect(parter?.rooms).toEqual(dom(wzorzec()).floors[1]?.rooms);
    expect(parter?.stairs).toEqual(dom(wzorzec()).floors[1]?.stairs);
  });

  it('odrzucenia: nie dom, brak obiektu, id kondygnacji innego domu, index przy zastąpieniu, za dużo, zły index, zła kolejność', () => {
    const p = wzorzec();
    const op = (nad: Record<string, unknown>) => ({
      type: 'setFloor',
      objectId: 'dom-1',
      floor: pietro,
      ...nad,
    });
    expect(odrzuc(p, op({ objectId: 'nie-ma' })).kod).toBe('brak-obiektu');
    expect(odrzuc(p, op({ objectId: 'sciana-1' })).komunikaty[0]).toMatch(/nie ma kondygnacji/);
    const zDrugim: Projekt = {
      ...p,
      objects: [
        ...p.objects,
        { ...obiektDomyslny('house', 'dom-2', [0, 25_000]), size: [3000, 3000] },
      ],
    };
    expect(
      odrzuc(zDrugim, op({ objectId: 'dom-2', floor: { ...pietro, id: 'dom-1-pietro' } }))
        .komunikaty,
    ).toEqual(['Kondygnacja „dom-1-pietro” należy do domu „dom-1”']);
    expect(
      odrzuc(p, op({ floor: { ...pietro, id: 'dom-1-pietro' }, index: 0 })).komunikaty,
    ).toEqual(['Miejsce (index) podaje się tylko przy dodaniu kondygnacji']);
    expect(odrzuc(p, op({ index: 4 })).komunikaty).toEqual([
      'Dom ma 3 kondygnacji — nie ma miejsca 4',
    ]);
    expect(odrzuc(p, op({ index: 0 })).kod).toBe('niepoprawny-wynik');
    let pelny = p;
    for (let i = 0; i < 3; i++) {
      pelny = wykonajICofnij(pelny, op({ floor: { ...pietro, id: `p-${i}` } }));
    }
    expect(odrzuc(pelny, op({ floor: { ...pietro, id: 'p-9' } })).komunikaty).toEqual([
      'Dom może mieć najwyżej 6 kondygnacji',
    ]);
    expect(odrzuc(p, op({ floor: { ...pietro, height: 1700 } })).kod).toBe('niepoprawna-operacja');
  });
});

describe('removeFloor (ADR-039)', () => {
  it('kaskada: otwory, schody i pomieszczenia kondygnacji, ściany działowe z floor; cofnij przywraca projekt identyczny', () => {
    const wejscie: Projekt = { ...wzorzec(), procedures: { 'sciana-1': 'exempt' } };
    const p = wykonajICofnij(wejscie, {
      type: 'removeFloor',
      objectId: 'dom-1',
      floorId: 'dom-1-pietro',
    });
    expect(dom(p).floors.map((f) => f.id)).toEqual(['dom-1-piwnica', 'dom-1-parter']);
    expect(dom(p).walls.flatMap((s) => s.openings.map((o) => o.id))).toEqual(['drzwi-1', 'okno-2']);
    expect(p.objects.map((o) => o.id)).toEqual(['dom-1']);
    expect(p.procedures).toBeUndefined();
    // Usunięta najwyższa: schody parteru (teraz najwyższego) nie mają dokąd prowadzić.
    expect(dom(p).floors[1]?.stairs).toEqual([]);
    expect(dom(p).floors[0]?.stairs.map((s) => s.id)).toEqual(['schody-1']);
  });

  it('usunięcie piwnicy: schody piwnicy znikają z nią, wyższe zostają', () => {
    const p = wykonajICofnij(wzorzec(), {
      type: 'removeFloor',
      objectId: 'dom-1',
      floorId: 'dom-1-piwnica',
    });
    expect(dom(p).floors.flatMap((f) => f.stairs.map((s) => s.id))).toEqual(['schody-2']);
    expect(p.objects.map((o) => o.id)).toEqual(['dom-1', 'sciana-1']);
  });

  it('odrzucenia: parter, brak kondygnacji, nie dom', () => {
    const p = wzorzec();
    expect(odrzuc(p, { type: 'removeFloor', objectId: 'dom-1', floorId: 'dom-1-parter' })).toEqual({
      kod: 'niepoprawna-operacja',
      komunikaty: ['Parteru nie można usunąć'],
    });
    expect(odrzuc(p, { type: 'removeFloor', objectId: 'dom-1', floorId: 'x' }).kod).toBe(
      'brak-kondygnacji',
    );
    expect(odrzuc(p, { type: 'removeFloor', objectId: 'sciana-1', floorId: 'x' }).kod).toBe(
      'niepoprawna-operacja',
    );
  });
});

describe('setPartitionFloor (ADR-039)', () => {
  it('przypisanie i powrót do reguły domyślnej; odrzucenia', () => {
    const p = wykonajICofnij(wzorzec(), {
      type: 'setPartitionFloor',
      id: 'sciana-1',
      floor: 'dom-1-parter',
    });
    expect(p.objects[1]).toMatchObject({ floor: 'dom-1-parter' });
    const bez = wykonajICofnij(p, { type: 'setPartitionFloor', id: 'sciana-1', floor: null });
    expect('floor' in (bez.objects[1] ?? {})).toBe(false);
    expect(odrzuc(p, { type: 'setPartitionFloor', id: 'sciana-1', floor: 'x' })).toEqual({
      kod: 'brak-kondygnacji',
      komunikaty: ['Nie ma kondygnacji „x”'],
    });
    expect(odrzuc(p, { type: 'setPartitionFloor', id: 'dom-1', floor: null }).kod).toBe(
      'niepoprawna-operacja',
    );
    expect(odrzuc(p, { type: 'setPartitionFloor', id: 'nie-ma', floor: null }).kod).toBe(
      'brak-obiektu',
    );
  });
});

describe('setStairs / removeStairs (ADR-039)', () => {
  const schody = {
    id: 'schody-3',
    pos: [5000, 5000],
    rot: 9000,
    kind: 'winder',
    width: 1000,
    risers: 15,
    going: 270,
    turn: 'left',
    split: 5,
  };
  it('dodanie, zastąpienie i przeniesienie na inną kondygnację, usunięcie', () => {
    let p = wykonajICofnij(wzorzec(), {
      type: 'setStairs',
      objectId: 'dom-1',
      floorId: 'dom-1-parter',
      stairs: schody,
    });
    expect(dom(p).floors[1]?.stairs.map((s) => s.id)).toEqual(['schody-2', 'schody-3']);
    p = wykonajICofnij(p, {
      type: 'setStairs',
      objectId: 'dom-1',
      floorId: 'dom-1-piwnica',
      stairs: { ...schody, id: 'schody-2', kind: 'straight', turn: undefined, split: undefined },
    });
    expect(dom(p).floors.map((f) => f.stairs.map((s) => s.id))).toEqual([
      ['schody-1', 'schody-2'],
      ['schody-3'],
      [],
    ]);
    p = wykonajICofnij(p, { type: 'removeStairs', objectId: 'dom-1', stairsId: 'schody-3' });
    expect(dom(p).floors[1]?.stairs).toEqual([]);
  });

  it('odrzucenia: na najwyższej, brak kondygnacji, brak schodów, id zajęte przez otwór', () => {
    const p = wzorzec();
    const op = (floorId: string, nad = {}) => ({
      type: 'setStairs',
      objectId: 'dom-1',
      floorId,
      stairs: { ...schody, ...nad },
    });
    expect(odrzuc(p, op('dom-1-pietro')).komunikaty).toEqual([
      'objects[0].floors[2].stairs: Schody na najwyższej kondygnacji nie mają dokąd prowadzić',
    ]);
    expect(odrzuc(p, op('x')).kod).toBe('brak-kondygnacji');
    expect(odrzuc(p, op('dom-1-parter', { id: 'okno-1' })).kod).toBe('niepoprawny-wynik');
    expect(odrzuc(p, { type: 'removeStairs', objectId: 'dom-1', stairsId: 'x' }).kod).toBe(
      'brak-schodow',
    );
    expect(odrzuc(p, op('dom-1-parter', { split: 15 })).kod).toBe('niepoprawna-operacja');
  });
});

describe('setRoom / removeRoom (ADR-039)', () => {
  const pokoj = { id: 'pokoj-2', at: [2000, 8000], name: 'Sypialnia', use: 'bedroom' };
  it('dodanie, zastąpienie (także na innej kondygnacji), usunięcie', () => {
    let p = wykonajICofnij(wzorzec(), {
      type: 'setRoom',
      objectId: 'dom-1',
      floorId: 'dom-1-pietro',
      room: pokoj,
    });
    expect(dom(p).floors[2]?.rooms).toEqual([pokoj]);
    p = wykonajICofnij(p, {
      type: 'setRoom',
      objectId: 'dom-1',
      floorId: 'dom-1-parter',
      room: { ...pokoj, name: 'Gabinet', use: 'office' },
    });
    expect(dom(p).floors.map((f) => f.rooms.map((r) => r.name))).toEqual([
      [],
      ['Salon', 'Gabinet'],
      [],
    ]);
    p = wykonajICofnij(p, { type: 'removeRoom', objectId: 'dom-1', roomId: 'pokoj-1' });
    expect(dom(p).floors[1]?.rooms.map((r) => r.id)).toEqual(['pokoj-2']);
  });

  it('odrzucenia: brak kondygnacji, brak pomieszczenia, zła funkcja', () => {
    const p = wzorzec();
    expect(odrzuc(p, { type: 'setRoom', objectId: 'dom-1', floorId: 'x', room: pokoj }).kod).toBe(
      'brak-kondygnacji',
    );
    expect(odrzuc(p, { type: 'removeRoom', objectId: 'dom-1', roomId: 'x' }).kod).toBe(
      'brak-pomieszczenia',
    );
    expect(
      odrzuc(p, {
        type: 'setRoom',
        objectId: 'dom-1',
        floorId: 'dom-1-parter',
        room: { ...pokoj, use: 'salon' },
      }).kod,
    ).toBe('niepoprawna-operacja');
  });
});

describe('setOpening, setDoor, setAttributes na schemacie 13 (ADR-039)', () => {
  it('setOpening z kondygnacją i skrzydłem; ten sam odcinek na innej kondygnacji nie nachodzi', () => {
    const okno = {
      id: 'okno-3',
      kind: 'window',
      at: 4000,
      width: 1000,
      height: 1200,
      sill: 900,
      floor: 'dom-1-piwnica',
    };
    // drzwi-1 (parter) i okno-1 (piętro) zajmują 4000…5000+ na ścianie 0.
    const p = wykonajICofnij(wzorzec(), {
      type: 'setOpening',
      objectId: 'dom-1',
      side: 0,
      opening: okno,
    });
    expect(dom(p).walls[0]?.openings.map((o) => o.id)).toEqual(['drzwi-1', 'okno-1', 'okno-3']);
    const drzwi = { ...dom(p).walls[0]?.openings[0], hinge: 'end', swing: 'out' };
    const z = wykonajICofnij(p, { type: 'setOpening', objectId: 'dom-1', side: 0, opening: drzwi });
    expect(dom(z).walls[0]?.openings.find((o) => o.id === 'drzwi-1')).toMatchObject({
      hinge: 'end',
      swing: 'out',
    });
    expect(
      odrzuc(p, {
        type: 'setOpening',
        objectId: 'dom-1',
        side: 0,
        opening: { ...okno, id: 'okno-4', floor: 'dom-1-parter' },
      }).komunikaty.join('; '),
    ).toMatch(/nachodzą na siebie/);
  });

  it('setDoor ze skrzydłem; bez kierunku — odrzucone', () => {
    const p = wykonajICofnij(wzorzec(), {
      type: 'setDoor',
      objectId: 'sciana-1',
      door: { id: 'drzwi-w2', at: 6000, width: 800, hinge: 'start', swing: 'right' },
    });
    expect(p.objects[1]).toMatchObject({
      doors: [{ id: 'drzwi-w1' }, { id: 'drzwi-w2', hinge: 'start' }],
    });
    expect(
      odrzuc(p, {
        type: 'setDoor',
        objectId: 'sciana-1',
        door: { id: 'drzwi-w3', at: 0, width: 800, hinge: 'start' },
      }).kod,
    ).toBe('niepoprawna-operacja');
  });

  it('setAttributes.wallThickness: tylko dom, 100…1000 mm', () => {
    const p = wykonajICofnij(wzorzec(), {
      type: 'setAttributes',
      id: 'dom-1',
      attributes: { wallThickness: 300 },
    });
    expect(dom(p).wallThickness).toBe(300);
    expect(
      odrzuc(p, { type: 'setAttributes', id: 'dom-1', attributes: { wallThickness: 99 } }).kod,
    ).toBe('niepoprawny-wynik');
    expect(
      odrzuc(p, { type: 'setAttributes', id: 'sciana-1', attributes: { wallThickness: 300 } }).kod,
    ).toBe('niepoprawna-operacja');
    expect(
      odrzuc(p, { type: 'setAttributes', id: 'dom-1', attributes: { thickness: 300 } }).kod,
    ).toBe('niepoprawna-operacja');
  });

  it('setOutline przenosi otwory z zachowaniem kondygnacji', () => {
    const p = wykonajICofnij(wzorzec(), {
      type: 'setOutline',
      id: 'dom-1',
      outline: [
        [0, 0],
        [10_000, 0],
        [10_000, 6000],
        [6000, 6000],
        [6000, 10_000],
        [0, 10_000],
      ],
    });
    expect(
      Object.fromEntries(dom(p).walls.flatMap((s) => s.openings.map((o) => [o.id, o.floor]))),
    ).toEqual({ 'drzwi-1': 'dom-1-parter', 'okno-1': 'dom-1-pietro', 'okno-2': 'dom-1-piwnica' });
  });
});

describe('otwory i schowek na kondygnacjach (ADR-039)', () => {
  it('wolneMiejsce i operacjaDodajOtwor liczą otwory tylko z kondygnacji; wysokość od jej posadzki', () => {
    const d = dom(wzorzec());
    // Ściana 0: drzwi-1 parter 4000…5000, okno-1 piętro 4000…5200.
    expect(wolneMiejsce(d, 0, 1000, 4500, undefined, 'dom-1-piwnica')).toBe(4000);
    expect(wolneMiejsce(d, 0, 1000, 4500)).toBeNull();
    expect(wolneMiejsce(d, 0, 1000, 4500, undefined, 'dom-1-pietro')).toBeNull();
    const op = operacjaDodajOtwor(d, 0, 'window', 4500, 'dom-1-piwnica');
    expect(op.ok && op.wartosc.type === 'setOpening' && op.wartosc.opening).toMatchObject({
      at: 3900,
      floor: 'dom-1-piwnica',
    });
    // Drzwi 2100 mm na piętrze: 3000 + 0 + 2100 ≤ 5880; przy ścianach 5000 — za nisko.
    expect(operacjaDodajOtwor(d, 1, 'door', undefined, 'dom-1-pietro').ok).toBe(true);
    expect(
      operacjaDodajOtwor({ ...d, height: 5000 }, 1, 'door', undefined, 'dom-1-pietro').ok,
    ).toBe(false);
    expect(operacjaDodajOtwor(d, 1, 'door', undefined, 'x')).toEqual({
      ok: false,
      blad: 'Dom nie ma kondygnacji „x”',
    });
  });

  it('wklejenie domu z trzema kondygnacjami i ścianą piętra: bez powtórzonych id', () => {
    const p = wzorzec();
    const w = operacjaWklej(p.objects, p.objects);
    if (!w) throw new Error('wklej');
    const po = wykonajICofnij(p, w.op);
    const kopia = dom(po, 'dom-2');
    expect(kopia.floors.map((f) => f.id)).toEqual([
      'dom-2-piwnica',
      'dom-2-parter',
      'dom-2-pietro',
    ]);
    expect(po.objects.find((o) => o.id === 'sciana-2')).toMatchObject({ floor: 'dom-2-pietro' });
    const wszystkie = po.objects.flatMap((o) =>
      o.type === 'house' ? o.floors.map((f) => f.id) : [],
    );
    expect(new Set(wszystkie).size).toBe(wszystkie.length);
  });
});

describe('własność: cofnij/ponów odwraca każdą nową operację (ADR-039)', () => {
  const idKondygnacji = fc.constantFrom(
    'dom-1-piwnica',
    'dom-1-parter',
    'dom-1-pietro',
    'k-1',
    'k-2',
    'x',
  );
  const kondygnacja = fc.record({
    id: idKondygnacji,
    name: fc.constantFrom('A', 'Piętro', 'Poddasze'),
    kind: fc.constantFrom('basement', 'ground', 'upper', 'attic'),
    height: fc.integer({ min: 1800, max: 3200 }),
    slab: fc.integer({ min: 0, max: 400 }),
  });
  const schody = fc.record({
    id: fc.constantFrom('schody-1', 'schody-2', 's-9'),
    pos: fc.tuple(fc.integer({ min: 0, max: 9000 }), fc.integer({ min: 0, max: 9000 })),
    rot: fc.integer({ min: 0, max: 35_999 }),
    kind: fc.constant('straight'),
    width: fc.integer({ min: 600, max: 2000 }),
    risers: fc.integer({ min: 2, max: 30 }),
    going: fc.integer({ min: 150, max: 400 }),
  });
  const operacja = fc.oneof(
    fc.record({
      type: fc.constant('setFloor'),
      objectId: fc.constant('dom-1'),
      floor: kondygnacja,
    }),
    fc.record({
      type: fc.constant('removeFloor'),
      objectId: fc.constant('dom-1'),
      floorId: idKondygnacji,
    }),
    fc.record({
      type: fc.constant('setPartitionFloor'),
      id: fc.constant('sciana-1'),
      floor: fc.option(idKondygnacji, { nil: null }),
    }),
    fc.record({
      type: fc.constant('setStairs'),
      objectId: fc.constant('dom-1'),
      floorId: idKondygnacji,
      stairs: schody,
    }),
    fc.record({
      type: fc.constant('removeStairs'),
      objectId: fc.constant('dom-1'),
      stairsId: fc.constantFrom('schody-1', 'schody-2', 's-9'),
    }),
    fc.record({
      type: fc.constant('setRoom'),
      objectId: fc.constant('dom-1'),
      floorId: idKondygnacji,
      room: fc.record({
        id: fc.constantFrom('pokoj-1', 'pokoj-2'),
        at: fc.tuple(fc.integer({ min: 0, max: 9000 }), fc.integer({ min: 0, max: 9000 })),
      }),
    }),
    fc.record({
      type: fc.constant('removeRoom'),
      objectId: fc.constant('dom-1'),
      roomId: fc.constantFrom('pokoj-1', 'pokoj-2'),
    }),
    fc.record({
      type: fc.constant('setAttributes'),
      id: fc.constant('dom-1'),
      attributes: fc.record({ wallThickness: fc.integer({ min: 50, max: 1100 }) }),
    }),
  );

  it('dowolny ciąg operacji: każda udana — cofnij daje stan sprzed, ponów stan po; odrzucona nic nie zmienia', () => {
    fc.assert(
      fc.property(fc.array(operacja, { minLength: 1, maxLength: 8 }), (ops) => {
        let stan = nowaHistoria(wzorzec());
        for (const op of ops) {
          const przed = stan.projekt;
          const w = wykonaj(stan, op, CZAS);
          if (!w.ok) {
            expect(stan.projekt).toBe(przed);
            continue;
          }
          const cofniety = cofnij(w.wartosc);
          expect(cofniety.projekt).toEqual(przed);
          expect(ponow(cofniety).projekt).toEqual(w.wartosc.projekt);
          stan = w.wartosc;
        }
        // Cofnięcie wszystkiego wraca do wzorca.
        while (stan.cofnij.length > 0) stan = cofnij(stan);
        expect(stan.projekt).toEqual(wzorzec());
      }),
      { numRuns: 150 },
    );
  });
});

// Projekt demo też musi przyjąć nowe operacje (dom parterowy po migracji).
it('dom parterowy z demo: dodaj piętro + setHeight w batch — jedno cofnij', () => {
  const p = projektDemo();
  const w = wykonaj(
    nowaHistoria(p),
    {
      type: 'batch',
      ops: [
        {
          type: 'setFloor',
          objectId: 'dom-1',
          floor: { id: 'dom-1-pietro', name: 'Piętro', kind: 'upper', height: 2600, slab: 0 },
        },
        { type: 'setHeight', id: 'dom-1', height: 5600 },
      ],
    },
    CZAS,
  );
  if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
  expect(zgodnoscWysokosci(dom(w.wartosc.projekt)).zgodna).toBe(true);
  expect(cofnij(w.wartosc).projekt).toEqual(p);
});
