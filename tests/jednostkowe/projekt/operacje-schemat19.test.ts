import { applyPatches } from 'immer';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { cofnij, nowaHistoria, ponow, wykonaj } from '@/projekt/historia';
import { zastosuj } from '@/projekt/operacje';
import { ProjektSchemat, type Projekt } from '@/projekt/schemat';
import { najlepszyCzasMs } from '../pomocnicze/czas';

// E22-02b (ADR-051 p. 3–4): operacje schematu 19 — transze, kredyt, zmiany zakresu, przerwy z karty,
// rezerwa pogodowa i przegrody; protokoły, powtarzanie i okresy przez setCheckState.

const CZAS = new Date('2027-05-12T12:00:00.000Z');
const KOSZTORYS = { type: 'setCostPlan', plan: { priceSetId: 'ceny-pl', region: '14' } };
const BUDOWA = { type: 'setConstructionPlan', plan: { processId: 'dom-jednorodzinny' } };

const transza = (i = 1, nad: Record<string, unknown> = {}) => ({
  id: `tr-${i}`,
  name: `Transza ${i}`,
  stages: ['stan-zero'],
  amount: 1_000_000 + i,
  ...nad,
});
const zmiana = (i = 1, nad: Record<string, unknown> = {}) => ({
  id: `zm-${i}`,
  date: '2027-05-12',
  kind: 'annex',
  title: `Aneks ${i}`,
  delta: 5000 + i,
  status: 'proposed',
  ...nad,
});
const przegroda = (i = 1, nad: Record<string, unknown> = {}) => ({
  id: `prz-${i}`,
  kind: 'wall',
  name: `Ściana ${i}`,
  layers: [{ name: 'Beton', thickness: 200, lambda: 1700 }],
  ...nad,
});
const okno = (i = 1) => ({
  id: `okno-${i}`,
  kind: 'window',
  name: `Okno ${i}`,
  uValue: 900,
});
const protokol = (i: number) => ({
  id: `prot-${i}`,
  kind: 'szczelnosc',
  on: '2027-05-12',
  values: { 'cisnienie-mbar': 3 },
  result: 'pass',
});

const op = {
  setTranche: (t: unknown) => ({ type: 'setTranche', tranche: t }),
  removeTranche: (id: string) => ({ type: 'removeTranche', id }),
  setLoan: (loan: unknown) => ({ type: 'setLoan', loan }),
  setScopeChange: (c: unknown) => ({ type: 'setScopeChange', change: c }),
  removeScopeChange: (id: string) => ({ type: 'removeScopeChange', id }),
  setTechGap: (gapId: string, gap: unknown) => ({ type: 'setTechGap', gapId, gap }),
  setWeatherReserve: (days: number | null) => ({ type: 'setWeatherReserve', days }),
  setPartition: (p: unknown) => ({ type: 'setPartition', partition: p }),
  removePartition: (id: string) => ({ type: 'removePartition', id }),
  setEnergy: () => ({ type: 'setEnergy', energy: null }),
};

function zastosujWszystkie(p: Projekt, ...ops: unknown[]): Projekt {
  return ops.reduce<Projekt>((acc, o) => {
    const w = zastosuj(acc, o, CZAS);
    if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
    return w.wartosc.projekt;
  }, p);
}

/** Wykonanie + cofnij (`toEqual` stanu sprzed) + ponów + łatki odwrotne + pełna walidacja. */
function wykonajICofnij(p: Projekt, o: unknown): Projekt {
  const w = wykonaj(nowaHistoria(p), o, CZAS);
  if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
  const cofniety = cofnij(w.wartosc);
  expect(cofniety.projekt).toEqual(p);
  expect(ponow(cofniety).projekt).toEqual(w.wartosc.projekt);
  const z = zastosuj(p, o, CZAS);
  if (!z.ok) throw new Error('zastosuj');
  expect(applyPatches(z.wartosc.projekt, z.wartosc.latkiOdwrotne)).toEqual(p);
  expect(ProjektSchemat.safeParse(w.wartosc.projekt).success).toBe(true);
  return w.wartosc.projekt;
}

