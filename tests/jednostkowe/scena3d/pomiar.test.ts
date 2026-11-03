import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  czyDiagnostyka,
  NAJDLUZSZA_KLATKA_MS,
  NAJKROTSZA_KLATKA_MS,
  POJEMNOSC_POMIARU,
  PomiarKlatek,
} from '@/scena3d/pomiar';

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

describe('PomiarKlatek: wartości graniczne (E3-05)', () => {
  it('jedna próbka: kl./s, p50 i p95 to ta próbka', () => {
    const p = new PomiarKlatek();
    p.dodaj(25);
    expect(p.statystyki()).toEqual({ probki: 1, klS: 40, p50: 25, p95: 25 });
  });
  it('100 próbek 1…100 (w dowolnej kolejności): p50 = 50, p95 = 95, kl./s = 1000 / 50,5', () => {
    const p = new PomiarKlatek();
    for (let i = 0; i < 100; i++) p.dodaj(((i * 37) % 100) + 1); // permutacja 1…100
    const s = p.statystyki();
    expect(s.probki).toBe(100);
    expect(s.p50).toBe(50);
    expect(s.p95).toBe(95);
    expect(s.klS).toBeCloseTo(1000 / 50.5, 10);
  });
  it('granica odrzucania: 1000 ms przyjęte, 1000,01 odrzucone; 0,01 ms przyjęte, krótsze odrzucone', () => {
    const p = new PomiarKlatek();
    p.dodaj(NAJDLUZSZA_KLATKA_MS + 0.01);
    p.dodaj(-Infinity);
    p.dodaj(0);
    p.dodaj(Number.MIN_VALUE);
    p.dodaj(NAJKROTSZA_KLATKA_MS / 2);
    expect(p.probki).toBe(0);
    p.dodaj(NAJKROTSZA_KLATKA_MS);
    p.dodaj(NAJDLUZSZA_KLATKA_MS);
    expect(p.probki).toBe(2);
  });
  it('przepełnienie: 4801. próbka wypycha najstarszą (liczba próbek stoi na 4800)', () => {
    const p = new PomiarKlatek();
    p.dodaj(999); // najstarsza
    for (let i = 0; i < POJEMNOSC_POMIARU - 1; i++) p.dodaj(10);
    expect(p.probki).toBe(POJEMNOSC_POMIARU);
    expect(p.statystyki().klS).toBeCloseTo(1000 / ((999 + 4799 * 10) / 4800), 10);
    p.dodaj(10); // 4801. — 999 wypada
    expect(p.probki).toBe(POJEMNOSC_POMIARU);
    expect(p.statystyki()).toEqual({ probki: 4800, klS: 100, p50: 10, p95: 10 });
  });
  it('okno: 0, ujemne i ułamkowe; większe od liczby próbek daje wszystkie', () => {
    const p = new PomiarKlatek();
    [10, 20, 30, 40].forEach((v) => p.dodaj(v));
    expect(p.statystyki(0)).toEqual({ probki: 0, klS: null, p50: null, p95: null });
    expect(p.statystyki(-5).probki).toBe(0);
    expect(p.statystyki(2.9)).toMatchObject({ probki: 2, p50: 30, p95: 40 }); // 40 i 30
    expect(p.statystyki(1000).probki).toBe(4);
  });
  it('po zeruj bufor działa od początku także po obiegu pierścienia', () => {
    const p = new PomiarKlatek(3);
    [1, 2, 3, 4, 5].forEach((v) => p.dodaj(v));
    p.zeruj();
    expect(p.statystyki()).toEqual({ probki: 0, klS: null, p50: null, p95: null });
    p.dodaj(8);
    p.dodaj(4);
    expect(p.statystyki()).toMatchObject({ probki: 2, p50: 4, p95: 8 });
  });
  it('własność: statystyki = obliczenie wprost z ostatnich min(n, pojemność) ważnych próbek', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 12 }),
        fc.array(fc.oneof(fc.double({ min: -50, max: 1500, noNaN: true }), fc.constant(NaN)), {
          maxLength: 60,
        }),
        fc.option(fc.integer({ min: 0, max: 80 }), { nil: undefined }),
        (pojemnosc, wejscie, okno) => {
          const p = new PomiarKlatek(pojemnosc);
          wejscie.forEach((v) => p.dodaj(v));
          const wazne = wejscie.filter(
            (v) => v >= NAJKROTSZA_KLATKA_MS && v <= NAJDLUZSZA_KLATKA_MS,
          );
          const trzymane = wazne.slice(-pojemnosc);
          const wziete = okno === undefined ? trzymane : trzymane.slice(-okno || trzymane.length);
          const oczekiwane = okno === 0 ? [] : wziete;
          const s = p.statystyki(okno);
          expect(s.probki).toBe(oczekiwane.length);
          if (oczekiwane.length === 0) {
            expect([s.klS, s.p50, s.p95]).toEqual([null, null, null]);
            return;
          }
          const sort = [...oczekiwane].sort((a, b) => a - b);
          const n = sort.length;
          expect(s.p50).toBe(sort[Math.ceil(0.5 * n) - 1]);
          expect(s.p95).toBe(sort[Math.ceil(0.95 * n) - 1]);
          const srednia = oczekiwane.reduce((a, b) => a + b, 0) / n;
          // Porównanie względne: przy skrajnie krótkich klatkach (np. 1e-256 ms) kl./s ~1e243 i bezwzględna
          // tolerancja nie ma sensu w arytmetyce zmiennoprzecinkowej.
          const klS = 1000 / srednia;
          expect(Math.abs((s.klS as number) - klS) / klS).toBeLessThan(1e-9);
          expect(sort[0]).toBeLessThanOrEqual(s.p50 as number);
          expect(s.p50).toBeLessThanOrEqual(s.p95 as number);
          expect(s.p95).toBeLessThanOrEqual(sort[n - 1] as number);
        },
      ),
    );
  });
});

describe('czyDiagnostyka: adresy (E3-05)', () => {
  it('parsowanie ?diagnostyka', () => {
    expect(czyDiagnostyka('?diagnostyka=1&a=2')).toBe(true);
    expect(czyDiagnostyka('?a=2&diagnostyka=1')).toBe(true);
    expect(czyDiagnostyka('diagnostyka=1')).toBe(true); // bez znaku zapytania
    expect(czyDiagnostyka('?diagnostyka=1&diagnostyka=0')).toBe(true); // pierwsza wartość
    for (const s of [
      '?diagnostyka=1x',
      '?diagnostyka=01',
      '?Diagnostyka=1',
      '?diagnostyka=',
      '?xdiagnostyka=1',
      '?diagnostyka=0&diagnostyka=1',
    ]) {
      expect(czyDiagnostyka(s), s).toBe(false);
    }
  });
});
