import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  krokGestu,
  STAN_POCZATKOWY,
  utworzDotyk,
  type EfektGestu,
  type StanGestu,
  type ZdarzenieGestu,
} from '@/widok2d/gesty';
import {
  CEL_DOTYKU_PX,
  CZAS_PODWOJNEGO_MS,
  CZAS_PRZYTRZYMANIA_MS,
  GESTY_ROZSZERZONE,
  PROG_RUCHU_PX,
} from '@/widok2d/gestyProgi';

type Wejscie = [ZdarzenieGestu['typ'], number, [number, number], number];

/** Przepuszcza zdarzenia przez automat; zwraca końcowy stan i listę efektów. */
function graj(zdarzenia: Wejscie[], start: StanGestu = STAN_POCZATKOWY) {
  let stan = start;
  const efekty: EfektGestu[] = [];
  for (const [typ, id, p, t] of zdarzenia) {
    const [nowy, e] = krokGestu(stan, { typ, id, p, t });
    stan = nowy;
    efekty.push(e);
  }
  return { stan, efekty };
}

describe('progi rozpoznawania', () => {
  it('stała GESTY_ROZSZERZONE jest włączona, a cel dotyku ma 44 px', () => {
    expect(GESTY_ROZSZERZONE).toBe(true);
    expect(CEL_DOTYKU_PX).toBe(44);
  });

  it('ruch 7 px to jeszcze stuknięcie, 8 px — już przeciągnięcie', () => {
    expect(PROG_RUCHU_PX).toBe(8);
    const a = graj([
      ['dol', 1, [0, 0], 0],
      ['ruch', 1, [7, 0], 10],
      ['gora', 1, [7, 0], 20],
    ]);
    expect(a.efekty.at(-1)).toBe('stuknij');
    const b = graj([
      ['dol', 1, [0, 0], 0],
      ['ruch', 1, [8, 0], 10],
      ['gora', 1, [8, 0], 20],
    ]);
    expect(b.efekty.at(-1)).toBeNull();
    expect(b.stan.faza).toBe('brak');
  });

  it('przytrzymanie: 499 ms nic, 500 ms otwiera menu, a puszczenie po menu nie jest stuknięciem', () => {
    const start = graj([['dol', 1, [5, 5], 100]]).stan;
    expect(krokGestu(start, { typ: 'czas', id: 1, p: [5, 5], t: 599 })[1]).toBeNull();
    const [menu, efekt] = krokGestu(start, { typ: 'czas', id: 1, p: [5, 5], t: 600 });
    expect(efekt).toBe('przytrzymaj');
    expect(menu.faza).toBe('menu');
    expect(krokGestu(menu, { typ: 'czas', id: 1, p: [5, 5], t: 900 })[1]).toBeNull();
    expect(krokGestu(menu, { typ: 'gora', id: 1, p: [5, 5], t: 950 })[1]).toBeNull();
  });

  it('po ruchu ≥ 8 px przytrzymanie nie otwiera menu', () => {
    const { stan } = graj([
      ['dol', 1, [0, 0], 0],
      ['ruch', 1, [0, 9], 100],
    ]);
    expect(krokGestu(stan, { typ: 'czas', id: 1, p: [0, 9], t: 700 })[1]).toBeNull();
  });
});