const odrzuc = (p: Projekt, o: unknown) => {
  const w = zastosuj(p, o, CZAS);
  if (w.ok) throw new Error('operacja przyjęta');
  return w.blad;
};

/** Projekt bez historii — do porównań „dodaj + usuń = wyjściowy” (historia rośnie z każdą operacją). */
const bezHistorii = (p: Projekt) => ({ ...p, history: [] });

const zKosztorysem = () => wykonajICofnij(projektDemo(), KOSZTORYS);
const zBudowa = () => wykonajICofnij(projektDemo(), BUDOWA);

describe('transze (setTranche, removeTranche)', () => {
  it('dodaje, zastępuje po id w miejscu i cofa', () => {
    let p = wykonajICofnij(zKosztorysem(), op.setTranche(transza(1)));
    p = wykonajICofnij(p, op.setTranche(transza(2)));
    expect(p.costs?.tranches?.map((t) => t.id)).toEqual(['tr-1', 'tr-2']);
    p = wykonajICofnij(p, op.setTranche(transza(1, { amount: 77, notes: 'zmiana' })));
    expect(p.costs?.tranches?.[0]).toMatchObject({ id: 'tr-1', amount: 77, notes: 'zmiana' });
    expect(p.costs?.tranches).toHaveLength(2);
  });

  it('powrót do braku pola: pierwsza transza tworzy tranches, cofnięcie je usuwa', () => {
    const p0 = zKosztorysem();
    expect(p0.costs).not.toHaveProperty('tranches');
    const p1 = wykonajICofnij(p0, op.setTranche(transza()));
    expect(p1.costs?.tranches).toHaveLength(1);
  });

  it('dodaj + usuń → projekt jak wyjściowy (bez pustej listy)', () => {
    const p0 = zKosztorysem();
    const p1 = wykonajICofnij(p0, op.setTranche(transza()));
    const p2 = wykonajICofnij(p1, op.removeTranche('tr-1'));
    expect(p2.costs).not.toHaveProperty('tranches');
    expect(bezHistorii(p2)).toEqual(bezHistorii(p0));
  });

  it('usuwa tylko wskazaną; pozostałe zostają', () => {
    const p = zastosujWszystkie(
      zKosztorysem(),
      op.setTranche(transza(1)),
      op.setTranche(transza(2)),
    );
    const z = wykonajICofnij(p, op.removeTranche('tr-1'));
    expect(z.costs?.tranches?.map((t) => t.id)).toEqual(['tr-2']);
  });

  it('bez kosztorysu: brak-kosztorysu (set i remove)', () => {
    const p = projektDemo();
    expect(odrzuc(p, op.setTranche(transza())).kod).toBe('brak-kosztorysu');
    expect(odrzuc(p, op.removeTranche('tr-1')).kod).toBe('brak-kosztorysu');
  });

  it('usunięcie nieistniejącej transzy odrzucone', () => {
    const b = odrzuc(zKosztorysem(), op.removeTranche('tr-9'));
    expect(b.kod).toBe('niepoprawna-operacja');
    expect(b.komunikaty[0]).toContain('tr-9');
  });

  it('limit 50 transz z przyczyną po polsku; 50 przyjęte, 51. odrzucona', () => {
    let p = zKosztorysem();
    for (let i = 1; i <= 50; i++) p = zastosujWszystkie(p, op.setTranche(transza(i)));
    expect(p.costs?.tranches).toHaveLength(50);
    const b = odrzuc(p, op.setTranche(transza(51)));
    expect(b.kod).toBe('niepoprawny-wynik');
    expect(b.komunikaty.join(' ')).toContain('Najwyżej 50 transz');
    // zastąpienie istniejącej przy pełnej liście jest dozwolone
    expect(zastosuj(p, op.setTranche(transza(50, { amount: 5 })), CZAS).ok).toBe(true);
  });

  it('niepoprawna transza (amount 0, powtórzony etap) odrzucona przez schemat', () => {
    const p = zKosztorysem();
    expect(odrzuc(p, op.setTranche(transza(1, { amount: 0 }))).kod).toBe('niepoprawna-operacja');
    expect(odrzuc(p, op.setTranche(transza(1, { stages: ['a', 'a'] }))).kod).toBe(
      'niepoprawna-operacja',
    );
  });

  it('dowody i etapy nie są sprawdzane pod kątem istnienia (ADR-051 p. 4)', () => {
    const t = transza(1, {
      stages: ['nie-ma-takiego-etapu'],
      evidence: { expenses: ['wyd-nie-ma'], checks: ['moj-niema1'], journal: ['wpis-nie-ma'] },
    });
    expect(zastosuj(zKosztorysem(), op.setTranche(t), CZAS).ok).toBe(true);
  });
});

