import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Kontrast okna „Gotowe układy” i kreatora (E14-02d, E14-03c) w obu motywach: tekst kart, plakietka
 * „przykładowy”, statusy oceny (✓ ✗ !) słowem i kolorem ≥ 4,5:1 na powierzchni okna, elementy
 * miniatury rzutu (ściany, obrysy pokoi) ≥ 3:1 (WCAG 1.4.11).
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
  ...['tekst', 'tekst-slaby', 'ostrzezenie', 'blad', 'sukces'].map(
    (t) => [t, 'powierzchnia', 4.5] as const,
  ),
  ['tekst-slaby', 'powierzchnia-2', 4.5],
  ['ostrzezenie', 'powierzchnia-2', 4.5],
  ['tekst', 'akcent-tlo', 4.5],
  // Miniatura: ściany na tle karty, obrys pokoju na wypełnieniu pokoju, obrys domu na tle miniatury.
  ['tekst', 'powierzchnia', 3],
  ['tekst-slaby', 'powierzchnia-2', 3],
  ['tekst-slaby', 'akcent-tlo', 3],
];

describe('tokeny okna „Gotowe układy” (E14-02d)', () => {
  for (const [motyw, t] of Object.entries(MOTYWY)) {
    it.each(PARY)(`${motyw}: %s na %s ≥ %s : 1`, (pierwszy, tlo, minimum) => {
      expect(t[pierwszy], `brak tokenu ${pierwszy}`).toBeDefined();
      expect(t[tlo], `brak tokenu ${tlo}`).toBeDefined();
      expect(kontrast(t[pierwszy] as string, t[tlo] as string)).toBeGreaterThanOrEqual(minimum);
    });
  }
});
