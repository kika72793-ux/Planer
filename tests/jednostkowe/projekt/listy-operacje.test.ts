import { applyPatches } from 'immer';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { cofnij, nowaHistoria, ponow, wykonaj } from '@/projekt/historia';
import { zastosuj } from '@/projekt/operacje';
import {
  MAKS_PUNKTOW_WLASNYCH,
  ProjektSchemat,
  type Projekt,
  type PunktWlasny,
} from '@/projekt/schemat';
import { najlepszyCzasMs } from '../pomocnicze/czas';

// E21-02b (ADR-049 p. 10, ADR-050 p. 9): operacje list kontrolnych i danych projektu.

const CZAS = new Date('2027-05-12T12:00:00.000Z');
const PLAN = { type: 'setCostPlan', plan: { priceSetId: 'ceny-pl', region: '14' } };

const punkt = (nad: Partial<PunktWlasny> = {}): PunktWlasny => ({
  id: 'moj-abc123',
  stageId: 'stan-zero',
  title: 'Sprawdzić poziom ław',
  ...nad,
});

const wydatek = (i: number, checkItemId?: string) => ({
  type: 'setExpense',
  expense: {
    id: `wyd-${i}`,
    date: '2027-05-12',
    stageId: 'stan-zero',
    kind: 'expense',
    amount: 1000 + i,
    includesVat: true,
    description: 'Beton',
    photos: [],
    ...(checkItemId ? { checkItemId } : {}),
  },
});

const pozycja = (checkItemId: string) => ({
  type: 'setCostItem',
  item: {
    id: 'poz-1',
    name: 'Przyłącze',
    stageId: 'stan-zero',
    unit: 'kpl',
    quantity: 1,
    unitPrice: 1000,
    includesVat: true,
    checkItemId,
  },
});

function zastosujWszystkie(p: Projekt, ...ops: unknown[]): Projekt {
  return ops.reduce<Projekt>((acc, op) => {
    const w = zastosuj(acc, op, CZAS);
    if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
    return w.wartosc.projekt;
  }, p);
}

/** Wykonanie + cofnij (`toEqual` stanu sprzed) + ponów + łatki odwrotne. */
function wykonajICofnij(p: Projekt, op: unknown): Projekt {
  const w = wykonaj(nowaHistoria(p), op, CZAS);
  if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
  const cofniety = cofnij(w.wartosc);
  expect(cofniety.projekt).toEqual(p);
  expect(ponow(cofniety).projekt).toEqual(w.wartosc.projekt);
  const z = zastosuj(p, op, CZAS);
  if (!z.ok) throw new Error('zastosuj');
  expect(applyPatches(z.wartosc.projekt, z.wartosc.latkiOdwrotne)).toEqual(p);
  expect(ProjektSchemat.safeParse(w.wartosc.projekt).success).toBe(true);
  return w.wartosc.projekt;
}

const odrzuc = (p: Projekt, op: unknown) => {
  const w = zastosuj(p, op, CZAS);
  if (w.ok) throw new Error('operacja przyjęta');
  return w.blad;
};

const zPunktem = () => zastosujWszystkie(projektDemo(), { type: 'setCustomCheck', check: punkt() });

