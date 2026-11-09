import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import { cofnij, nowaHistoria, ponow, wykonaj } from '@/projekt/historia';
import {
  idElementowDomu,
  kondygnacjaMebla,
  noweIdMebla,
  normalizujKat,
  obrocWokolSrodka,
  obrysMebla,
  obrysMeblaNaDzialce,
  punktMebla,
  srodekMebla,
} from '@/projekt/meble';
import { zastosuj } from '@/projekt/operacje';
import { operacjaWklej } from '@/projekt/schowek';
import { MAKS_MEBLI_KONDYGNACJI, type Dom, type Mebel, type Projekt } from '@/projekt/schemat';
import { wczytajTekst } from '@/zapis/plik';

// E15-01b (ADR-040): geometria mebla i operacje setFurniture, removeFurniture, setInteriorStyle.

const CZAS = new Date('2026-11-09T12:00:00.000Z');
const PIWNICA = 'dom-1-piwnica';
const PARTER = 'dom-1-parter';
const PIETRO = 'dom-1-pietro';

/** Wzorzec domu z 3 kondygnacjami (v14) + garaż (do odrzucenia stylu). */
function wzorzec(): Projekt {
  const w = wczytajTekst(
    readFileSync(new URL('../../wzorcowe/dom-3-kondygnacje.planer.json', import.meta.url), 'utf8'),
  );
  if (!w.ok) throw new Error('wzorzec');
  const garaz = {
    id: 'garaz-1',
    type: 'garage' as const,
    pos: [20_000, 2000] as [number, number],
    rot: 0,
    size: [3000, 6000] as [number, number],
    height: 2500,
    roof: { type: 'flat' as const, pitch: 0, overhang: 0, windows: [] },
    walls: [],
  };
  return { ...w.wartosc.projekt, objects: [...w.wartosc.projekt.objects, garaz] };
}

const dom = (p: Projekt, id = 'dom-1'): Dom => {
  const d = p.objects.find((o) => o.id === id);
  if (d?.type !== 'house') throw new Error(`brak domu ${id}`);
  return d;
};

const mebel = (nad: Partial<Mebel> = {}): Mebel => ({
  id: 'mebel-1',
  catalogId: 'szafka-dolna-600',
  pos: [1000, 2000],
  rot: 0,
  size: [1200, 600, 850],
  ...nad,
});

/** Wykonanie + cofnij (stan sprzed, `toEqual`) + ponów (stan po). */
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

const ustaw = (floorId: string, m: Mebel, objectId = 'dom-1') => ({
  type: 'setFurniture',
  objectId,
  floorId,
  furniture: m,
});

const blisko = (a: readonly Punkt[], b: readonly Punkt[]) => {
  expect(a).toHaveLength(b.length);
  a.forEach((p, i) => {
    // ±0,5 mm (toBeCloseTo z 0 miejsc po przecinku: |różnica| < 0,5).
    expect(p[0]).toBeCloseTo((b[i] as Punkt)[0], 0);
    expect(p[1]).toBeCloseTo((b[i] as Punkt)[1], 0);
  });
};

