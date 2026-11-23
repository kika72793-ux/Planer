import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { warstwyDxfZRzutu, zbudujDxf, type OpcjeDxf } from '@/widok2d/dxf';
import type { WarstwaRzutu } from '@/widok2d/warstwyRzutu';
import { wczytajTekst } from '@/zapis/plik';

/**
 * E22-09b — pliki DXF, które okno „Eksport” ma pobrać (e2e `okno-eksportu.spec.ts` porównuje z nimi
 * bajt w bajt): `zbudujDxf` z opcjami składanymi tak jak w oknie. Pliki wzorcowe leżą w
 * `tests/wzorcowe/okno-eksportu/`; brakujący plik powstaje przy pierwszym uruchomieniu z
 * `ZAPISZ_WZORCE=1` (świadoma zmiana wzorca opisana w dzienniku).
 */
const KATALOG = new URL('../../wzorcowe/', import.meta.url);
const w = wczytajTekst(
  readFileSync(new URL('dom-pietrowy-pokoje-schody.planer.json', KATALOG), 'utf8'),
);
if (!w.ok) throw new Error('wzorzec');
const projekt = w.wartosc.projekt;

const DOMYSLNE = new Set<WarstwaRzutu>([
  'meble',
  'wymiary',
  'siatka',
  'strefy',
  'podklad',
  'opisy',
]);
const PRZYPADKI: Record<string, OpcjeDxf> = {
  'domyslne-pro': { kondygnacje: [0, 1], warstwy: warstwyDxfZRzutu(DOMYSLNE, false) },
  'parter-wymiary-wew-kreskowanie': {
    kondygnacje: [0],
    warstwy: warstwyDxfZRzutu(
      new Set<WarstwaRzutu>(['meble', 'wymiary', 'wymiary-wewnetrzne', 'strefy']),
      true,
    ),
  },
  'bez-rysunku-pro': { kondygnacje: [0, 1] },
};

describe('DXF okna „Eksport” = pliki wzorcowe', () => {
  for (const [nazwa, opcje] of Object.entries(PRZYPADKI)) {
    it(nazwa, () => {
      const sciezka = new URL(`okno-eksportu/${nazwa}.dxf`, KATALOG);
      const bajty = zbudujDxf(projekt, opcje);
      if (process.env.ZAPISZ_WZORCE === '1' && !existsSync(sciezka)) {
        mkdirSync(new URL('okno-eksportu/', KATALOG), { recursive: true });
        writeFileSync(sciezka, bajty);
      }
      expect(Buffer.compare(Buffer.from(bajty), readFileSync(sciezka))).toBe(0);
    });
  }
});
