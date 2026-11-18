import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/* E23-04a: kontrast tokenów z `style.css` (WCAG 1.4.11: obramowania pól ≥ 3:1, 1.4.3: tekst ≥ 4,5:1). */

const CSS = readFileSync(new URL('../../../src/app/style.css', import.meta.url), 'utf8');

const blok = (poczatek: string): string => {
  const i = CSS.indexOf(poczatek);
  if (i < 0) throw new Error(`brak bloku ${poczatek}`);
  return CSS.slice(i, CSS.indexOf('\n}', i));
};
const tokeny = (b: string): Record<string, string> =>
  Object.fromEntries([...b.matchAll(/--color-([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]));

const jasny = tokeny(blok('@theme {'));
const ciemny = tokeny(blok(":root[data-motyw='ciemny'] {"));
const ciemnySystemowy = tokeny(blok(":root:not([data-motyw='jasny']) {"));

const wartosc = (
  t: Record<string, string>,
  nazwa: string,
  baza: Record<string, string>,
): string => {
  const v = t[nazwa] ?? baza[nazwa];
  if (!v) throw new Error(`brak tokenu ${nazwa}`);
  const odw = /^var\(--color-([\w-]+)\)$/.exec(v.trim());
  return odw ? wartosc(t, odw[1] as string, baza) : v.trim();
};

const luminancja = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const kontrast = (a: string, b: string): number => {
  const [x, y] = [luminancja(a), luminancja(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

const MOTYWY = [
  ['jasny', jasny, jasny],
  ['ciemny (wybrany)', ciemny, jasny],
  ['ciemny (systemowy)', ciemnySystemowy, jasny],
] as const;
const TLA = ['tlo', 'powierzchnia', 'powierzchnia-2'];

describe.each(MOTYWY)('motyw %s', (_n, t, baza) => {
  const w = (nazwa: string) => wartosc(t, nazwa, baza);
  it.each(TLA)('obramowanie pola ≥ 3:1 do tła „%s”', (tlo) => {
    expect(kontrast(w('obramowanie-pola'), w(tlo))).toBeGreaterThanOrEqual(3);
  });
  it('obramowanie-mocne (pola i przyciski drugorzędne) = obramowanie pola', () => {
    expect(w('obramowanie-mocne')).toBe(w('obramowanie-pola'));
  });
  it.each(['tekst', 'tekst-slaby'])('tekst „%s” ≥ 4,5:1 na każdym tle', (tekst) => {
    for (const tlo of TLA) expect(kontrast(w(tekst), w(tlo))).toBeGreaterThanOrEqual(4.5);
  });
});
