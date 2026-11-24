import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { cofnij, nowaHistoria, ponow, wykonaj } from '@/projekt/historia';
import { zastosuj } from '@/projekt/operacje';
import type { PlanMiejscowy, Projekt } from '@/projekt/schemat';

// E4-08, ADR-030: ustalenia MPZP/WZ zapisane w projekcie, zmieniane operacją setLocalPlan.
const CZAS = new Date('2026-10-30T12:00:00Z');

const PLAN: PlanMiejscowy = {
  kind: 'MPZP',
  reference: 'Uchwała TEST/1 (fikcyjna)',
  date: '2026-01-15',
  maxCoverage: 3000,
  buildingLines: [
    { edge: 0, distance: 6000 },
    { edge: 1, distance: 4000 },
  ],
};

function zastosujOk(projekt: Projekt, op: unknown): Projekt {
  const w = zastosuj(projekt, op, CZAS);
  if (!w.ok) throw new Error(w.blad.komunikaty.join('\n'));
  return w.wartosc.projekt;
}

const zPlanem = () => zastosujOk(projektDemo(), { type: 'setLocalPlan', plan: PLAN });

describe('setLocalPlan', () => {
  it('ustawia i usuwa plan; jedna operacja = jedno cofnięcie', () => {
    let stan = nowaHistoria(projektDemo());
    const w = wykonaj(stan, { type: 'setLocalPlan', plan: PLAN }, CZAS);
    if (!w.ok) throw new Error('odrzucona');
    stan = w.wartosc;
    expect(stan.projekt.site.rules.local).toEqual(PLAN);
    expect(stan.projekt.history.at(-1)?.op.type).toBe('setLocalPlan');
    stan = cofnij(stan);
    expect(stan.projekt.site.rules.local).toBeUndefined();
    stan = ponow(stan);
    expect(stan.projekt.site.rules.local).toEqual(PLAN);
    const bez = zastosujOk(stan.projekt, { type: 'setLocalPlan', plan: null });
    expect('local' in bez.site.rules).toBe(false);
  });

  it('nadpisanie działa tylko w danym projekcie — drugi projekt bez zmian', () => {
    const pierwszy = projektDemo();
    const drugi = projektDemo();
    const zmieniony = zastosujOk(pierwszy, { type: 'setLocalPlan', plan: PLAN });
    expect(zmieniony.site.rules.local?.maxCoverage).toBe(3000);
    expect(pierwszy.site.rules.local).toBeUndefined();
    expect(drugi).toEqual(projektDemo());
  });

  it.each([
    [{ ...PLAN, maxCoverage: 30.5 }, 'maxCoverage'],
    [{ ...PLAN, maxCoverage: 10_001 }, 'maxCoverage'],
    [{ ...PLAN, maxHeight: 0 }, 'maxHeight'],
    [{ ...PLAN, minRoofPitch: 4000, maxRoofPitch: 3000 }, 'minRoofPitch'],
    [{ ...PLAN, minIntensity: 7000, maxIntensity: 6000 }, 'minIntensity'],
    [{ ...PLAN, date: '2026-02-30' }, 'date'],
    [{ ...PLAN, kind: 'WT' }, 'kind'],
    [
      {
        ...PLAN,
        buildingLines: [
          { edge: 0, distance: 1 },
          { edge: 0, distance: 2 },
        ],
      },
      'edge',
    ],
    [{ ...PLAN, buildingLines: [{ edge: 0, distance: 1.5 }] }, 'distance'],
  ])('odrzuca niepoprawne dane (%#)', (plan, pole) => {
    const w = zastosuj(projektDemo(), { type: 'setLocalPlan', plan }, CZAS);
    expect(w.ok).toBe(false);
    expect(w.ok ? '' : w.blad.komunikaty.join('\n')).toContain(pole);
  });

  it('odrzuca linię zabudowy przy nieistniejącym boku (walidacja wyniku)', () => {
    const plan = { ...PLAN, buildingLines: [{ edge: 4, distance: 1000 }] };
    const w = zastosuj(projektDemo(), { type: 'setLocalPlan', plan }, CZAS);
    expect(!w.ok && w.blad.kod).toBe('niepoprawny-wynik');
    expect(w.ok ? '' : w.blad.komunikaty.join()).toContain('nie ma boku 4');
  });
});

describe('linie zabudowy a zmiany granicy', () => {
  const linie = (p: Projekt) => p.site.rules.local?.buildingLines;

  it('wstawienie wierzchołka przenumerowuje boki jak drogę', () => {
    const p = zastosujOk(zPlanem(), { type: 'insertVertex', index: 1, point: [10000, -1000] });
    expect(linie(p)).toEqual([
      { edge: 0, distance: 6000 },
      { edge: 2, distance: 4000 },
    ]);
  });

  it('usunięcie wierzchołka scala boki — zostaje dalsza linia', () => {
    const p = zastosujOk(zPlanem(), { type: 'removeVertex', index: 1 });
    expect(linie(p)).toEqual([{ edge: 0, distance: 6000 }]);
    const q = zastosujOk(zPlanem(), { type: 'removeVertex', index: 0 });
    // Boki 3 (W) i 0 (S) łączą się w nowy bok 2; bok 1 (E) staje się bokiem 0.
    expect(linie(q)).toEqual([
      { edge: 0, distance: 4000 },
      { edge: 2, distance: 6000 },
    ]);
    const r = zastosujOk(zPlanem(), { type: 'removeVertex', index: 3 });
    expect(linie(r)).toEqual(PLAN.buildingLines);
  });

  it('bez planu zmiany wierzchołków działają jak dotąd', () => {
    const p = zastosujOk(projektDemo(), { type: 'removeVertex', index: 1 });
    expect(p.site.rules.local).toBeUndefined();
  });

  it('nowa granica (setBoundary, setParcel) usuwa linie, wartości planu zostają', () => {
    const granica = [
      [0, 0],
      [30000, 0],
      [0, 30000],
    ];
    const p = zastosujOk(zPlanem(), { type: 'setBoundary', boundary: granica });
    expect(p.site.rules.local).toMatchObject({ maxCoverage: 3000, buildingLines: [] });
    const q = zastosujOk(zPlanem(), {
      type: 'setParcel',
      boundary: granica,
      parcelId: 'x',
      origin2180: [1, 2],
      north: 0,
    });
    expect(linie(q)).toEqual([]);
    const bez = zastosujOk(projektDemo(), { type: 'setBoundary', boundary: granica });
    expect(bez.site.rules.local).toBeUndefined();
    const bezParcel = zastosujOk(projektDemo(), {
      type: 'setParcel',
      boundary: granica,
      parcelId: 'x',
      origin2180: [1, 2],
      north: 0,
    });
    expect(bezParcel.site.rules.local).toBeUndefined();
  });
});
