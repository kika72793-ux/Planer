import { describe, expect, it } from 'vitest';
import {
  filtrujPozycje,
  kondygnacjaMeblaWProjekcie,
  operacjaPowielMebel,
  operacjaWstawMebel,
  PRZESUNIECIE_KOPII_MM,
} from '@/app/mebleUi';
import { projektDemo } from '@/projekt/demo';
import type { Dom } from '@/projekt/schemat';
import { KatalogMebliSchemat } from '@/wnetrza/katalogMebli';
import katalogDane from '../../../dane/meble/katalog.json';

const katalog = KatalogMebliSchemat.parse(katalogDane);
const projekt = projektDemo();
const dom = projekt.objects.find((o): o is Dom => o.type === 'house') as Dom;
const floorId = dom.floors[0]?.id ?? '';

describe('paleta i panel mebla — logika (E15-02d)', () => {
  it('filtr: kategoria, funkcja pokoju i wyszukiwanie bez polskich znaków', () => {
    const wszystkie = filtrujPozycje(katalog.pozycje, {
      kategoria: null,
      funkcja: null,
      tekst: '',
    });
    const sypialnia = filtrujPozycje(katalog.pozycje, {
      kategoria: null,
      funkcja: 'bedroom',
      tekst: '',
    });
    expect(sypialnia.length).toBeGreaterThan(0);
    expect(sypialnia.length).toBeLessThan(wszystkie.length);
    expect(sypialnia.every((p) => p.pomieszczenia.includes('bedroom'))).toBe(true);
    const lozka = filtrujPozycje(katalog.pozycje, {
      kategoria: 'sypialnia',
      funkcja: null,
      tekst: 'lozko',
    });
    expect(lozka.map((p) => p.id)).toContain('lozko-160');
    expect(lozka.every((p) => p.kategoria === 'sypialnia')).toBe(true);
  });

  it('wstawienie: setFurniture z wymiarami katalogu i nowym id; kopia przesunięta', () => {
    const poz = katalog.pozycje.find((p) => p.id === 'lozko-160');
    if (!poz) throw new Error('Brak łóżka w katalogu');
    const { op, mebel } = operacjaWstawMebel(projekt, dom, floorId, poz, null);
    expect(op).toMatchObject({ type: 'setFurniture', objectId: dom.id, floorId });
    expect(mebel.size).toEqual([...poz.wymiary]);
    expect(mebel.catalogId).toBe('lozko-160');
    const zMeblem: Dom = {
      ...dom,
      floors: dom.floors.map((f) => (f.id === floorId ? { ...f, furniture: [mebel] } : f)),
    };
    const kopia = operacjaPowielMebel(zMeblem, floorId, mebel);
    expect(kopia.mebel.id).not.toBe(mebel.id);
    expect(kopia.mebel.pos[0] - mebel.pos[0]).toBe(PRZESUNIECIE_KOPII_MM);
  });

  it('kondygnacja mebla: brak mebla → null', () => {
    expect(kondygnacjaMeblaWProjekcie(projekt, dom.id, 'nie-ma')).toBeNull();
    expect(kondygnacjaMeblaWProjekcie(projekt, 'brak-domu', 'x')).toBeNull();
  });
});
