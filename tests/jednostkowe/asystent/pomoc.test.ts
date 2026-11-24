import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  PANELE,
  PomocPaneliSchemat,
  brakujacePanele,
  odczytajPomoc,
  pomocPanelu,
} from '@/asystent/pomoc';
import { bledyTresci } from './wspolne';

const surowe: unknown = JSON.parse(
  readFileSync('tests/wzorcowe/pomoc-fikcyjna/pomoc.json', 'utf8'),
);
const wynik = odczytajPomoc(surowe);
if (!wynik.ok) throw new Error(wynik.blad.join());
const dane = wynik.wartosc;
const wpis = dane.panele[0];
if (wpis === undefined) throw new Error('brak');

describe('format pomocy paneli', () => {
  it('lista paneli: 23 unikalnych id w postaci slugów', () => {
    expect(PANELE).toHaveLength(29);
    expect(new Set(PANELE).size).toBe(PANELE.length);
    for (const p of PANELE) expect(p).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });
  it('dane fikcyjne: poprawne, treść bez cyfr', () => {
    for (const p of dane.panele) {
      for (const t of [p.tytul, p.krotko, ...(p.jak ?? [])]) {
        expect(bledyTresci(p.panel, t), t).toEqual([]);
      }
    }
  });
  it('pomocPanelu: znane panele; nieznane, constructor, __proto__, toString → null', () => {
    expect(pomocPanelu(dane, 'dzialka')?.tytul).toBe('Działka');
    expect(pomocPanelu(dane, 'paleta')).toBeNull();
    for (const id of ['constructor', '__proto__', 'toString', 'nie-ma', '']) {
      expect(pomocPanelu(dane, id), id).toBeNull();
    }
  });
  it('brakujące panele', () => {
    expect(brakujacePanele(dane)).toHaveLength(PANELE.length - 2);
    expect(brakujacePanele(dane)).not.toContain('dzialka');
  });
  it.each([
    ['panel spoza PANELE', { ...wpis, panel: 'nie-ma' }],
    ['panel constructor', { ...wpis, panel: 'constructor' }],
    ['panel __proto__', { ...wpis, panel: '__proto__' }],
    ['tytuł 61', { ...wpis, tytul: 'x'.repeat(61) }],
    ['krótko 301', { ...wpis, krotko: 'x'.repeat(301) }],
    ['6 kroków jak', { ...wpis, jak: ['a', 'b', 'c', 'd', 'e', 'f'] }],
    ['krok jak 161', { ...wpis, jak: ['x'.repeat(161)] }],
    ['6 pojęć', { ...wpis, pojecia: ['a', 'b', 'c', 'd', 'e', 'f'] }],
    ['dodatkowe pole', { ...wpis, html: '<b>' }],
  ])('%s → odrzucone', (_n, w) => {
    expect(PomocPaneliSchemat.safeParse(w).success).toBe(false);
  });
  it('granice: tytuł 60, krótko 300, jak 5 × 160', () => {
    expect(
      PomocPaneliSchemat.safeParse({
        ...wpis,
        tytul: 'x'.repeat(60),
        krotko: 'x'.repeat(300),
        jak: Array.from({ length: 5 }, () => 'x'.repeat(160)),
      }).success,
    ).toBe(true);
  });
  it('plik: duplikat panelu, błąd schematu → lista komunikatów', () => {
    const dup = odczytajPomoc({ ...(surowe as object), panele: [wpis, wpis] });
    expect(!dup.ok && dup.blad.join()).toContain('duplikat pomocy panelu: dzialka');
    const zle = odczytajPomoc(7);
    expect(!zle.ok && zle.blad.join()).toContain('pomoc');
    expect(odczytajPomoc({ ...(surowe as object), zweryfikowane: true }).ok).toBe(false);
  });
});
