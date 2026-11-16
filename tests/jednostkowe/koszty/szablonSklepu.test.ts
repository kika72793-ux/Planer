import { describe, expect, it } from 'vitest';
import { linkSprawdz, szablonPoprawny } from '@/koszty/linkiSklepow';
import { SklepSchemat } from '@/projekt/schemat';

describe('szablonPoprawny (E18-04)', () => {
  it('przyjmuje to samo co linkSprawdz i odrzuca z komunikatem', () => {
    expect(szablonPoprawny('https://sklep.example/szukaj?q={q}')).toEqual({
      ok: true,
      wartosc: 'https://sklep.example/szukaj?q={q}',
    });
    for (const zly of [
      'http://sklep.example/?q={q}',
      'https://u:p@sklep.example/?q={q}',
      'https://sklep.example/?q={q}#{q}',
      'https://sklep.example/?q=1',
      'https://sklep.example/?q={q}&r={q}',
      'https://{q}.example/',
    ]) {
      const w = szablonPoprawny(zly);
      expect(w.ok, zly).toBe(false);
      expect(linkSprawdz(zly, 'a').ok, zly).toBe(false);
      if (!w.ok) expect(w.blad).toMatch(/Szablon/);
    }
  });

  it('schemat pliku jest łagodniejszy (pliki v17 się wczytują), więc potrzebna jest ta kontrola', () => {
    const sklep = { id: 's', name: 'S', region: 'PL', kind: 'store' };
    const przepuszczony = 'https://u:p@sklep.example/?q={q}';
    expect(SklepSchemat.safeParse({ ...sklep, searchUrl: przepuszczony }).success).toBe(true);
    expect(szablonPoprawny(przepuszczony).ok).toBe(false);
  });
});