describe('setCheckState', () => {
  it('punkt z danych: tworzy checks; cofnij wraca do braku checks', () => {
    const p = wykonajICofnij(projektDemo(), {
      type: 'setCheckState',
      itemId: 'beton-lawy',
      state: { status: 'done', on: '2027-05-12', notes: 'OK', photos: ['zdj-abcdef123456'] },
    });
    expect(p.checks).toEqual({
      state: {
        'beton-lawy': {
          status: 'done',
          on: '2027-05-12',
          notes: 'OK',
          photos: ['zdj-abcdef123456'],
        },
      },
      custom: [],
    });
    expect(projektDemo().checks).toBeUndefined();
  });

  it('punkt własny: status, who, coveredPhotos; zastępuje cały stan', () => {
    const p0 = zPunktem();
    const p1 = wykonajICofnij(p0, {
      type: 'setCheckState',
      itemId: 'moj-abc123',
      state: { who: 'Jan', coveredPhotos: ['zdj-abcdef123456'] },
    });
    const p2 = wykonajICofnij(p1, {
      type: 'setCheckState',
      itemId: 'moj-abc123',
      state: { status: 'na' },
    });
    expect(p2.checks?.state['moj-abc123']).toEqual({ status: 'na' });
  });

  it('odhacz + odznacz (null) → projekt jak wyjściowy, bez pustego checks', () => {
    const p = projektDemo();
    const q = zastosujWszystkie(
      p,
      { type: 'setCheckState', itemId: 'beton-lawy', state: { status: 'done' } },
      { type: 'setCheckState', itemId: 'beton-lawy', state: null },
    );
    expect(q.checks).toBeUndefined();
    expect({ ...q, history: [] }).toEqual({ ...p, history: [] });
  });

  it('usunięcie stanu przy punktach własnych zostawia checks z custom', () => {
    const q = zastosujWszystkie(
      zPunktem(),
      { type: 'setCheckState', itemId: 'moj-abc123', state: { mine: true } },
      { type: 'setCheckState', itemId: 'moj-abc123', state: null },
    );
    expect(q.checks).toEqual({ state: {}, custom: [punkt()] });
  });

  it('null usuwa osierocony wpis moj- bez punktu w custom', () => {
    const p0: Projekt = {
      ...projektDemo(),
      checks: { state: { 'moj-xxxxxx': { mine: true } }, custom: [] },
    };
    const p1 = wykonajICofnij(p0, { type: 'setCheckState', itemId: 'moj-xxxxxx', state: null });
    expect(p1.checks).toBeUndefined();
    expect(
      odrzuc(p0, { type: 'setCheckState', itemId: 'moj-xxxxxx', state: { mine: true } }).kod,
    ).toBe('brak-punktu');
  });

  it('odrzuca: nieznany punkt własny, stan {}, on bez status, 1001 stanów', () => {
    expect(
      odrzuc(projektDemo(), { type: 'setCheckState', itemId: 'moj-zzzzzz', state: { mine: true } })
        .kod,
    ).toBe('brak-punktu');
    expect(odrzuc(projektDemo(), { type: 'setCheckState', itemId: 'a', state: {} }).kod).toBe(
      'niepoprawna-operacja',
    );
    expect(
      odrzuc(projektDemo(), { type: 'setCheckState', itemId: 'a', state: { on: '2027-05-12' } })
        .kod,
    ).toBe('niepoprawna-operacja');
    const ops = Array.from({ length: 1000 }, (_, i) => ({
      type: 'setCheckState',
      itemId: `p-${i}`,
      state: { mine: true },
    }));
    const pelny = zastosujWszystkie(projektDemo(), { type: 'batch', ops });
    expect(Object.keys(pelny.checks?.state ?? {})).toHaveLength(1000);
    const nowy = { type: 'setCheckState', itemId: 'p-1000', state: { mine: true } };
    expect(odrzuc(pelny, nowy).kod).toBe('niepoprawny-wynik');
    // Zastąpienie istniejącego wpisu przy limicie jest dozwolone.
    expect(zastosuj(pelny, { ...nowy, itemId: 'p-5' }, CZAS).ok).toBe(true);
  });

  it('batch 200 × setCheckState < 100 ms; cofnij przywraca projekt', () => {
    const p = projektDemo();
    const op = {
      type: 'batch',
      ops: Array.from({ length: 200 }, (_, i) => ({
        type: 'setCheckState',
        itemId: `punkt-${i}`,
        state: { status: 'done', on: '2027-05-12' },
      })),
    };
    let w = zastosuj(p, op, CZAS);
    const ms = najlepszyCzasMs(() => {
      w = zastosuj(p, op, CZAS);
    });
    if (!w.ok) throw new Error('batch');
    expect(Object.keys(w.wartosc.projekt.checks?.state ?? {})).toHaveLength(200);
    expect(ms).toBeLessThan(100);
    expect(applyPatches(w.wartosc.projekt, w.wartosc.latkiOdwrotne)).toEqual(p);
  });
});