describe('geometria mebla (ADR-040)', () => {
  it('obrys 1200 × 600 przy rot 0, 9000 i 4500 = narożniki policzone ręcznie (±0,5 mm)', () => {
    expect(obrysMebla(mebel())).toEqual([
      [1000, 2000],
      [2200, 2000],
      [2200, 2600],
      [1000, 2600],
    ]);
    expect(obrysMebla(mebel({ rot: 9000 }))).toEqual([
      [1000, 2000],
      [1000, 3200],
      [400, 3200],
      [400, 2000],
    ]);
    // cos 45° = sin 45° = 0,70711: (1200, 0) → (848,53; 848,53), (1200, 600) → (424,26; 1272,79),
    // (0, 600) → (−424,26; 424,26).
    blisko(obrysMebla(mebel({ rot: 4500 })), [
      [1000, 2000],
      [1848.53, 2848.53],
      [1424.26, 3272.79],
      [575.74, 2424.26],
    ]);
  });

  it('odbicie nie zmienia obrysu, odbija punkty bryły względem x = szerokość / 2', () => {
    expect(obrysMebla(mebel({ mirror: true }))).toEqual(obrysMebla(mebel()));
    expect(punktMebla(mebel(), [0, 0])).toEqual([1000, 2000]);
    expect(punktMebla(mebel({ mirror: true }), [0, 0])).toEqual([2200, 2000]);
    expect(punktMebla(mebel({ mirror: true }), [600, 300])).toEqual([1600, 2300]);
    expect(punktMebla(mebel({ mirror: true, rot: 9000 }), [100, 0])).toEqual([1000, 3100]);
  });

  it('środek rzutu i obrys w układzie działki (dom obrócony o 90°)', () => {
    expect(srodekMebla(mebel())).toEqual([1600, 2300]);
    expect(srodekMebla(mebel({ rot: 18_000, mirror: true }))).toEqual([400, 1700]);
    // Dom w (5000, 10 000) obrócony o 90°: lokalne (x, y) → (5000 − y, 10 000 + x).
    expect(obrysMeblaNaDzialce({ pos: [5000, 10_000], rot: 9000 }, mebel())).toEqual([
      [3000, 11_000],
      [3000, 12_200],
      [2400, 12_200],
      [2400, 11_000],
    ]);
  });

  it('obrót wokół środka: 4 × 90° wraca dokładnie (wymiary parzyste i nieparzyste), środek bez dryfu dla parzystych', () => {
    for (const size of [
      [1200, 600, 850],
      [1201, 601, 850],
      [1201, 600, 850],
      [1200, 601, 850],
    ] as Mebel['size'][]) {
      const start = mebel({ size });
      let m = start;
      for (let k = 1; k <= 4; k++) {
        const przed = srodekMebla(m);
        m = obrocWokolSrodka(m, m.rot + 9000);
        const po = srodekMebla(m);
        expect(Math.hypot(po[0] - przed[0], po[1] - przed[1])).toBeLessThanOrEqual(1);
        if (size[0] % 2 === size[1] % 2) expect(po).toEqual(przed);
        expect(Number.isInteger(m.pos[0]) && Number.isInteger(m.pos[1])).toBe(true);
      }
      expect(m).toEqual(start);
    }
    // 1200 × 600 obrócony o 90° wokół środka (1600, 2300): pos = (1600 + 300, 2300 − 600).
    expect(obrocWokolSrodka(mebel(), 9000).pos).toEqual([1900, 1700]);
  });

  it('własność: dowolny ciąg obrotów o ±90° / 180° — położenie zależy tylko od kąta, dryf ≤ 1 mm na krok', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 50, max: 6000 }),
        fc.integer({ min: 50, max: 6000 }),
        fc.tuple(fc.integer({ min: -9000, max: 9000 }), fc.integer({ min: -9000, max: 9000 })),
        fc.constantFrom(0, 9000, 18_000, 27_000),
        fc.array(fc.constantFrom(9000, -9000, 18_000), { minLength: 1, maxLength: 12 }),
        (w, d, pos, rot, kroki) => {
          let m = mebel({ size: [w, d, 850], pos, rot });
          const wgKata = new Map([[m.rot, m.pos]]);
          for (const k of kroki) {
            const przed = srodekMebla(m);
            m = obrocWokolSrodka(m, m.rot + k);
            const po = srodekMebla(m);
            expect(Math.hypot(po[0] - przed[0], po[1] - przed[1])).toBeLessThanOrEqual(1);
            const byl = wgKata.get(m.rot);
            if (byl) expect(m.pos).toEqual(byl);
            wgKata.set(m.rot, m.pos);
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it('własność: dowolny kąt — dryf środka ≤ 1 mm, kąt w 0…35 999', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 50, max: 6000 }),
        fc.integer({ min: 50, max: 6000 }),
        fc.integer({ min: 0, max: 35_999 }),
        fc.integer({ min: -100_000, max: 100_000 }),
        (w, d, rot, nowy) => {
          const m = mebel({ size: [w, d, 850], rot });
          const po = obrocWokolSrodka(m, nowy);
          const [a, b] = [srodekMebla(m), srodekMebla(po)];
          expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThanOrEqual(1);
          expect(po.rot).toBe(normalizujKat(nowy));
          expect(po.rot).toBeGreaterThanOrEqual(0);
          expect(po.rot).toBeLessThan(36_000);
        },
      ),
      { numRuns: 300 },
    );
    expect(normalizujKat(-9000)).toBe(27_000);
    expect(normalizujKat(36_000)).toBe(0);
  });

  it('noweIdMebla omija wszystkie id elementów domu; kondygnacjaMebla', () => {
    const d = dom(wzorzec());
    const zajete = idElementowDomu(d);
    expect(zajete.has('schody-1')).toBe(true);
    expect(zajete.has('pokoj-1')).toBe(true);
    expect(noweIdMebla(d)).toBe('mebel-1');
    const zMeblami: Dom = {
      ...d,
      roof: { ...d.roof, windows: [{ id: 'mebel-3', pos: [0, 0], size: [500, 500] }] },
      floors: d.floors.map((f, i) =>
        i === 0 ? { ...f, furniture: [mebel(), mebel({ id: 'mebel-2' })] } : f,
      ),
    };
    expect(noweIdMebla(zMeblami)).toBe('mebel-4');
    expect(kondygnacjaMebla(zMeblami, 'mebel-2')?.id).toBe(PIWNICA);
    expect(kondygnacjaMebla(zMeblami, 'x')).toBeUndefined();
  });
});

