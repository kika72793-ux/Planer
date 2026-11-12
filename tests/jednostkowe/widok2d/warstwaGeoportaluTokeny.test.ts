import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * E11-02b: atrybucja geoportalu (tekst `tekst` na tle `powierzchnia`) i pismo warstwic
 * (`rzut-etykieta` na obwódce) — kontrast WCAG 2.x AA ≥ 4,5 : 1 w obu motywach. Tło atrybucji
 * jest pełne (bez przezroczystości), więc kontrast nie zależy od zdjęcia pod spodem.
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

describe.each([
  ['jasny', kolory(blok('@theme'))],
  ['ciemny', kolory(blok(":root[data-motyw='ciemny']"))],
] as const)('warstwa geoportalu — kontrast, motyw %s', (_n, t) => {
  const kol = (token: string) => {
    expect(t[token], `brak tokenu ${token}`).toBeDefined();
    return t[token] as string;
  };
  it('atrybucja: tekst na powierzchni ≥ 4,5 : 1', () => {
    expect(kontrast(kol('tekst'), kol('powierzchnia'))).toBeGreaterThanOrEqual(4.5);
  });
  it('etykiety warstwic: rzut-etykieta na obwódce ≥ 4,5 : 1', () => {
    expect(kontrast(kol('rzut-etykieta'), kol('rzut-etykieta-obwodka'))).toBeGreaterThanOrEqual(
      4.5,
    );
  });
});
