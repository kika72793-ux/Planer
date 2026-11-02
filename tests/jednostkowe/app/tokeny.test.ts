import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Tokeny kolorów (E9-11a) czytane wprost z `src/app/style.css`: jasne z bloku `@theme`, ciemne
 * z dwóch bloków (media query systemu i ręczny wybór). Kontrast WCAG 2.x AA: tekst ≥ 4,5:1,
 * elementy interfejsu (fokus, ramki zaznaczenia) ≥ 3:1.
 */
const CSS = readFileSync(new URL('../../../src/app/style.css', import.meta.url), 'utf8');

type Tokeny = Record<string, string>;

/** Treść bloku zaczynającego się od `naglowek {` (z zagnieżdżonymi nawiasami). */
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

function kolory(tresc: string): Tokeny {
  const wynik: Tokeny = {};
  for (const m of tresc.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    wynik[m[1] as string] = (m[2] as string).toLowerCase();
  }
  return wynik;
}

const JASNE = kolory(blok('@theme'));
const CIEMNE_SYSTEM = kolory(blok(':root:not([data-motyw=')); // wewnątrz @media (prefers-color-scheme)
const CIEMNE_RECZNE = kolory(blok(":root[data-motyw='ciemny']"));

const jasnosc = (hex: string) => {
  const kanaly = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return (
    0.2126 * (kanaly[0] as number) + 0.7152 * (kanaly[1] as number) + 0.0722 * (kanaly[2] as number)
  );
};
const kontrast = (a: string, b: string) => {
  const [jasniejszy, ciemniejszy] = [jasnosc(a), jasnosc(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (jasniejszy + 0.05) / (ciemniejszy + 0.05);
};

/** [pierwszy plan, tło, minimalny kontrast, po co]. */
const PARY: readonly (readonly [string, string, number])[] = [
  // Tekst na tłach strony i kart.
  ...['tlo', 'powierzchnia', 'powierzchnia-2'].flatMap((t) => [
    ['tekst', t, 4.5] as const,
    ['tekst-slaby', t, 4.5] as const,
  ]),
  // Przycisk główny i włączony przełącznik (akcent-tekst na akcencie, także po najechaniu).
  ['akcent-tekst', 'akcent', 4.5],
  ['akcent-tekst', 'akcent-hover', 4.5],
  // Linki i ikony w kolorze akcentu na tle strony i karty; tekst na lekkim tle akcentu.
  ['akcent', 'tlo', 4.5],
  ['akcent', 'powierzchnia', 4.5],
  ['tekst', 'akcent-tlo', 4.5],
  // Komunikaty stanów: tekst na stronie, na karcie i na własnym tle.
  ...['sukces', 'ostrzezenie', 'blad', 'info'].flatMap((s) => [
    [s, 'tlo', 4.5] as const,
    [s, 'powierzchnia', 4.5] as const,
    [s, `${s}-tlo`, 4.5] as const,
  ]),
  ['tekst', 'blad-tlo', 4.5],
  ['tekst', 'info-tlo', 4.5],
  // Przycisk niebezpieczny: tło w kolorze błędu, napis w kolorze powierzchni.
  ['powierzchnia', 'blad', 4.5],
  // Wymiary ręczne: tekst na karcie i na własnym tle.
  ['wymiar', 'powierzchnia', 4.5],
  ['wymiar', 'wymiar-tlo', 4.5],
  // Elementy interfejsu (WCAG 1.4.11): fokus i ramka zaznaczenia na tle strony i karty.
  ['fokus', 'tlo', 3],
  ['fokus', 'powierzchnia', 3],
  ['fokus', 'powierzchnia-2', 3],
  ['zaznaczenie', 'powierzchnia', 3],
];

describe('tokeny kolorów (style.css)', () => {
  it('ciemny motyw przesłania każdy kolor motywu jasnego', () => {
    expect(Object.keys(JASNE).length).toBeGreaterThan(20);
    expect(Object.keys(CIEMNE_RECZNE).sort()).toEqual(Object.keys(JASNE).sort());
  });

  it('wartości ciemne wg systemu i z ręcznego wyboru są identyczne', () => {
    expect(CIEMNE_SYSTEM).toEqual(CIEMNE_RECZNE);
  });

  it('akcent „działkowy” jest zielony w obu motywach (kanał G dominuje)', () => {
    for (const t of [JASNE, CIEMNE_RECZNE]) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt((t['akcent'] as string).slice(i, i + 2), 16));
      expect(g).toBeGreaterThan(r as number);
      expect(g).toBeGreaterThan(b as number);
    }
  });

  describe.each([
    ['jasny', JASNE],
    ['ciemny', CIEMNE_RECZNE],
  ] as const)('kontrast WCAG AA — motyw %s', (_nazwa, tokeny) => {
    it.each(PARY)('%s na %s ≥ %s : 1', (pierwszy, tlo, minimum) => {
      const a = tokeny[pierwszy];
      const b = tokeny[tlo];
      expect(a, `brak tokenu ${pierwszy}`).toBeDefined();
      expect(b, `brak tokenu ${tlo}`).toBeDefined();
      expect(kontrast(a as string, b as string)).toBeGreaterThanOrEqual(minimum);
    });
  });

  it('w ciemnym motywie tło strony jest ciemne, w jasnym jasne', () => {
    expect(jasnosc(CIEMNE_RECZNE['tlo'] as string)).toBeLessThan(0.05);
    expect(jasnosc(JASNE['tlo'] as string)).toBeGreaterThan(0.9);
  });
});