describe('setFurniture (ADR-040)', () => {
  it('dodaje mebel, zastępuje po id w miejscu listy, cofnij/ponów', () => {
    let p = wykonajICofnij(wzorzec(), ustaw(PARTER, mebel()));
    p = wykonajICofnij(p, ustaw(PARTER, mebel({ id: 'mebel-2', pos: [3000, 2000] })));
    p = wykonajICofnij(
      p,
      ustaw(PARTER, mebel({ pos: [1500, 2500], rot: 9000, color: '#a0522d', mirror: true })),
    );
    const parter = dom(p).floors.find((f) => f.id === PARTER);
    expect(parter?.furniture.map((m) => m.id)).toEqual(['mebel-1', 'mebel-2']);
    expect(parter?.furniture[0]).toEqual(
      mebel({ pos: [1500, 2500], rot: 9000, color: '#a0522d', mirror: true }),
    );
  });

  it('przeniesienie na inną kondygnację to jedna operacja (jedno cofnij)', () => {
    const p = wykonajICofnij(wzorzec(), ustaw(PARTER, mebel()));
    const po = wykonajICofnij(p, ustaw(PIETRO, mebel({ pos: [500, 500] })));
    const d = dom(po);
    expect(d.floors.find((f) => f.id === PARTER)?.furniture).toEqual([]);
    expect(d.floors.find((f) => f.id === PIETRO)?.furniture).toEqual([mebel({ pos: [500, 500] })]);
    expect(po.history.at(-1)?.op.type).toBe('setFurniture');
  });

  it('odrzucenie: nieznany dom, nie-dom, nieznana kondygnacja, kondygnacja innego domu', () => {
    const p = wzorzec();
    expect(odrzuc(p, ustaw(PARTER, mebel(), 'dom-9')).kod).toBe('brak-obiektu');
    expect(odrzuc(p, ustaw(PARTER, mebel(), 'garaz-1')).komunikaty[0]).toMatch(
      /nie ma kondygnacji/,
    );
    expect(odrzuc(p, ustaw('x', mebel())).kod).toBe('brak-kondygnacji');
  });

  it('odrzucenie: id zajęte przez inny element domu, zły rozmiar, ułamek mm — projekt bez zmian', () => {
    const p = wzorzec();
    expect(odrzuc(p, ustaw(PARTER, mebel({ id: 'schody-1' }))).kod).toBe('niepoprawny-wynik');
    expect(odrzuc(p, ustaw(PARTER, mebel({ id: 'pokoj-1' }))).kod).toBe('niepoprawny-wynik');
    expect(odrzuc(p, ustaw(PARTER, mebel({ size: [49, 600, 850] }))).kod).toBe(
      'niepoprawna-operacja',
    );
    expect(odrzuc(p, ustaw(PARTER, mebel({ pos: [0.5, 0] }))).kod).toBe('niepoprawna-operacja');
    expect(odrzuc(p, ustaw(PARTER, mebel({ rot: 36_000 }))).kod).toBe('niepoprawna-operacja');
    expect(p).toEqual(wzorzec());
  });

  it(`limit ${MAKS_MEBLI_KONDYGNACJI} na kondygnację: 150. przyjęty, 151. odrzucony; zastąpienie i inna kondygnacja — tak`, () => {
    const ops = Array.from({ length: MAKS_MEBLI_KONDYGNACJI }, (_, i) =>
      ustaw(PARTER, mebel({ id: `m-${i + 1}` })),
    );
    const w = zastosuj(wzorzec(), { type: 'batch', ops }, CZAS);
    if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
    const p = w.wartosc.projekt;
    const b = odrzuc(p, ustaw(PARTER, mebel({ id: 'm-151' })));
    expect(b.kod).toBe('niepoprawna-operacja');
    expect(b.komunikaty[0]).toMatch(/150 mebli/);
    // Zastąpienie istniejącego nie zwiększa liczby.
    expect(zastosuj(p, ustaw(PARTER, mebel({ id: 'm-1', pos: [0, 0] })), CZAS).ok).toBe(true);
    expect(zastosuj(p, ustaw(PIETRO, mebel({ id: 'm-151' })), CZAS).ok).toBe(true);
    // Przeniesienie z piętra na pełny parter — odrzucone.
    const zPietra = zastosuj(p, ustaw(PIETRO, mebel({ id: 'm-151' })), CZAS);
    if (!zPietra.ok) throw new Error('piętro');
    expect(odrzuc(zPietra.wartosc.projekt, ustaw(PARTER, mebel({ id: 'm-151' }))).kod).toBe(
      'niepoprawna-operacja',
    );
    // W batch: 151. odrzucony z numerem operacji.
    const zaDuzo = odrzuc(wzorzec(), {
      type: 'batch',
      ops: [...ops, ustaw(PARTER, mebel({ id: 'm-151' }))],
    });
    expect(zaDuzo.komunikaty[0]).toMatch(/^Operacja 151:/);
  });

  it('mebel poza obrysem domu jest przyjęty (to ostrzeżenie, nie błąd)', () => {
    const p = wykonajICofnij(wzorzec(), ustaw(PARTER, mebel({ pos: [-5000, 50_000] })));
    expect(dom(p).floors.find((f) => f.id === PARTER)?.furniture).toHaveLength(1);
  });
});

