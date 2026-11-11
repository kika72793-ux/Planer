import { describe, expect, it } from 'vitest';
import katalog from '@dane/gotowce/katalog.json';
import { KatalogGotowcowSchemat } from '@/gotowce/katalog';
import {
  ETYKIETY_RODZAJU,
  FILTR_POCZATKOWY,
  filtrujUklady,
  metrazM2,
  opisKarty,
} from '@/app/gotoweUkladyUi';

const uklady = KatalogGotowcowSchemat.parse(katalog).uklady;

describe('filtry „Gotowe układy” (E14-02d)', () => {
  it('bez filtrów: wszystkie 24 układy w kolejności katalogu', () => {
    expect(filtrujUklady(uklady, FILTR_POCZATKOWY).map((u) => u.id)).toEqual(
      uklady.map((u) => u.id),
    );
    expect(uklady).toHaveLength(24);
  });

  it('filtry łączą się iloczynem i zgadzają się z liczeniem wprost z katalogu', () => {
    const f = {
      ...FILTR_POCZATKOWY,
      rodzaj: 'pietrowy',
      sypialnie: '4',
      garaz: 'w-bryle',
    } as const;
    const oczekiwane = uklady.filter(
      (u) => u.rodzaj === 'pietrowy' && u.sypialnie >= 4 && u.garaz === 'w-bryle',
    );
    expect(oczekiwane.length).toBeGreaterThan(0);
    expect(filtrujUklady(uklady, f)).toEqual(oczekiwane);
  });

  it('metraż: przedziały są rozłączne i obejmują wszystkie układy', () => {
    const wPrzedzialach = (['do-100', '100-150', 'od-150'] as const).map((metraz) =>
      filtrujUklady(uklady, { ...FILTR_POCZATKOWY, metraz }).map((u) => u.id),
    );
    expect(wPrzedzialach.flat().sort()).toEqual(uklady.map((u) => u.id).sort());
    expect(new Set(wPrzedzialach.flat()).size).toBe(24);
  });

  it('opis karty: rodzaj, sypialnie, metraż „orientacyjnie” i garaż', () => {
    const u = uklady.find((x) => x.id === 'parterowy-3-sypialnie-dwuspadowy');
    expect(u && opisKarty(u)).toBe(
      `${ETYKIETY_RODZAJU.parterowy} · 3 sypialnie · ok. 112 m² (orientacyjnie) · Bez garażu`,
    );
    expect(metrazM2(111_680_000)).toBe(112);
  });
});
