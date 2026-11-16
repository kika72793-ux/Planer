import { applyPatches } from 'immer';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { cofnij, nowaHistoria, ponow, wykonaj } from '@/projekt/historia';
import { zastosuj } from '@/projekt/operacje';
import type { Notowanie, Projekt, Sklep } from '@/projekt/schemat';

// E18-01b (ADR-047): operacje bazy cen — sklepy, notowania, zakupy, import.

const CZAS = new Date('2026-11-16T12:00:00.000Z');

const sklep = (id: string, nad: Partial<Sklep> = {}): Sklep => ({
  id,
  name: `Sklep ${id}`,
  region: 'PL',
  kind: 'store',
  ...nad,
});

const notowanie = (id: string, shopId: string, nad: Partial<Notowanie> = {}): Notowanie => ({
  id,
  target: { kind: 'material', id: 'cement' },
  shopId,
  amount: 2599,
  includesVat: true,
  unit: 'opak',
  date: '2026-11-01',
  source: { kind: 'shelf' },
  ...nad,
});

/** Wykonanie + cofnij (`toEqual`) + ponów + łatki odwrotne. */
function wykonajICofnij(p: Projekt, op: unknown): Projekt {
  const w = wykonaj(nowaHistoria(p), op, CZAS);
  if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
  const cofniety = cofnij(w.wartosc);
  expect(cofniety.projekt).toEqual(p);
  expect(ponow(cofniety).projekt).toEqual(w.wartosc.projekt);
  const z = zastosuj(p, op, CZAS);
  if (!z.ok) throw new Error('zastosuj');
  expect(applyPatches(z.wartosc.projekt, z.wartosc.latkiOdwrotne)).toEqual(p);
  return w.wartosc.projekt;
}

const odrzuc = (p: Projekt, op: unknown) => {
  const w = zastosuj(p, op, CZAS);
  if (w.ok) throw new Error('operacja przyjęta');
  return w.blad;
};

const z = (p: Projekt) => {
  if (!p.costs) throw new Error('brak kosztorysu');
  return p.costs;
};

const PLAN = { type: 'setCostPlan', plan: { priceSetId: 'ceny-pl', region: '14' } };

function zKosztorysem(): Projekt {
  return wykonajICofnij(projektDemo(), PLAN);
}

function zeSklepem(): Projekt {
  return wykonajICofnij(zKosztorysem(), { type: 'setShop', shop: sklep('s1') });
}