describe('setCustomCheck', () => {
  it('dodaje i zastępuje po id (w miejscu listy); cofnij wraca do braku checks', () => {
    const p1 = wykonajICofnij(projektDemo(), { type: 'setCustomCheck', check: punkt() });
    expect(p1.checks).toEqual({ state: {}, custom: [punkt()] });
    const p2 = wykonajICofnij(p1, { type: 'setCustomCheck', check: punkt({ id: 'moj-def456' }) });
    const p3 = wykonajICofnij(p2, {
      type: 'setCustomCheck',
      check: punkt({ title: 'Inny', kind: 'defect', why: 'bo tak', stepId: 'krok-1' }),
    });
    expect(p3.checks?.custom.map((c) => c.id)).toEqual(['moj-abc123', 'moj-def456']);
    expect(p3.checks?.custom[0]?.title).toBe('Inny');
  });

  it('odrzuca: id bez moj-, id za krótkie, tytuł 0 i 201 zn., kind spoza listy', () => {
    for (const nad of [
      { id: 'abc12345' },
      { id: 'moj-abc' },
      { title: '' },
      { title: 'x'.repeat(201) },
      { kind: 'inny' },
    ]) {
      expect(
        odrzuc(projektDemo(), { type: 'setCustomCheck', check: punkt(nad as never) }).kod,
      ).toBe('niepoprawna-operacja');
    }
  });

  it('limit: 500 własnych można, 501. odrzucone z przyczyną; zastąpienie przy 500 działa', () => {
    const id = (i: number) => `moj-${String(i).padStart(6, '0')}`;
    const ops = Array.from({ length: MAKS_PUNKTOW_WLASNYCH }, (_, i) => ({
      type: 'setCustomCheck',
      check: punkt({ id: id(i) }),
    }));
    const p = zastosujWszystkie(projektDemo(), { type: 'batch', ops });
    expect(p.checks?.custom).toHaveLength(500);
    const b = odrzuc(p, { type: 'setCustomCheck', check: punkt({ id: 'moj-zzzzzz' }) });
    expect(b.kod).toBe('niepoprawny-wynik');
    expect(b.komunikaty.join(' ')).toContain('Najwyżej 500 własnych punktów');
    expect(
      zastosuj(p, { type: 'setCustomCheck', check: punkt({ id: id(7), title: 'Z' }) }, CZAS).ok,
    ).toBe(true);
  });
});

describe('removeCustomCheck', () => {
  it('usuwa punkt i jego stan; cofnij przywraca (do braku checks)', () => {
    const p0 = zastosujWszystkie(zPunktem(), {
      type: 'setCheckState',
      itemId: 'moj-abc123',
      state: { mine: true },
    });
    const p1 = wykonajICofnij(p0, { type: 'removeCustomCheck', id: 'moj-abc123' });
    expect(p1.checks).toBeUndefined();
  });

  it('zostawia stany punktów z danych', () => {
    const p0 = zastosujWszystkie(zPunktem(), {
      type: 'setCheckState',
      itemId: 'beton-lawy',
      state: { status: 'done' },
    });
    const p1 = wykonajICofnij(p0, { type: 'removeCustomCheck', id: 'moj-abc123' });
    expect(p1.checks).toEqual({ state: { 'beton-lawy': { status: 'done' } }, custom: [] });
  });

  it('kaskada: 3 wydatki i pozycja własna tracą checkItemId; cofnij je przywraca', () => {
    const p0 = zastosujWszystkie(
      zPunktem(),
      PLAN,
      wydatek(1, 'moj-abc123'),
      wydatek(2, 'moj-abc123'),
      wydatek(3, 'moj-abc123'),
      wydatek(4, 'beton-lawy'),
      pozycja('moj-abc123'),
    );
    const p1 = wykonajICofnij(p0, { type: 'removeCustomCheck', id: 'moj-abc123' });
    expect(p1.costs?.expenses.map((e) => e.checkItemId)).toEqual([
      undefined,
      undefined,
      undefined,
      'beton-lawy',
    ]);
    expect(p1.costs?.items[0]?.checkItemId).toBeUndefined();
    expect(p1.costs?.expenses.some((e) => 'checkItemId' in e && e.checkItemId === undefined)).toBe(
      false,
    );
    expect(p0.costs?.expenses[0]?.checkItemId).toBe('moj-abc123');
  });

  it('odrzuca nieznany punkt własny', () => {
    expect(odrzuc(zPunktem(), { type: 'removeCustomCheck', id: 'moj-zzzzzz' }).kod).toBe(
      'brak-punktu',
    );
    expect(odrzuc(projektDemo(), { type: 'removeCustomCheck', id: 'moj-abc123' }).kod).toBe(
      'brak-punktu',
    );
  });
});