describe('kredyt (setLoan)', () => {
  it('ustawia, zastępuje, usuwa (null) i cofa; null przy braku pola zostawia brak', () => {
    const p0 = zKosztorysem();
    let p = wykonajICofnij(p0, op.setLoan({ installment: 250_000, notes: 'bank' }));
    expect(p.costs?.loan).toEqual({ installment: 250_000, notes: 'bank' });
    p = wykonajICofnij(p, op.setLoan({ installment: 300_000 }));
    expect(p.costs?.loan).toEqual({ installment: 300_000 });
    p = wykonajICofnij(p, op.setLoan(null));
    expect(p.costs).not.toHaveProperty('loan');
    expect(bezHistorii(p)).toEqual(bezHistorii(p0));
  });

  it('odrzuca: bez kosztorysu, rata 0', () => {
    expect(odrzuc(projektDemo(), op.setLoan({ installment: 1 })).kod).toBe('brak-kosztorysu');
    expect(odrzuc(zKosztorysem(), op.setLoan({ installment: 0 })).kod).toBe('niepoprawna-operacja');
  });
});

describe('zmiany zakresu (setScopeChange, removeScopeChange)', () => {
  it('dodaje, zastępuje, usuwa i cofa; ujemna delta przyjęta', () => {
    const p0 = zKosztorysem();
    let p = wykonajICofnij(p0, op.setScopeChange(zmiana(1)));
    p = wykonajICofnij(p, op.setScopeChange(zmiana(2, { delta: -300 })));
    p = wykonajICofnij(p, op.setScopeChange(zmiana(1, { status: 'accepted' })));
    expect(p.costs?.changes?.map((c) => [c.id, c.status])).toEqual([
      ['zm-1', 'accepted'],
      ['zm-2', 'proposed'],
    ]);
    p = wykonajICofnij(p, op.removeScopeChange('zm-1'));
    p = wykonajICofnij(p, op.removeScopeChange('zm-2'));
    expect(p.costs).not.toHaveProperty('changes');
    expect(bezHistorii(p)).toEqual(bezHistorii(p0));
  });

  it('odrzuca: bez kosztorysu, nieistniejąca, delta 0, status spoza listy', () => {
    expect(odrzuc(projektDemo(), op.setScopeChange(zmiana())).kod).toBe('brak-kosztorysu');
    expect(odrzuc(projektDemo(), op.removeScopeChange('zm-1')).kod).toBe('brak-kosztorysu');
    expect(odrzuc(zKosztorysem(), op.removeScopeChange('zm-1')).kod).toBe('niepoprawna-operacja');
    expect(odrzuc(zKosztorysem(), op.setScopeChange(zmiana(1, { delta: 0 }))).kod).toBe(
      'niepoprawna-operacja',
    );
    expect(odrzuc(zKosztorysem(), op.setScopeChange(zmiana(1, { status: 'x' }))).kod).toBe(
      'niepoprawna-operacja',
    );
  });

  it('limit 200 zmian z przyczyną po polsku', () => {
    const p = zastosuj(zKosztorysem(), {
      type: 'batch',
      ops: Array.from({ length: 200 }, (_, i) => op.setScopeChange(zmiana(i + 1))),
    });
    if (!p.ok) throw new Error(p.blad.komunikaty.join('; '));
    const b = odrzuc(p.wartosc.projekt, op.setScopeChange(zmiana(201)));
    expect(b.komunikaty.join(' ')).toContain('Najwyżej 200 zmian zakresu');
  });
});