describe('dwa wskaźniki i anulowanie', () => {
  it('drugi palec anuluje przeciąganie i przechodzi w szczypanie bez stuknięć', () => {
    const { stan, efekty } = graj([
      ['dol', 1, [0, 0], 0],
      ['ruch', 1, [20, 0], 10],
      ['dol', 2, [60, 0], 20],
      ['ruch', 2, [80, 0], 30],
      ['gora', 2, [80, 0], 40],
      ['gora', 1, [20, 0], 50],
    ]);
    expect(efekty[2]).toBe('anuluj-przeciaganie');
    expect(efekty.filter((e) => e === 'stuknij' || e === 'podwojne')).toEqual([]);
    expect(stan.faza).toBe('brak');
    expect(stan.palce).toBe(0);
  });

  it('drugi palec w trakcie przytrzymania przerywa menu', () => {
    const start = graj([
      ['dol', 1, [0, 0], 0],
      ['dol', 2, [50, 0], 100],
    ]).stan;
    expect(krokGestu(start, { typ: 'czas', id: 1, p: [0, 0], t: 700 })[1]).toBeNull();
  });

  it('trzeci palec nie ponawia anulowania; anuluj zeruje stan', () => {
    const { efekty } = graj([
      ['dol', 1, [0, 0], 0],
      ['dol', 2, [50, 0], 5],
      ['dol', 3, [90, 0], 6],
    ]);
    expect(efekty[2]).toBeNull();
    const [stan, e] = krokGestu(graj([['dol', 1, [0, 0], 0]]).stan, {
      typ: 'anuluj',
      id: 1,
      p: [0, 0],
      t: 10,
    });
    expect(stan).toEqual(STAN_POCZATKOWY);
    expect(e).toBe('anuluj-przeciaganie');
    expect(krokGestu(STAN_POCZATKOWY, { typ: 'anuluj', id: 1, p: [0, 0], t: 1 })[1]).toBeNull();
  });
});

describe('podwójne stuknięcie', () => {
  const dwaStuknieciaCo = (przerwa: number, odleglosc = 0) =>
    graj([
      ['dol', 1, [10, 10], 0],
      ['gora', 1, [10, 10], 40],
      ['dol', 1, [10 + odleglosc, 10], 40 + przerwa],
      ['gora', 1, [10 + odleglosc, 10], 80 + przerwa],
    ]).efekty;

  it('w limicie czasu i odległości to podwójne, potem kolejne zaczyna od nowa', () => {
    expect(CZAS_PODWOJNEGO_MS).toBe(300);
    expect(dwaStuknieciaCo(100).at(-1)).toBe('podwojne');
    const trzy = graj([
      ['dol', 1, [10, 10], 0],
      ['gora', 1, [10, 10], 40],
      ['dol', 1, [10, 10], 100],
      ['gora', 1, [10, 10], 140],
      ['dol', 1, [10, 10], 200],
      ['gora', 1, [10, 10], 240],
    ]).efekty;
    expect(trzy.filter((e) => e === 'podwojne')).toHaveLength(1);
    expect(trzy.at(-1)).toBe('stuknij');
  });

  it('zbyt późno albo zbyt daleko — dwa pojedyncze stuknięcia', () => {
    expect(dwaStuknieciaCo(400).at(-1)).toBe('stuknij');
    expect(dwaStuknieciaCo(100, 60).at(-1)).toBe('stuknij');
  });
});

describe('utworzDotyk (czasomierz przytrzymania)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('po 500 ms bez ruchu woła naPrzytrzymanie z punktem startu', () => {
    const wywolanie = vi.fn();
    const d = utworzDotyk(wywolanie);
    d.krok('dol', 1, [30, 40], performance.now());
    vi.advanceTimersByTime(CZAS_PRZYTRZYMANIA_MS - 1);
    expect(wywolanie).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(wywolanie).toHaveBeenCalledWith([30, 40]);
    d.zatrzymaj();
  });

  it('drżenie palca (ruch < 8 px) nie odwołuje przytrzymania', () => {
    const wywolanie = vi.fn();
    const d = utworzDotyk(wywolanie);
    d.krok('dol', 1, [0, 0], performance.now());
    vi.advanceTimersByTime(100);
    d.krok('ruch', 1, [3, 0], performance.now());
    vi.advanceTimersByTime(CZAS_PRZYTRZYMANIA_MS);
    expect(wywolanie).toHaveBeenCalledWith([0, 0]);
    d.zatrzymaj();
  });

  it('ruch, puszczenie albo drugi palec odwołują przytrzymanie', () => {
    const wywolanie = vi.fn();
    const d = utworzDotyk(wywolanie);
    d.krok('dol', 1, [0, 0], performance.now());
    d.krok('ruch', 1, [20, 0], performance.now());
    vi.advanceTimersByTime(1000);
    d.krok('gora', 1, [20, 0], performance.now());
    d.krok('dol', 1, [0, 0], performance.now());
    d.krok('dol', 2, [50, 0], performance.now());
    vi.advanceTimersByTime(1000);
    expect(wywolanie).not.toHaveBeenCalled();
  });
});
