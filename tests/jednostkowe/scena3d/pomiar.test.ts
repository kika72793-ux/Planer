import { describe, expect, it } from 'vitest';
import { czyDiagnostyka, POJEMNOSC_POMIARU, PomiarKlatek } from '@/scena3d/pomiar';

describe('PomiarKlatek', () => {
  it('bez próbek: zerowa liczba i wartości null', () => {
    expect(new PomiarKlatek().statystyki()).toEqual({ probki: 0, klS: null, p50: null, p95: null });
  });
  it('kl./s z średniego czasu, percentyle metodą najbliższej rangi', () => {
    const p = new PomiarKlatek();
    for (let i = 1; i <= 20; i++) p.dodaj(i);
    const s = p.statystyki();
    expect(s.probki).toBe(20);
    expect(s.klS).toBeCloseTo(1000 / 10.5);
    expect(s.p50).toBe(10); // ⌈0,5 · 20⌉ = 10 → dziesiąta
    expect(s.p95).toBe(19); // ⌈0,95 · 20⌉ = 19
  });
  it('odrzuca ≤ 0, > 1000 ms i nie-liczby', () => {
    const p = new PomiarKlatek();
    for (const v of [0, -1, 1001, NaN, Infinity]) p.dodaj(v);
    expect(p.probki).toBe(0);
    p.dodaj(1000);
    expect(p.probki).toBe(1);
  });
  it('bufor pierścieniowy trzyma ostatnie próbki; okno ogranicza do najnowszych', () => {
    const p = new PomiarKlatek();
    for (let i = 1; i <= POJEMNOSC_POMIARU + 10; i++) p.dodaj(i % 1000 || 1);
    expect(p.probki).toBe(POJEMNOSC_POMIARU);
    const q = new PomiarKlatek(4);
    [1, 2, 3, 4, 5, 6].forEach((v) => q.dodaj(v));
    expect(q.statystyki().probki).toBe(4);
    expect(q.statystyki()).toMatchObject({ p50: 4, p95: 6 });
    expect(q.statystyki(2)).toMatchObject({ probki: 2, p50: 5, p95: 6 });
  });
  it('zeruj czyści pomiar', () => {
    const p = new PomiarKlatek();
    p.dodaj(16);
    p.zeruj();
    expect(p.statystyki().probki).toBe(0);
    p.dodaj(10);
    expect(p.statystyki().klS).toBeCloseTo(100);
  });
});

describe('czyDiagnostyka', () => {
  it('włącza tylko diagnostyka=1', () => {
    expect(czyDiagnostyka('?diagnostyka=1')).toBe(true);
    expect(czyDiagnostyka('?a=b&diagnostyka=1')).toBe(true);
    for (const s of ['', '?', '?diagnostyka=0', '?diagnostyka', '?diagnostyka=tak', '?x=1']) {
      expect(czyDiagnostyka(s)).toBe(false);
    }
  });
});