describe('removeFurniture i setInteriorStyle (ADR-040)', () => {
  it('removeFurniture: usuwa z dowolnej kondygnacji; cofnij przywraca; nieznany mebel — błąd', () => {
    let p = wykonajICofnij(wzorzec(), ustaw(PIETRO, mebel()));
    p = wykonajICofnij(p, ustaw(PIETRO, mebel({ id: 'mebel-2' })));
    p = wykonajICofnij(p, { type: 'removeFurniture', objectId: 'dom-1', furnitureId: 'mebel-1' });
    expect(
      dom(p)
        .floors.find((f) => f.id === PIETRO)
        ?.furniture.map((m) => m.id),
    ).toEqual(['mebel-2']);
    expect(
      odrzuc(p, { type: 'removeFurniture', objectId: 'dom-1', furnitureId: 'mebel-1' }).kod,
    ).toBe('brak-mebla');
    expect(
      odrzuc(p, { type: 'removeFurniture', objectId: 'dom-9', furnitureId: 'mebel-2' }).kod,
    ).toBe('brak-obiektu');
    expect(
      odrzuc(p, { type: 'removeFurniture', objectId: 'garaz-1', furnitureId: 'mebel-2' }).kod,
    ).toBe('niepoprawna-operacja');
  });

  it('setInteriorStyle: ustawia i czyści styl (null); garaż i nieznany dom — błąd', () => {
    const p = wykonajICofnij(wzorzec(), {
      type: 'setInteriorStyle',
      objectId: 'dom-1',
      style: 'skandynawski',
    });
    expect(dom(p).interiorStyle).toBe('skandynawski');
    const bez = wykonajICofnij(p, { type: 'setInteriorStyle', objectId: 'dom-1', style: null });
    expect('interiorStyle' in dom(bez)).toBe(false);
    const g = odrzuc(p, { type: 'setInteriorStyle', objectId: 'garaz-1', style: 'loft' });
    expect(g.kod).toBe('niepoprawna-operacja');
    expect(g.komunikaty[0]).toMatch(/nie ma stylu wnętrza/);
    expect(odrzuc(p, { type: 'setInteriorStyle', objectId: 'dom-9', style: 'loft' }).kod).toBe(
      'brak-obiektu',
    );
    expect(odrzuc(p, { type: 'setInteriorStyle', objectId: 'dom-1', style: 'Loft' }).kod).toBe(
      'niepoprawna-operacja',
    );
  });
});