describe('setChecks', () => {
  it('null czyści stan i punkty własne; cofnij przywraca (toEqual)', () => {
    const p0 = zastosujWszystkie(zPunktem(), {
      type: 'setCheckState',
      itemId: 'moj-abc123',
      state: { status: 'done' },
    });
    const p1 = wykonajICofnij(p0, { type: 'setChecks', checks: null });
    expect(p1.checks).toBeUndefined();
  });

  it('null kaskadowo usuwa moj- z wydatków i pozycji; punkty z danych zostają; cofnij (toEqual)', () => {
    const p0 = zastosujWszystkie(
      zPunktem(),
      PLAN,
      wydatek(1, 'moj-abc123'),
      wydatek(2, 'beton-lawy'),
      pozycja('moj-abc123'),
    );
    const p1 = wykonajICofnij(p0, { type: 'setChecks', checks: null });
    expect(p1.checks).toBeUndefined();
    expect(p1.costs?.expenses.map((e) => e.checkItemId)).toEqual([undefined, 'beton-lawy']);
    expect(p1.costs?.items[0]?.checkItemId).toBeUndefined();
  });

  it('null bez checks działa (bez błędu); wartość inna niż null odrzucona', () => {
    expect(zastosuj(projektDemo(), { type: 'setChecks', checks: null }, CZAS).ok).toBe(true);
    for (const checks of [{ state: {}, custom: [] }, undefined, {}]) {
      expect(odrzuc(zPunktem(), { type: 'setChecks', checks }).kod).toBe('niepoprawna-operacja');
    }
  });
});

describe('niezależność od planu budowy i kosztorysu', () => {
  it('setConstructionPlan(null) i setCostPlan(null) nie zmieniają checks; cofnij przywraca checkItemId', () => {
    const p0 = zastosujWszystkie(
      zPunktem(),
      { type: 'setConstructionPlan', plan: { processId: 'dom-jednorodzinny' } },
      PLAN,
      wydatek(1, 'moj-abc123'),
    );
    const bezPlanu = wykonajICofnij(p0, { type: 'setConstructionPlan', plan: null });
    expect(bezPlanu.checks).toEqual(p0.checks);
    const bezKoszt = wykonajICofnij(p0, { type: 'setCostPlan', plan: null });
    expect(bezKoszt.checks).toEqual(p0.checks);
    expect(bezKoszt.costs).toBeUndefined();
    expect(p0.costs?.expenses[0]?.checkItemId).toBe('moj-abc123');
  });
});

describe('setProjectInfo', () => {
  it('ustawia dane; cofnij wraca do braku info', () => {
    const p = wykonajICofnij(projektDemo(), {
      type: 'setProjectInfo',
      info: { name: 'Dom nad rzeką', investor: 'Jan Kowalski', revision: 'A' },
    });
    expect(p.info).toEqual({ name: 'Dom nad rzeką', investor: 'Jan Kowalski', revision: 'A' });
    expect(projektDemo().info).toBeUndefined();
  });

  it('zastępuje całość; pola nieobecne albo undefined są usuwane', () => {
    const p1 = zastosujWszystkie(projektDemo(), {
      type: 'setProjectInfo',
      info: { name: 'A', author: 'B' },
    });
    const p2 = wykonajICofnij(p1, {
      type: 'setProjectInfo',
      info: { address: 'ul. Długa 1', name: undefined },
    });
    expect(p2.info).toEqual({ address: 'ul. Długa 1' });
    expect('name' in (p2.info ?? {})).toBe(false);
  });

  it('null i pusty obiekt usuwają info; cofnij je przywraca', () => {
    const p1 = zastosujWszystkie(projektDemo(), { type: 'setProjectInfo', info: { name: 'A' } });
    expect(wykonajICofnij(p1, { type: 'setProjectInfo', info: null }).info).toBeUndefined();
    expect(wykonajICofnij(p1, { type: 'setProjectInfo', info: {} }).info).toBeUndefined();
  });

  it('odrzuca: name 121 zn., znak sterujący, puste name, nieznane pole', () => {
    for (const info of [
      { name: 'x'.repeat(121) },
      { name: 'a\nb' },
      { name: '' },
      { name: 'a', extra: 1 },
      { revision: 'x'.repeat(41) },
    ]) {
      expect(odrzuc(projektDemo(), { type: 'setProjectInfo', info }).kod).toBe(
        'niepoprawna-operacja',
      );
    }
    expect(
      zastosuj(projektDemo(), { type: 'setProjectInfo', info: { name: 'x'.repeat(120) } }, CZAS).ok,
    ).toBe(true);
  });
});
