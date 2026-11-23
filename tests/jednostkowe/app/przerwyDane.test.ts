import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operacjeZaplanujZPrzerwami, wczytajPrzerwyUi } from '@/app/przerwyDane';
import { operacjeZaplanuj } from '@/budowa/operacje';
import { wczytajProces } from '@/budowa/proces';
import type { PrzerwaObowiazujaca } from '@/budowa/przerwy';
import type { Projekt } from '@/projekt/schemat';
import procesDane from '../../../dane/budowa/proces.json';

const KATALOG = new URL('../../wzorcowe/', import.meta.url);
const bazowy = JSON.parse(
  readFileSync(new URL('budowa-plan.planer.json', KATALOG), 'utf8'),
) as Projekt;
const oczekiwane = JSON.parse(
  readFileSync(new URL('../budowa/przerwy/przerwy-plan.oczekiwane.json', import.meta.url), 'utf8'),
) as { plan: Record<string, [string, string]>; bezPrzerw: Record<string, [string, string]> };

const przerwa = (po: string, przed: string, dni: number): PrzerwaObowiazujaca => ({
  po,
  przed,
  dni,
  zrodlo: 'karta',
});
const PRZERWY = new Map([
  ['a', przerwa('lawy-fundamentowe', 'sciany-fundamentowe', 10)],
  ['b', przerwa('plyta-posadzkowa', 'mury-parteru', 14)],
  ['c', przerwa('strop-nad-parterem', 'mury-pietra', 7)],
]);

const planyZ = (op: unknown) =>
  new Map(
    (
      op as {
        ops: { type: string; stepId: string; step: { planStart: string; planEnd: string } }[];
      }
    ).ops
      .filter((o) => o.type === 'setConstructionStep')
      .map((o) => [o.stepId, [o.step.planStart, o.step.planEnd]] as const),
  );

describe('operacjeZaplanujZPrzerwami (E22-01c)', async () => {
  const w = await wczytajProces(() => Promise.resolve(procesDane));
  if (!w.ok) throw new Error('proces');
  const proces = w.wartosc;

  it('bez przerw — dokładnie operacjeZaplanuj', () => {
    expect(operacjeZaplanujZPrzerwami(proces, bazowy, '2027-03-01', undefined)).toEqual(
      operacjeZaplanuj(proces, bazowy, '2027-03-01'),
    );
    expect(operacjeZaplanujZPrzerwami(proces, bazowy, '2027-03-01', new Map())).toEqual(
      operacjeZaplanuj(proces, bazowy, '2027-03-01'),
    );
  });

  it('z przerwami — daty planu = oczekiwane (bez rezerwy), ta sama liczba operacji', () => {
    const z = operacjeZaplanujZPrzerwami(proces, bazowy, '2027-03-01', PRZERWY);
    const bez = operacjeZaplanuj(proces, bazowy, '2027-03-01');
    expect(z.ok && bez.ok).toBe(true);
    if (!z.ok || !bez.ok) return;
    const plany = planyZ(z.wartosc);
    expect(plany.size).toBe(planyZ(bez.wartosc).size);
    for (const id of ['sciany-fundamentowe', 'mury-parteru', 'mury-pietra']) {
      expect(plany.get(id)?.[0]).toBe(oczekiwane.plan[id]?.[0]);
    }
    expect(plany.get('lawy-fundamentowe')).toEqual(oczekiwane.bezPrzerw['lawy-fundamentowe']);
  });

  it('błąd operacji bazowej przechodzi bez zmian', () => {
    expect(operacjeZaplanujZPrzerwami(proces, bazowy, 'zła', PRZERWY).ok).toBe(false);
  });
});

describe('wczytajPrzerwyUi', () => {
  it('dane produkcyjne: przerwy bez wartości dni nie obowiązują', async () => {
    const proces = await wczytajProces(() => Promise.resolve(procesDane));
    if (!proces.ok) throw new Error('proces');
    const w = await wczytajPrzerwyUi(proces.wartosc);
    expect(w).not.toBeNull();
    expect(w?.dane.przerwy.length).toBeGreaterThan(0);
    expect(w?.obowiazujace(bazowy).size).toBe(0);
  });
});