describe('przerwy z karty i rezerwa pogodowa (setTechGap, setWeatherReserve)', () => {
  it('przerwa: ustawia, zastępuje, usuwa (null); pusty rekord znika', () => {
    const p0 = zBudowa();
    let p = wykonajICofnij(
      p0,
      op.setTechGap('schnie-wylewki', { days: 28, sheet: { url: 'https://producent.pl/karta' } }),
    );
    expect(p.construction?.gaps?.['schnie-wylewki']?.days).toBe(28);
    p = wykonajICofnij(p, op.setTechGap('schnie-wylewki', { days: 0 }));
    p = wykonajICofnij(p, op.setTechGap('inna', { days: 7 }));
    expect(Object.keys(p.construction?.gaps ?? {})).toEqual(['schnie-wylewki', 'inna']);
    p = wykonajICofnij(p, op.setTechGap('inna', null));
    p = wykonajICofnij(p, op.setTechGap('schnie-wylewki', null));
    expect(p.construction).not.toHaveProperty('gaps');
    expect(bezHistorii(p)).toEqual(bezHistorii(p0));
  });

  it('kolejność pól operacji nie ma znaczenia (odczyt po nazwach)', () => {
    const p0 = zBudowa();
    const gap = { days: 28 };
    const normalna = zastosujWszystkie(p0, { type: 'setTechGap', gapId: 'schnie', gap });
    const odwrotna = zastosujWszystkie(p0, { gap, gapId: 'schnie', type: 'setTechGap' });
    expect(odwrotna).toEqual(normalna);
    expect(Object.keys(odwrotna.construction?.gaps ?? {})).toEqual(['schnie']);
    const zmiana1 = zastosujWszystkie(normalna, { gap: null, gapId: 'schnie', type: 'setTechGap' });
    expect(zmiana1.construction).not.toHaveProperty('gaps');
  });

  it('bez planu budowy: brak-planu-budowy', () => {
    expect(odrzuc(projektDemo(), op.setTechGap('a', { days: 1 })).kod).toBe('brak-planu-budowy');
    expect(odrzuc(projektDemo(), op.setWeatherReserve(5)).kod).toBe('brak-planu-budowy');
  });

  it('odrzuca: days 366, url http, zła rezerwa', () => {
    const p = zBudowa();
    expect(odrzuc(p, op.setTechGap('a', { days: 366 })).kod).toBe('niepoprawna-operacja');
    expect(odrzuc(p, op.setTechGap('a', { days: 1, sheet: { url: 'http://x.pl' } })).kod).toBe(
      'niepoprawna-operacja',
    );
    expect(odrzuc(p, op.setWeatherReserve(0)).kod).toBe('niepoprawna-operacja');
    expect(odrzuc(p, op.setWeatherReserve(366)).kod).toBe('niepoprawna-operacja');
  });

  it('rezerwa: 1 i 365 przyjęte, null usuwa pole', () => {
    const p0 = zBudowa();
    let p = wykonajICofnij(p0, op.setWeatherReserve(1));
    expect(p.construction?.weatherReserve).toBe(1);
    p = wykonajICofnij(p, op.setWeatherReserve(365));
    expect(p.construction?.weatherReserve).toBe(365);
    p = wykonajICofnij(p, op.setWeatherReserve(null));
    expect(p.construction).not.toHaveProperty('weatherReserve');
    expect(bezHistorii(p)).toEqual(bezHistorii(p0));
  });

  it('limit 200 przerw (klucze z danych)', () => {
    const ok = zastosuj(zBudowa(), {
      type: 'batch',
      ops: Array.from({ length: 200 }, (_, i) => op.setTechGap(`p${i}`, { days: 1 })),
    });
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(odrzuc(ok.wartosc.projekt, op.setTechGap('p200', { days: 1 })).kod).toBe(
      'niepoprawny-wynik',
    );
  });
});

