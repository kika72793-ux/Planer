import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Tokeny osi czasu budowy (E16-02c): obrys planu, wypełnienie faktyczne, kreskowanie opóźnienia
 * i linia „dziś” — elementy graficzne ≥ 3:1 (WCAG 1.4.11) względem powierzchni panelu i tła, w trzech
 * blokach motywu (jasny, ciemny wg systemu, ciemny wybrany ręcznie).
 */
const CSS = readFileSync(new URL('../../../src/app/style.css', import.meta.url), 'utf8');

function blok(naglowek: string): string {
  const start = CSS.indexOf(naglowek);
  if (start < 0) throw new Error(`Brak bloku „${naglowek}” w style.css`);
  const otwarcie = CSS.indexOf('{', start);
  let glebokosc = 0;
  for (let i = otwarcie; i < CSS.length; i++) {
    if (CSS[i] === '{') glebokosc++;
    if (CSS[i] === '}' && --glebokosc === 0) return CSS.slice(otwarcie + 1, i);
  }
  throw new Error(`Niezamknięty blok „${naglowek}”`);
}
function kolory(tresc: string): Record<string, string> {
  const w: Record<string, string> = {};
  for (const m of tresc.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    w[m[1] as string] = (m[2] as string).toLowerCase();
  }
  return w;
}
const jasnosc = (hex: string) => {
  const k = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (k[0] as number) + 0.7152 * (k[1] as number) + 0.0722 * (k[2] as number);
};
const kontrast = (a: string, b: string) => {
  const [x, y] = [jasnosc(a), jasnosc(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

const MOTYWY = {
  jasny: kolory(blok('@theme')),
  'ciemny (system)': kolory(blok(':root:not([data-motyw=')),
  'ciemny (ręczny)': kolory(blok(":root[data-motyw='ciemny']")),
};
const TOKENY = ['os-plan', 'os-faktyczny', 'os-opoznienie', 'os-dzis'] as const;

describe('tokeny osi czasu (E16-02c)', () => {
  for (const [motyw, t] of Object.entries(MOTYWY)) {
    for (const nazwa of TOKENY) {
      it(`${motyw}: ${nazwa} ma kontrast ≥ 3:1 z powierzchnią i tłem`, () => {
        const kolor = t[nazwa];
        expect(kolor, `brak tokenu ${nazwa}`).toBeDefined();
        for (const tlo of ['powierzchnia', 'tlo']) {
          expect(kontrast(kolor as string, t[tlo] as string)).toBeGreaterThanOrEqual(3);
        }
      });
    }
  }
});
