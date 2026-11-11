import { describe, expect, it } from 'vitest';
import type { StanBudzetuEtapu } from '@/koszty/budzet';
import {
  filtrujWydatki,
  noweIdWydatku,
  PUSTY_FILTR_WYDATKOW,
  slupki,
  wysokoscSlupka,
  type Wydatek,
} from '@/app/wydatkiUi';

const w = (id: string, date: string, stageId = 'stan-zero'): Wydatek => ({
  id,
  date,
  stageId,
  kind: 'expense',
  amount: 100,
  includesVat: true,
  description: id,
  photos: [],
});

const etap = (e: string, plan: number | null, wydatki: number): StanBudzetuEtapu => ({
  etap: e,
  znany: true,
  plan: plan === null ? null : { kwotaGr: plan, zrodlo: 'reczny' },
  wydatkiGr: wydatki,
  wydatkow: 1,
  zwrotow: 0,
  odchylenieGr: plan === null ? null : wydatki - plan,
  odchylenieBp: null,
  zakonczony: false,
  niepelny: false,
});

describe('sekcja wydatków — logika (E17-03b)', () => {
  it('filtr: etap i daty; najnowsze pierwsze', () => {
    const l = [w('a', '2027-01-01'), w('b', '2027-02-01', 'dach'), w('c', '2027-02-01')];
    expect(filtrujWydatki(l, PUSTY_FILTR_WYDATKOW).map((x) => x.id)).toEqual(['c', 'b', 'a']);
    expect(filtrujWydatki(l, { ...PUSTY_FILTR_WYDATKOW, etap: 'dach' }).map((x) => x.id)).toEqual([
      'b',
    ]);
    expect(
      filtrujWydatki(l, { ...PUSTY_FILTR_WYDATKOW, od: '2027-02-01' }).map((x) => x.id),
    ).toEqual(['c', 'b']);
    expect(
      filtrujWydatki(l, { ...PUSTY_FILTR_WYDATKOW, doDnia: '2027-01-31' }).map((x) => x.id),
    ).toEqual(['a']);
  });

  it('id wydatku jest losowe', () => {
    expect(noweIdWydatku([])).toMatch(/^wydatek-[a-z0-9]{8}$/);
    expect(noweIdWydatku([])).not.toBe(noweIdWydatku([]));
  });

  it('wysokość słupka: proporcjonalna do groszy, ujemne i zerowe = 0, dodatnie ≥ 1 px', () => {
    expect(wysokoscSlupka(500, 1000, 140)).toBe(70);
    expect(wysokoscSlupka(1000, 1000, 140)).toBe(140);
    expect(wysokoscSlupka(1, 1_000_000, 140)).toBe(1);
    expect(wysokoscSlupka(-5, 1000, 140)).toBe(0);
    expect(wysokoscSlupka(5, 0, 140)).toBe(0);
  });

  it('słupki: wspólna skala, przekroczenie tylko ponad planem, etapy puste pominięte', () => {
    const r = slupki(
      [etap('a', 1000, 500), etap('b', 400, 800), etap('c', null, 0), etap('d', 0, 0)],
      100,
    );
    expect(r.maksGr).toBe(1000);
    expect(r.slupki.map((s) => s.etap)).toEqual(['a', 'b']);
    const b = r.slupki[1];
    expect([b?.planPx, b?.wydatkiPx, b?.przekroczenieGr, b?.przekroczeniePx]).toEqual([
      40, 80, 400, 40,
    ]);
    expect(r.slupki[0]?.przekroczenieGr).toBe(0);
  });
});