describe('przegrody (setPartition, removePartition, setEnergy)', () => {
  it('pierwsza przegroda tworzy energy, ostatnia usunięta — usuwa energy', () => {
    const p0 = projektDemo();
    let p = wykonajICofnij(p0, op.setPartition(przegroda(1)));
    expect(p.energy?.partitions).toHaveLength(1);
    p = wykonajICofnij(p, op.setPartition(okno(1)));
    p = wykonajICofnij(p, op.setPartition(przegroda(1, { name: 'Nowa nazwa' })));
    expect(p.energy?.partitions.map((x) => x.name)).toEqual(['Nowa nazwa', 'Okno 1']);
    p = wykonajICofnij(p, op.removePartition('prz-1'));
    expect(p.energy?.partitions).toHaveLength(1);
    p = wykonajICofnij(p, op.removePartition('okno-1'));
    expect(p).not.toHaveProperty('energy');
    expect(bezHistorii(p)).toEqual(bezHistorii(p0));
  });

  it('usunięcie nieistniejącej (także gdy nie ma energy) odrzucone', () => {
    expect(odrzuc(projektDemo(), op.removePartition('x')).kod).toBe('niepoprawna-operacja');
    const p = zastosujWszystkie(projektDemo(), op.setPartition(przegroda()));
    expect(odrzuc(p, op.removePartition('x')).komunikaty[0]).toContain('x');
  });

  it('setEnergy(null) usuwa wszystkie; cofnięcie przywraca', () => {
    const p1 = zastosujWszystkie(
      projektDemo(),
      op.setPartition(przegroda(1)),
      op.setPartition(okno(1)),
    );
    const p2 = wykonajICofnij(p1, op.setEnergy());
    expect(p2).not.toHaveProperty('energy');
    // przy braku energy — operacja nic nie zmienia, ale jest poprawna i cofalna
    wykonajICofnij(p2, op.setEnergy());
  });

  it('odrzuca: okno bez uValue, warstwy w oknie, ściana bez warstw, setEnergy z obiektem', () => {
    const p = projektDemo();
    expect(odrzuc(p, op.setPartition({ id: 'o', kind: 'window', name: 'O' })).kod).toBe(
      'niepoprawna-operacja',
    );
    expect(odrzuc(p, op.setPartition({ ...okno(), layers: przegroda().layers })).kod).toBe(
      'niepoprawna-operacja',
    );
    expect(odrzuc(p, op.setPartition(przegroda(1, { layers: undefined }))).kod).toBe(
      'niepoprawna-operacja',
    );
    expect(odrzuc(p, { type: 'setEnergy', energy: { partitions: [] } }).kod).toBe(
      'niepoprawna-operacja',
    );
  });

  it('limit 20 przegród z przyczyną po polsku', () => {
    const w = zastosuj(projektDemo(), {
      type: 'batch',
      ops: Array.from({ length: 20 }, (_, i) => op.setPartition(przegroda(i + 1))),
    });
    expect(w.ok).toBe(true);
    if (!w.ok) return;
    const b = odrzuc(w.wartosc.projekt, op.setPartition(przegroda(21)));
    expect(b.komunikaty.join(' ')).toContain('Najwyżej 20 przegród');
  });
});

