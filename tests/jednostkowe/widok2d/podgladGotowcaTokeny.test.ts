import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * E14-02c: kolory podglądu gotowca to istniejące tokeny (`zaznaczenie`, `blad`, `rzut-*`) — brak
 * nowych. Kontrast WCAG 2.x AA w obu motywach: napisy ≥ 4,5 : 1 na obwódce, linie ≥ 3 : 1 na płótnie
 * i na półprzezroczystym wypełnieniu ducha.
 */
const CSS = readFileSync(new URL('../../../src/app/style.css', import.meta.url), 'utf8');

function blok(naglowek: string): string {
  const start = CSS.indexOf(naglowek);
  if (start < 0) throw new Error(`Brak bloku „${naglowek}”`);
  const otwarcie = CSS.indexOf('{', start);
  let glebokosc = 0;
  for (let i = otwarcie; i < CSS.length; i++) {
    if (CSS[i] === '{') glebokosc++;
    if (CSS[i] === '}' && --glebokosc === 0) return CSS.slice(otwarcie + 1, i);
  }
  throw new Error('Niezamknięty blok');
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
  const [j, c] = [jasnosc(a), jasnosc(b)].sort((x, y) => y - x) as [number, number];
  return (j + 0.05) / (c + 0.05);
};
const zloz = (przod: string, krycie: number, tlo: string) =>
  '#' +
  [1, 3, 5]
    .map((i) =>
      Math.round(
        parseInt(przod.slice(i, i + 2), 16) * krycie +
          parseInt(tlo.slice(i, i + 2), 16) * (1 - krycie),
      )
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');

const KRYCIE_DUCHA = 0.6; // `fill-rzut-dom/60` w WarstwaGotowca.tsx

describe.each([
  ['jasny', kolory(blok('@theme'))],
  ['ciemny', kolory(blok(":root[data-motyw='ciemny']"))],
] as const)('podgląd gotowca — kontrast, motyw %s', (_n, t) => {
  const kol = (token: string) => {
    expect(t[token], `brak tokenu ${token}`).toBeDefined();
    return t[token] as string;
  };

  it.each(['blad', 'rzut-do-granicy-tekst', 'rzut-etykieta'])(
    'napis %s na obwódce ≥ 4,5 : 1',
    (token) => {
      expect(kontrast(kol(token), kol('rzut-etykieta-obwodka'))).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(['zaznaczenie', 'blad', 'rzut-do-granicy', 'rzut-dom-obrys', 'rzut-schody-obrys'])(
    'linia %s ≥ 3 : 1 na płótnie i na wypełnieniu ducha',
    (token) => {
      const duch = zloz(kol('rzut-dom'), KRYCIE_DUCHA, kol('rzut-tlo'));
      expect(kontrast(kol(token), kol('rzut-tlo'))).toBeGreaterThanOrEqual(3);
      expect(kontrast(kol(token), duch)).toBeGreaterThanOrEqual(3);
    },
  );

  it('nazwa pokoju (rzut-etykieta) ≥ 4,5 : 1 także bez obwódki, na wypełnieniu ducha', () => {
    const duch = zloz(kol('rzut-dom'), KRYCIE_DUCHA, kol('rzut-tlo'));
    expect(kontrast(kol('rzut-etykieta'), duch)).toBeGreaterThanOrEqual(4.5);
  });
});