describe('operacje bazy cen (ADR-047)', () => {
  it('setShop dodaje i zastępuje po id w miejscu', () => {
    let p = zeSklepem();
    p = wykonajICofnij(p, { type: 'setShop', shop: sklep('s2') });
    p = wykonajICofnij(p, { type: 'setShop', shop: sklep('s1', { name: 'Zmiana' }) });
    expect(z(p).shops?.map((s) => [s.id, s.name])).toEqual([
      ['s1', 'Zmiana'],
      ['s2', 'Sklep s2'],
    ]);
  });

  it('setPriceQuote dodaje i zastępuje; removePriceQuote usuwa bez kaskady', () => {
    let p = zeSklepem();
    p = wykonajICofnij(p, { type: 'setPriceQuote', quote: notowanie('n1', 's1') });
    p = wykonajICofnij(p, { type: 'setPriceQuote', quote: notowanie('n1', 's1', { amount: 1 }) });
    expect(z(p).quotes).toHaveLength(1);
    expect(z(p).quotes?.[0]?.amount).toBe(1);
    p = wykonajICofnij(p, {
      type: 'setPriceOverride',
      itemId: 'beton-c20',
      price: { amount: 5, includesVat: true, date: '2026-11-02', quoteId: 'n1' },
    });
    p = wykonajICofnij(p, { type: 'removePriceQuote', quoteId: 'n1' });
    expect(z(p).quotes).toEqual([]);
    expect(z(p).prices['beton-c20']?.quoteId).toBe('n1');
  });

  it('setPurchase ustawia i usuwa decyzję (null)', () => {
    let p = zeSklepem();
    const zakup = { shopId: 's1', quantity: 12, usage: { qty: 3, per: 2 }, bought: false };
    p = wykonajICofnij(p, { type: 'setPurchase', materialId: 'cement', purchase: zakup });
    expect(z(p).purchases).toEqual({ cement: zakup });
    p = wykonajICofnij(p, { type: 'setPurchase', materialId: 'cement', purchase: null });
    expect(z(p).purchases).toEqual({});
  });

  it('removeShop z 50 notowaniami: kaskada i pełne cofnięcie (kolejność, shopId zakupów)', () => {
    let p = wykonajICofnij(zeSklepem(), { type: 'setShop', shop: sklep('s2') });
    const quotes = Array.from({ length: 100 }, (_, i) =>
      notowanie(`n${i}`, i % 2 === 0 ? 's1' : 's2'),
    );
    p = wykonajICofnij(p, { type: 'mergePriceBook', shops: [], quotes });
    p = wykonajICofnij(p, {
      type: 'setPurchase',
      materialId: 'cement',
      purchase: { shopId: 's1', quantity: 2 },
    });
    p = wykonajICofnij(p, {
      type: 'setPurchase',
      materialId: 'piasek',
      purchase: { shopId: 's2' },
    });
    const po = wykonajICofnij(p, { type: 'removeShop', shopId: 's1' });
    expect(z(po).shops?.map((s) => s.id)).toEqual(['s2']);
    expect(z(po).quotes).toHaveLength(50);
    expect(z(po).quotes?.every((q) => q.shopId === 's2')).toBe(true);
    expect(z(po).purchases).toEqual({ cement: { quantity: 2 }, piasek: { shopId: 's2' } });
  });

  it('mergePriceBook dodaje i zastępuje po id; jeden wpis historii', () => {
    const p = zeSklepem();
    const w = wykonaj(
      nowaHistoria(p),
      {
        type: 'mergePriceBook',
        shops: [sklep('s1', { name: 'Nowa' }), sklep('s3')],
        quotes: [notowanie('n1', 's3')],
      },
      CZAS,
    );
    if (!w.ok) throw new Error('merge');
    expect(w.wartosc.projekt.history).toHaveLength(p.history.length + 1);
    expect(z(w.wartosc.projekt).shops?.map((s) => s.name)).toEqual(['Nowa', 'Sklep s3']);
    wykonajICofnij(p, { type: 'mergePriceBook', shops: [sklep('s3')], quotes: [] });
  });

  it('mergePriceBook z 2000 notowań < 100 ms, cofnięcie pełne', () => {
    const p = zeSklepem();
    const quotes = Array.from({ length: 2000 }, (_, i) => notowanie(`n${i}`, 's1'));
    // Najlepszy z 5 przebiegów (rozgrzewka JIT, hałas współbieżnych testów i pokrycia).
    let najlepszy = Infinity;
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      const r = zastosuj(p, { type: 'mergePriceBook', shops: [], quotes }, CZAS);
      najlepszy = Math.min(najlepszy, performance.now() - t0);
      expect(r.ok).toBe(true);
    }
    expect(najlepszy).toBeLessThan(100);
    wykonajICofnij(p, { type: 'mergePriceBook', shops: [], quotes });
  });

  it('setCostPlan(null) + cofnij przywraca bazę cen', () => {
    let p = zeSklepem();
    p = wykonajICofnij(p, { type: 'setPriceQuote', quote: notowanie('n1', 's1') });
    wykonajICofnij(p, { type: 'setCostPlan', plan: null });
  });

  it('bez kosztorysu: „Najpierw utwórz kosztorys”', () => {
    const p = projektDemo();
    const ops = [
      { type: 'setShop', shop: sklep('s1') },
      { type: 'removeShop', shopId: 's1' },
      { type: 'setPriceQuote', quote: notowanie('n1', 's1') },
      { type: 'removePriceQuote', quoteId: 'n1' },
      { type: 'setPurchase', materialId: 'cement', purchase: null },
      { type: 'mergePriceBook', shops: [], quotes: [] },
    ];
    for (const op of ops) {
      const b = odrzuc(p, op);
      expect(b.kod).toBe('brak-kosztorysu');
      expect(b.komunikaty).toEqual(['Najpierw utwórz kosztorys']);
    }
  });

  it('odrzuca nieznany sklep i notowanie', () => {
    const p = zeSklepem();
    expect(odrzuc(p, { type: 'removeShop', shopId: 'brak' }).kod).toBe('brak-w-kosztorysie');
    expect(odrzuc(p, { type: 'removePriceQuote', quoteId: 'brak' }).kod).toBe('brak-w-kosztorysie');
    expect(odrzuc(p, { type: 'setPriceQuote', quote: notowanie('n1', 'brak') }).kod).toBe(
      'brak-w-kosztorysie',
    );
    expect(
      odrzuc(p, { type: 'setPurchase', materialId: 'cement', purchase: { shopId: 'brak' } }).kod,
    ).toBe('brak-w-kosztorysie');
    expect(
      odrzuc(p, { type: 'mergePriceBook', shops: [], quotes: [notowanie('n1', 'brak')] }).kod,
    ).toBe('brak-w-kosztorysie');
  });

  it('limity: 2001 notowań i 13 sklepów odrzucone z przyczyną, projekt bez zmian', () => {
    const p = zeSklepem();
    const quotes = Array.from({ length: 2001 }, (_, i) => notowanie(`n${i}`, 's1'));
    const b = odrzuc(p, { type: 'mergePriceBook', shops: [], quotes });
    expect(b.komunikaty.join(' ')).toContain('Najwyżej 2000 notowań');
    const sklepy = Array.from({ length: 12 }, (_, i) => sklep(`x${i}`));
    const b2 = odrzuc(p, { type: 'mergePriceBook', shops: sklepy, quotes: [] });
    expect(b2.komunikaty.join(' ')).toContain('Najwyżej 12 sklepów');
    const cel = zastosuj(p, { type: 'setShop', shop: sklep('s1', { name: 'ok' }) }, CZAS);
    expect(cel.ok).toBe(true);
  });
});