describe('kondygnacje i schowek z meblami (ADR-040)', () => {
  it('removeFloor usuwa meble kondygnacji; cofnij przywraca projekt (toEqual)', () => {
    let p = wykonajICofnij(wzorzec(), ustaw(PIETRO, mebel()));
    p = wykonajICofnij(p, ustaw(PARTER, mebel({ id: 'mebel-2' })));
    const po = wykonajICofnij(p, { type: 'removeFloor', objectId: 'dom-1', floorId: PIETRO });
    expect(dom(po).floors.map((f) => f.id)).toEqual([PIWNICA, PARTER]);
    expect(dom(po).floors.flatMap((f) => f.furniture.map((m) => m.id))).toEqual(['mebel-2']);
  });

  it('setFloor na kondygnacji z meblami zostawia meble', () => {
    const p = wykonajICofnij(wzorzec(), ustaw(PIETRO, mebel()));
    const f = dom(p).floors.find((x) => x.id === PIETRO);
    if (!f) throw new Error('piętro');
    const po = wykonajICofnij(p, {
      type: 'setFloor',
      objectId: 'dom-1',
      floor: { id: f.id, name: 'Sypialnie', kind: f.kind, height: f.height, slab: f.slab },
    });
    expect(dom(po).floors.find((x) => x.id === PIETRO)?.furniture).toEqual([mebel()]);
  });

  it('wklejony dom zachowuje meble i ich id (przestrzeń nazw per dom), kondygnacje dostają nowe id', () => {
    const p = wykonajICofnij(wzorzec(), ustaw(PIETRO, mebel()));
    const wklej = operacjaWklej([dom(p)], p.objects);
    if (!wklej) throw new Error('wklejenie');
    const po = wykonajICofnij(p, wklej.op);
    const kopia = dom(po, wklej.ids[0]);
    expect(kopia.floors.map((f) => f.id)).not.toContain(PIETRO);
    expect(kopia.floors.flatMap((f) => f.furniture)).toEqual([mebel()]);
    // Styl wnętrza też jest kopiowany.
    const zeStylem = wykonajICofnij(p, {
      type: 'setInteriorStyle',
      objectId: 'dom-1',
      style: 'loft',
    });
    const w2 = operacjaWklej([dom(zeStylem)], zeStylem.objects);
    if (!w2) throw new Error('wklejenie');
    expect(dom(wykonajICofnij(zeStylem, w2.op), w2.ids[0]).interiorStyle).toBe('loft');
  });
});

describe('własność: losowe ciągi operacji meblowych (E15-01b)', () => {
  const idMebla = fc.constantFrom('mebel-1', 'mebel-2', 'mebel-3', 'schody-1');
  const kondygnacja = fc.constantFrom(PIWNICA, PARTER, PIETRO, 'x');
  const losowyMebel = fc.record({
    id: idMebla,
    catalogId: fc.constantFrom('szafka-dolna-600', 'lozko-160', 'wc-kompakt'),
    pos: fc.tuple(fc.integer({ min: -2000, max: 12_000 }), fc.integer({ min: -2000, max: 12_000 })),
    rot: fc.integer({ min: 0, max: 35_999 }),
    size: fc.tuple(
      fc.integer({ min: 40, max: 6100 }),
      fc.integer({ min: 40, max: 6100 }),
      fc.integer({ min: 1, max: 3600 }),
    ),
  });
  const operacja = fc.oneof(
    fc.record({
      type: fc.constant('setFurniture'),
      objectId: fc.constantFrom('dom-1', 'garaz-1'),
      floorId: kondygnacja,
      furniture: losowyMebel,
    }),
    fc.record({
      type: fc.constant('removeFurniture'),
      objectId: fc.constant('dom-1'),
      furnitureId: idMebla,
    }),
    fc.record({
      type: fc.constant('setInteriorStyle'),
      objectId: fc.constantFrom('dom-1', 'garaz-1'),
      style: fc.constantFrom('loft', 'skandynawski', null),
    }),
    fc.record({
      type: fc.constant('removeFloor'),
      objectId: fc.constant('dom-1'),
      floorId: fc.constantFrom(PIWNICA, PIETRO),
    }),
  );

  it('każda udana — cofnij daje stan sprzed, ponów stan po; odrzucona nic nie zmienia; cofnięcie wszystkiego = wzorzec', () => {
    fc.assert(
      fc.property(fc.array(operacja, { minLength: 1, maxLength: 12 }), (ops) => {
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
        while (stan.cofnij.length > 0) stan = cofnij(stan);
        expect(stan.projekt).toEqual(wzorzec());
      }),
      { numRuns: 200 },
    );
  });
});
