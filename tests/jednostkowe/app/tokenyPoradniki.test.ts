import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Kontrast okna „Poradniki i słownik” i podpowiedzi „co to znaczy” (E19-01f, E19-02c) w obu
 * motywach: tekst, tekst słaby i odnośniki na powierzchni okna, plakietka „wersja robocza”
 * (ostrzeżenie na tle ostrzeżenia), zastrzeżenie (tekst na tle informacji), zaznaczona zakładka
 * i najechana pozycja listy (tekst słaby i ostrzeżenie na powierzchni 2) ≥ 4,5:1.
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

/** [pierwszy plan, tło, minimum]. */
const PARY: readonly (readonly [string, string, number])[] = [
  ['tekst', 'powierzchnia', 4.5],
  ['tekst-slaby', 'powierzchnia', 4.5],
  ['akcent', 'powierzchnia', 4.5],
  ['ostrzezenie', 'powierzchnia', 4.5],
  ['ostrzezenie', 'ostrzezenie-tlo', 4.5],
  ['tekst', 'info-tlo', 4.5],
  ['tekst', 'akcent-tlo', 4.5],
  ['ostrzezenie', 'powierzchnia-2', 4.5],
  ['tekst-slaby', 'powierzchnia-2', 4.5],
  ['blad', 'powierzchnia', 4.5],
];

describe('tokeny okna „Poradniki i słownik” (E19-01f)', () => {
  for (const [motyw, t] of Object.entries(MOTYWY)) {
    it.each(PARY)(`${motyw}: %s na %s ≥ %s : 1`, (pierwszy, tlo, minimum) => {
      expect(t[pierwszy], `brak tokenu ${pierwszy}`).toBeDefined();
      expect(t[tlo], `brak tokenu ${tlo}`).toBeDefined();
      expect(kontrast(t[pierwszy] as string, t[tlo] as string)).toBeGreaterThanOrEqual(minimum);
    });
  }
});
