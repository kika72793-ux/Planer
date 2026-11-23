import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Projekt } from '@/projekt/schemat';
import { WARSTWY_DXF, WARSTWY_DXF_PRO, warstwyDxfZRzutu, zbudujDxf } from '@/widok2d/dxf';
import { wczytajTekst } from '@/zapis/plik';

// E22-10a: warstwy DXF z wyboru warstw rzutu, kreskowanie i wymiary wewnętrzne.

const w = wczytajTekst(
  readFileSync(
    new URL('../../wzorcowe/dom-pietrowy-pokoje-schody.planer.json', import.meta.url),
    'utf8',
  ),
);
if (!w.ok) throw new Error('wzorzec');
const projekt: Projekt = w.wartosc.projekt;
const tekst = (b: Uint8Array) => new TextDecoder('windows-1250').decode(b);
const warstwy = (b: Uint8Array) =>
  [...new Set([...tekst(b).matchAll(/ {2}8\n([A-Z_0-9]+)\n/g)].map((m) => m[1] as string))].sort();

describe('DXF: warstwy rzutu', () => {
  it('bez opcji pliku nie zmienia: brak warstw KRESKOWANIE i WYMIARY_WEW; WARSTWY_DXF = 7', () => {
    expect(WARSTWY_DXF).toHaveLength(7);
    expect(warstwy(zbudujDxf(projekt)).some((x) => /KRESKOWANIE|WYMIARY_WEW/.test(x))).toBe(false);
  });
  it('warstwyDxfZRzutu: mapowanie wyboru warstw', () => {
    expect(warstwyDxfZRzutu(new Set(['meble', 'opisy']))).toEqual([
      'DZIALKA',
      'BUDYNKI',
      'SCIANY',
      'OTWORY',
      'MEBLE',
      'OPISY',
    ]);
    expect(warstwyDxfZRzutu(new Set(['wymiary-wewnetrzne', 'siatka']), true)).toEqual([
      'DZIALKA',
      'BUDYNKI',
      'SCIANY',
      'OTWORY',
      'WYMIARY_WEW',
      'KRESKOWANIE',
    ]);
    expect(WARSTWY_DXF_PRO).toEqual(['WYMIARY_WEW', 'KRESKOWANIE']);
  });
  it('kreskowanie i wymiary wewnętrzne: warstwy per kondygnacja, współrzędne całkowite', () => {
    const b = zbudujDxf(projekt, { warstwy: [...WARSTWY_DXF, ...WARSTWY_DXF_PRO] });
    const nazwy = warstwy(b);
    for (const n of ['KRESKOWANIE_K0', 'KRESKOWANIE_K1', 'WYMIARY_WEW_K0', 'WYMIARY_WEW_K1']) {
      expect(nazwy, n).toContain(n);
    }
    // Wymiar wewnętrzny pokoju w tekstach warstwy.
    expect(tekst(b)).toContain('3,95 m');
    for (const m of tekst(b).matchAll(/ (?:1|2|3)[0-9]\n(.*)\n/g)) {
      expect(m[1]).toMatch(/^-?\d+$/);
    }
  });
  it('filtr kondygnacji dotyczy też warstw dodatkowych', () => {
    const b = zbudujDxf(projekt, { kondygnacje: [1], warstwy: ['KRESKOWANIE', 'WYMIARY_WEW'] });
    expect(warstwy(b).filter((x) => /_K0$/.test(x))).toEqual([]);
  });
});
