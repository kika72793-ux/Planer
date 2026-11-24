import { describe, expect, it } from 'vitest';
import { ostrzezenieEksportu } from '@/app/eksportRodo';
import {
  brakiTranszy,
  noweIdTranszy,
  noweIdZmiany,
  parsujRoznice,
  zDowodem,
  zWymaganiem,
} from '@/app/finanseUi';
import { nazwaPlikuCsv } from '@/app/kosztorysUi';
import type { Transza } from '@/projekt/schemat';

/* E22-03b — czyste funkcje panelu „Finanse budowy”. */

const T: Transza = { id: 'tr-1', name: 'T', stages: ['stan-zero'], amount: 100 };

describe('parsujRoznice', () => {
  it('znak, przecinek, spacje tysięcy', () => {
    expect(parsujRoznice('-3 000,50')).toEqual({ ok: true, wartosc: -300050 });
    expect(parsujRoznice('−12')).toEqual({ ok: true, wartosc: -1200 });
    expect(parsujRoznice('+120,5')).toEqual({ ok: true, wartosc: 12050 });
    expect(parsujRoznice('450')).toEqual({ ok: true, wartosc: 45000 });
  });
  it('zero, pusty tekst i ułamki groszy odrzucone', () => {
    expect(parsujRoznice('0').ok).toBe(false);
    expect(parsujRoznice('-0,00').ok).toBe(false);
    expect(parsujRoznice('').ok).toBe(false);
    expect(parsujRoznice('1,234').ok).toBe(false);
  });
});

describe('brakiTranszy', () => {
  const k = (
    b: Partial<{ faktury: number; zdjecia: number; wpisy: number; punkty: string[] }>,
  ) => ({
    brakuje: { faktury: 0, zdjecia: 0, wpisy: 0, punkty: [], ...b },
    usuniete: [],
    komplet: false,
  });
  it('odmienia liczebniki', () => {
    expect(brakiTranszy(k({ faktury: 1 }))).toEqual(['1 faktura']);
    expect(brakiTranszy(k({ faktury: 2, zdjecia: 5, wpisy: 3 }))).toEqual([
      '2 faktury',
      '5 zdjęć',
      '3 wpisy notatnika',
    ]);
  });
  it('punkty z nazwami, brak braków = pusta lista', () => {
    expect(brakiTranszy(k({ punkty: ['a', 'b'] }), (id) => id.toUpperCase())).toEqual([
      'punkty: A, B',
    ]);
    expect(brakiTranszy(k({}))).toEqual([]);
  });
});

describe('zDowodem / zWymaganiem', () => {
  it('dodaje i usuwa dowody; pusty obiekt znika', () => {
    const a = zDowodem(T, 'expenses', ['w-1']);
    expect(a.evidence).toEqual({ expenses: ['w-1'] });
    const b = zDowodem(a, 'photos', ['zdj-1']);
    expect(b.evidence).toEqual({ expenses: ['w-1'], photos: ['zdj-1'] });
    expect(zDowodem(zDowodem(b, 'photos', []), 'expenses', [])).toEqual(T);
  });
  it('wymagania: 0 i pusta lista usuwają pole', () => {
    const a = zWymaganiem(zWymaganiem(T, 'invoices', 2), 'checks', ['p']);
    expect(a.required).toEqual({ invoices: 2, checks: ['p'] });
    expect(zWymaganiem(zWymaganiem(a, 'invoices', 0), 'checks', [])).toEqual(T);
  });
});

describe('id i nazwa pliku', () => {
  it('id nie powtarza zajętych', () => {
    const id = noweIdTranszy([T]);
    expect(id).toMatch(/^transza-[a-z0-9]{8}$/);
    expect(noweIdZmiany([{ id }])).toMatch(/^zmiana-/);
  });
  it('plik CSV finansów', () => {
    expect(nazwaPlikuCsv('finanse', '123', '2028-09-15')).toBe(
      'kosztorys-123-2028-09-15-finanse.csv',
    );
  });
});

describe('ostrzezenieEksportu — dane finansowe', () => {
  const baza = { construction: undefined };
  it('transze, rata i zmiany dają ostrzeżenie; bez nich brak', () => {
    expect(ostrzezenieEksportu(baza)).toBeNull();
    const koszty = (c: object) => ({ ...baza, costs: { expenses: [], ...c } }) as never;
    expect(ostrzezenieEksportu(koszty({ loan: { installment: 1 } }))).toContain(
      'dane finansowe budowy',
    );
    expect(ostrzezenieEksportu(koszty({ tranches: [T] }))).toContain('transze kredytu');
    expect(ostrzezenieEksportu(koszty({ tranches: [] }))).toBeNull();
  });
  it('operacja z historii (także w batch) też ostrzega', () => {
    const wpis = (op: object) =>
      ({ ...baza, history: [{ op, at: '2028-01-01T00:00:00Z' }] }) as never;
    expect(ostrzezenieEksportu(wpis({ type: 'removeTranche', id: 'x' }))).toContain(
      'Historię zmian',
    );
    expect(
      ostrzezenieEksportu(wpis({ type: 'batch', ops: [{ type: 'setLoan', loan: null }] })),
    ).toContain('dane finansowe budowy');
  });
});
