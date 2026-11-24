import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Test źródeł podpowiedzi „co to znaczy” (E19-02c): każde `id` z `<Pojecie id="…">` w `src/app`
 * istnieje w `dane/poradniki/slownik.json`, a każde hasło z listy minimalnej (ADR-044) jest użyte.
 */
const KATALOG = new URL('../../../src/app/', import.meta.url);
const slownik = JSON.parse(
  readFileSync(new URL('../../../dane/poradniki/slownik.json', import.meta.url), 'utf8'),
) as { hasla: { id: string }[] };

const uzyte = new Set<string>();
for (const plik of readdirSync(KATALOG).filter((p) => /\.tsx$/.test(p))) {
  const tekst = readFileSync(new URL(plik, KATALOG), 'utf8');
  for (const m of tekst.matchAll(/<Pojecie\s+id="([^"]+)"/g)) uzyte.add(m[1] as string);
}

const LISTA_MINIMALNA = [
  'mpzp',
  'wz',
  'linia-zabudowy',
  'powierzchnia-zabudowy',
  'intensywnosc-zabudowy',
  'powierzchnia-biologicznie-czynna',
  'zgloszenie',
  'pozwolenie-na-budowe',
  'projekt-budowlany',
  'adaptacja-projektu',
  'kierownik-budowy',
  'inspektor-nadzoru',
  'dziennik-budowy',
  'stan-zero',
  'sso',
  'ssz',
  'stan-deweloperski',
  'lawa-fundamentowa',
  'plyta-fundamentowa',
  'strop',
  'wieniec',
  'wiezba-dachowa',
  'poddasze-uzytkowe',
  'garaz-w-bryle',
  'przylacze',
  'odbior-budynku',
  'przedmiar',
  'kosztorys-inwestorski',
  'netto',
  'brutto',
  'vat',
  'nmt',
];

describe('<Pojecie id="…"> a słownik (E19-02c)', () => {
  it('znajduje użycia (kontrola skanera)', () => {
    expect(uzyte.size).toBeGreaterThan(20);
  });
  it('każde użyte id istnieje w słowniku', () => {
    const ids = new Set(slownik.hasla.map((h) => h.id));
    expect([...uzyte].filter((id) => !ids.has(id))).toEqual([]);
  });
  it('każde hasło listy minimalnej jest użyte co najmniej raz', () => {
    expect(LISTA_MINIMALNA.filter((id) => !uzyte.has(id))).toEqual([]);
  });
});