describe('odwołania bez kaskady (ADR-051 p. 4)', () => {
  const wydatek = {
    type: 'setExpense',
    expense: {
      id: 'wyd-1',
      date: '2027-05-12',
      stageId: 'stan-zero',
      kind: 'expense',
      amount: 1000,
      includesVat: true,
      description: 'Beton',
      photos: [],
    },
  };
  const wpis = {
    type: 'setJournalEntry',
    entry: {
      id: 'wpis-1',
      date: '2027-05-12',
      stageId: 'stan-zero',
      kind: 'note',
      text: 'Beton',
      photos: [],
    },
  };
  const punkt = {
    type: 'setCustomCheck',
    check: { id: 'moj-abc123', stageId: 'stan-zero', title: 'T' },
  };

  function zDowodami(): Projekt {
    return zastosujWszystkie(
      zBudowa(),
      KOSZTORYS,
      wydatek,
      wpis,
      punkt,
      { type: 'setContractor', contractor: { id: 'wyk-1', name: 'Ekipa', trade: 'murarz' } },
      op.setTranche(
        transza(1, {
          required: { checks: ['moj-abc123'] },
          evidence: { expenses: ['wyd-1'], journal: ['wpis-1'], checks: ['moj-abc123'] },
        }),
      ),
      op.setScopeChange(zmiana(1, { contractorId: 'wyk-1' })),
    );
  }

  it.each([
    ['removeExpense', { type: 'removeExpense', expenseId: 'wyd-1' }],
    ['removeJournalEntry', { type: 'removeJournalEntry', entryId: 'wpis-1' }],
    ['removeCustomCheck', { type: 'removeCustomCheck', id: 'moj-abc123' }],
    ['removeContractor', { type: 'removeContractor', contractorId: 'wyk-1' }],
    ['setChecks(null)', { type: 'setChecks', checks: null }],
  ])('%s nie zmienia transz ani zmian', (_nazwa, o) => {
    const p = zDowodami();
    const z = wykonajICofnij(p, o);
    expect(z.costs?.tranches).toEqual(p.costs?.tranches);
    expect(z.costs?.changes).toEqual(p.costs?.changes);
  });
});

describe('usuwanie kontenerów', () => {
  it('setCostPlan(null) usuwa transze, kredyt i zmiany; cofnięcie je przywraca', () => {
    const p = zastosujWszystkie(
      zKosztorysem(),
      op.setTranche(transza()),
      op.setLoan({ installment: 5 }),
      op.setScopeChange(zmiana()),
    );
    const z = wykonajICofnij(p, { type: 'setCostPlan', plan: null });
    expect(z).not.toHaveProperty('costs');
  });

  it('setConstructionPlan(null) usuwa przerwy i rezerwę, nie rusza energy ani checks', () => {
    const p = zastosujWszystkie(
      zBudowa(),
      op.setTechGap('a', { days: 3 }),
      op.setWeatherReserve(10),
      op.setPartition(przegroda()),
      { type: 'setCheckState', itemId: 'jakis-punkt', state: { status: 'done', on: '2027-05-12' } },
    );
    const z = wykonajICofnij(p, { type: 'setConstructionPlan', plan: null });
    expect(z).not.toHaveProperty('construction');
    expect(z.energy).toEqual(p.energy);
    expect(z.checks).toEqual(p.checks);
  });

  it('zmiana procesu istniejącego planu zachowuje przerwy i rezerwę', () => {
    const p = zastosujWszystkie(
      zBudowa(),
      op.setTechGap('a', { days: 3 }),
      op.setWeatherReserve(10),
    );
    const z = wykonajICofnij(p, {
      ...BUDOWA,
      plan: { processId: 'dom-jednorodzinny', start: '2027-04-01' },
    });
    expect(z.construction?.gaps).toEqual(p.construction?.gaps);
    expect(z.construction?.weatherReserve).toBe(10);
  });
});

describe('batch', () => {
  it('[setCostPlan, setTranche] — jedno cofnięcie', () => {
    const w = wykonaj(
      nowaHistoria(projektDemo()),
      { type: 'batch', ops: [KOSZTORYS, op.setTranche(transza())] },
      CZAS,
    );
    if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
    expect(w.wartosc.projekt.costs?.tranches).toHaveLength(1);
    expect(cofnij(w.wartosc).projekt).toEqual(projektDemo());
  });

  it('batch z błędem w środku: komunikat z numerem operacji, projekt bez zmian', () => {
    const b = odrzuc(projektDemo(), {
      type: 'batch',
      ops: [op.setTranche(transza()), KOSZTORYS],
    });
    expect(b.kod).toBe('brak-kosztorysu');
    expect(b.komunikaty[0]).toContain('Operacja 1');
  });

  it('[setCostPlan(null), setTranche] odrzucone — kosztorys zniknął', () => {
    const p = zKosztorysem();
    const b = odrzuc(p, {
      type: 'batch',
      ops: [{ type: 'setCostPlan', plan: null }, op.setTranche(transza())],
    });
    expect(b.kod).toBe('brak-kosztorysu');
  });

  it('500 setCheckState z protokołem < 100 ms', () => {
    const ops = Array.from({ length: 500 }, (_, i) => ({
      type: 'setCheckState',
      itemId: `punkt-${i}`,
      state: { status: 'done', on: '2027-05-12', protocols: [protokol(i)] },
    }));
    const wyjsciowy = projektDemo();
    let w = zastosuj(wyjsciowy, { type: 'batch', ops }, CZAS);
    const ms = najlepszyCzasMs(() => {
      w = zastosuj(wyjsciowy, { type: 'batch', ops }, CZAS);
    });
    expect(w.ok).toBe(true);
    expect(ms).toBeLessThan(100);
  });
});

