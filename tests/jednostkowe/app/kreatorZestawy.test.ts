import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import katalog from '@dane/gotowce/katalog.json';
import kreatorDane from '@dane/scenariusze/kreator-domu.json';
import { KatalogGotowcowSchemat } from '@/gotowce/katalog';
import { KreatorSchemat, dobierzUklady } from '@/gotowce/kreator';
import { parsujKwote } from '@/koszty/kwoty';
import type { Projekt } from '@/projekt/schemat';
import { ZESTAWY_KREATORA } from '../../e2e/zestawyKreatora';

const KATALOG = KatalogGotowcowSchemat.parse(katalog);
const KREATOR = KreatorSchemat.parse(kreatorDane);
const SITE = (
  JSON.parse(readFileSync('tests/wzorcowe/demo-20x48.planer.json', 'utf8')) as Pick<Projekt, 'site'>
).site;

describe('zestawy odpowiedzi kreatora z e2e (E14-03c)', () => {
  it.each(ZESTAWY_KREATORA)('$nazwa: oczekiwane id = dobierzUklady na prawdziwym katalogu', (z) => {
    const wynik = dobierzUklady(
      KATALOG,
      KREATOR,
      { wybory: z.wybory, ...(z.budzetGr ?? {}) },
      { site: SITE },
    );
    expect(wynik.propozycje.map((p) => p.id)).toEqual(z.id);
    expect(z.id).toHaveLength(3);
  });

  it('kwoty w groszach odpowiadają tekstom pól', () => {
    for (const z of ZESTAWY_KREATORA) {
      if (!z.budzet || !z.budzetGr) continue;
      expect(parsujKwote(z.budzet[0])).toEqual({ ok: true, wartosc: z.budzetGr.kwotaGr });
      expect(parsujKwote(z.budzet[1])).toEqual({ ok: true, wartosc: z.budzetGr.stawkaGrZaM2 });
    }
  });
});
