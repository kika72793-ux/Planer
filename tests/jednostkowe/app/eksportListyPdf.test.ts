import { describe, expect, it } from 'vitest';
import { ostrzezenieEksportuListyPdf } from '@/app/eksportRodo';

const checks = {
  state: {
    a: { status: 'done' as const, who: 'Jan' },
    b: { notes: 'Zadzwonić' },
    c: { status: 'done' as const, on: '2027-01-01' },
  },
  custom: [],
};

describe('ostrzezenieEksportuListyPdf (E21-06b)', () => {
  it('brak checks albo wpisów z „kto”/notatką → null', () => {
    expect(ostrzezenieEksportuListyPdf(undefined, null)).toBeNull();
    expect(
      ostrzezenieEksportuListyPdf({ state: { c: checks.state.c }, custom: [] }, null),
    ).toBeNull();
  });

  it('całość liczy wszystkie wpisy z danymi osobowymi', () => {
    const t = ostrzezenieEksportuListyPdf(checks, null);
    expect(t).toContain('(2)');
    expect(t).toContain('RODO');
  });

  it('zakres ogranicza wpisy do wybranych punktów', () => {
    expect(ostrzezenieEksportuListyPdf(checks, new Set(['c']))).toBeNull();
    expect(ostrzezenieEksportuListyPdf(checks, new Set(['a', 'c']))).toContain('(1)');
  });
});