describe('setCheckState z protokołami, powtarzaniem i okresem (bez nowych operacji)', () => {
  it('zapisuje i cofa', () => {
    const stan = {
      status: 'done',
      on: '2027-05-12',
      protocols: [protokol(1)],
      repeat: { from: '2027-05-12', everyMonths: 12 },
      period: { from: '2027-05-12', months: 60 },
    };
    const p = wykonajICofnij(projektDemo(), { type: 'setCheckState', itemId: 'p-1', state: stan });
    expect(p.checks?.state['p-1']?.protocols).toHaveLength(1);
    const bez = wykonajICofnij(p, { type: 'setCheckState', itemId: 'p-1', state: null });
    expect(bez).not.toHaveProperty('checks');
  });

  it('501 protokołów w projekcie odrzucone, 500 przyjęte', () => {
    const stan = (od: number, ile: number) => ({
      status: 'done',
      on: '2027-05-12',
      protocols: Array.from({ length: ile }, (_, i) => protokol(od + i)),
    });
    const ops = Array.from({ length: 50 }, (_, i) => ({
      type: 'setCheckState',
      itemId: `p-${i}`,
      state: stan(i * 10, 10),
    }));
    const w = zastosuj(projektDemo(), { type: 'batch', ops }, CZAS);
    expect(w.ok).toBe(true);
    if (!w.ok) return;
    const b = odrzuc(w.wartosc.projekt, {
      type: 'setCheckState',
      itemId: 'p-extra',
      state: stan(1000, 1),
    });
    expect(b.kod).toBe('niepoprawny-wynik');
  });
});

describe('własności', () => {
  it('dowolny ciąg setTranche/removeTranche daje poprawny projekt, a cofnięcia wracają do wyjścia', () => {
    const p0 = zKosztorysem();
    fc.assert(
      fc.property(
        fc.array(fc.record({ dodaj: fc.boolean(), i: fc.integer({ min: 1, max: 5 }) }), {
          maxLength: 12,
        }),
        (kroki) => {
          let h = nowaHistoria(p0);
          for (const k of kroki) {
            const w = wykonaj(
              h,
              k.dodaj ? op.setTranche(transza(k.i)) : op.removeTranche(`tr-${k.i}`),
              CZAS,
            );
            if (w.ok) h = w.wartosc;
          }
          expect(ProjektSchemat.safeParse(h.projekt).success).toBe(true);
          const lista = h.projekt.costs?.tranches;
          expect(lista === undefined || lista.length > 0).toBe(true);
          while (h.projekt.history.length > p0.history.length) h = cofnij(h);
          expect(h.projekt).toEqual(p0);
        },
      ),
      { numRuns: 40 },
    );
  });

  it('dodanie i usunięcie dowolnej przegrody zostawia projekt bez energy', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 20 }), (n) => {
        const ids = Array.from({ length: n }, (_, i) => przegroda(i + 1));
        const p = zastosujWszystkie(projektDemo(), ...ids.map(op.setPartition));
        const z = zastosujWszystkie(p, ...ids.map((x) => op.removePartition(x.id)));
        expect(bezHistorii(z)).toEqual(bezHistorii(projektDemo()));
      }),
      { numRuns: 20 },
    );
  });
});
