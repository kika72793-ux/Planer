import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { DNI, odmien, POZYCJE, ZDJECIA, zLiczba } from '@/wspolne/liczebniki';

const F = ['jeden', 'kilka', 'wiele'] as const;

describe('odmien (E23-03a, ADR-050)', () => {
  it('tablica 0–30', () => {
    const oczekiwane: Record<number, string> = { 0: 'wiele', 1: 'jeden' };
    for (let n = 0; n <= 30; n++) {
      const j = n % 10;
      const wynik =
        oczekiwane[n] ??
        ([2, 3, 4, 22, 23, 24].includes(n) && j >= 2 && j <= 4 ? 'kilka' : 'wiele');
      expect(odmien(n, F), String(n)).toBe(wynik);
    }
  });

  it('100–130, 1 000 001, ułamki i ujemne', () => {
    const kilka = new Set([102, 103, 104, 122, 123, 124]);
    for (let n = 100; n <= 130; n++) {
      const w = n === 101 ? 'wiele' : kilka.has(n) ? 'kilka' : 'wiele';
      expect(odmien(n, F), String(n)).toBe(w);
    }
    for (const n of [11, 12, 13, 14, 111, 112, 113, 114]) expect(odmien(n, F)).toBe('wiele');
    expect(odmien(1_000_001, F)).toBe('wiele');
    expect(odmien(1_000_002, F)).toBe('kilka');
    expect(odmien(1.5, F)).toBe('wiele');
    expect(odmien(2.5, F)).toBe('wiele');
    expect(odmien(-1, F)).toBe('jeden');
    expect(odmien(-2, F)).toBe('kilka');
    expect(odmien(-12, F)).toBe('wiele');
    expect(odmien(-5, F)).toBe('wiele');
  });

  it('własność: ostatnie dwie cyfry decydują o formie', () => {
    fc.assert(
      fc.property(fc.integer({ min: -1_000_000, max: 1_000_000 }), (n) => {
        const d = Math.abs(n) % 100;
        const oczekiwana =
          Math.abs(n) === 1
            ? 'jeden'
            : [2, 3, 4].includes(d % 10) && (d < 12 || d > 14)
              ? 'kilka'
              : 'wiele';
        expect(odmien(n, F)).toBe(oczekiwana);
        expect(odmien(n, F)).toBe(odmien(-n, F));
      }),
    );
  });

  it('własność: ułamki zawsze „wiele”', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1000 }), fc.integer({ min: 1, max: 9 }), (c, u) => {
        expect(odmien(c + u / 10, F)).toBe('wiele');
      }),
    );
  });

  it('zLiczba i gotowe formy', () => {
    expect(zLiczba(1, DNI)).toBe('1 dzień');
    expect(zLiczba(3, ZDJECIA)).toBe('3 zdjęcia');
    expect(zLiczba(0, POZYCJE)).toBe('0 pozycji');
    expect(zLiczba(43, POZYCJE)).toBe('43 pozycje');
    expect(zLiczba(45, POZYCJE)).toBe('45 pozycji');
    expect(zLiczba(22, DNI)).toBe('22 dni');
  });
});

describe('źródła: liczba przed „dni|zdjęć|pozycji” tylko przez odmien (E23-03a)', () => {
  const PLIKI = [
    'src/app/PanelPlanuBudowy.tsx',
    'src/app/OsCzasu.tsx',
    'src/app/PanelNotatnika.tsx',
    'src/app/eksportRodo.ts',
    'src/app/PanelKosztorysu.tsx',
    'src/app/PanelGeoportalu.tsx',
    'src/app/gotoweUkladyUi.ts',
    'src/app/PoradnikiPrzepisy.tsx',
    'src/koszty/budzet.ts',
  ];
  it.each(PLIKI)('%s', (plik) => {
    // Zakresy „min–max dni” zostają: po zakresie rzeczownik stoi w dopełniaczu.
    const tekst = readFileSync(plik, 'utf8').replace(/\{[^}]*\}–\{[^}]*\}/g, '');
    expect(tekst).not.toMatch(/(?:\d|\})\s(?:dni|zdjęć|pozycji|wydatków|skanów|punktów)\b/);
  });
});
