import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operacjaAkcji } from '@/asystent/akcje';
import { AKCJE } from '@/asystent/scenariusz';
import { zastosuj } from '@/projekt/operacje';
import { ProjektSchemat, type Operacja, type Projekt } from '@/projekt/schemat';
import { PROJEKTY, projekt } from './wspolne';

const WYMIARY = { szerokosc: 20800, glebokosc: 48100 };
function op(wynik: ReturnType<typeof operacjaAkcji>): Operacja {
  if (!wynik.ok || wynik.wartosc === null) throw new Error('oczekiwano operacji');
  return wynik.wartosc;
}
const podoperacje = (o: Operacja) => (o.type === 'batch' ? o.ops : [o]);
const zPlanem = (p: Projekt): Projekt => ({
  ...p,
  site: {
    ...p.site,
    rules: { ...p.site.rules, local: { kind: 'MPZP', reference: 'x', buildingLines: [] } },
  },
});

describe('dzialka-z-wymiarow', () => {
  it('20 800 × 48 100 → granica dokładnie z planu', () => {
    const o = op(operacjaAkcji('dzialka-z-wymiarow', projekt('pusty'), WYMIARY));
    expect(o).toEqual({
      type: 'setBoundary',
      boundary: [
        [0, 0],
        [20800, 0],
        [20800, 48100],
        [0, 48100],
      ],
    });
  });
  it.each([
    [1.5, 'niecałkowity'],
    [-1000, 'ujemny'],
    [Number.NaN, 'NaN'],
    [Infinity, 'nieskończony'],
    [999, 'poniżej zakresu'],
    [500_001, 'powyżej zakresu'],
    ['20800', 'tekst'],
    [undefined, 'brak'],
  ])('szerokość %s (%s) → błąd', (w, _opis) => {
    const p = projekt('pusty');
    expect(operacjaAkcji('dzialka-z-wymiarow', p, { ...WYMIARY, szerokosc: w }).ok).toBe(false);
    expect(operacjaAkcji('dzialka-z-wymiarow', p, { ...WYMIARY, glebokosc: w }).ok).toBe(false);
  });
  it('granice zakresu 1000 i 500000 przechodzą', () => {
    const p = projekt('pusty');
    expect(operacjaAkcji('dzialka-z-wymiarow', p, { szerokosc: 1000, glebokosc: 500_000 }).ok).toBe(
      true,
    );
  });
  it('na demo jedna operacja batch usuwa wszystkie obiekty przykładu → 0 obiektów', () => {
    const demo = projekt('demo');
    const o = op(operacjaAkcji('dzialka-z-wymiarow', demo, WYMIARY));
    expect(o.type).toBe('batch');
    expect(podoperacje(o).filter((x) => x.type === 'removeObject')).toHaveLength(
      demo.objects.length,
    );
    const z = zastosuj(demo, o);
    if (!z.ok) throw new Error(z.blad.komunikaty.join());
    expect(z.wartosc.projekt.objects).toHaveLength(0);
    expect(z.wartosc.projekt.history).toHaveLength(1);
  });
  it('przykład z planem: batch dodaje setLocalPlan(null)', () => {
    const demo = zPlanem(projekt('demo'));
    const o = op(operacjaAkcji('dzialka-z-wymiarow', demo, WYMIARY));
    expect(podoperacje(o)).toContainEqual({ type: 'setLocalPlan', plan: null });
    const z = zastosuj(demo, o);
    if (!z.ok) throw new Error(z.blad.komunikaty.join());
    expect(z.wartosc.projekt.site.rules.local).toBeUndefined();
  });
});

describe('dzialka-z-ewidencji', () => {
  const geo = projekt('geoportal-dzialka');
  const dzialka = {
    boundary: geo.site.boundary,
    parcelId: geo.site.parcelId,
    origin2180: geo.site.origin2180,
    north: geo.site.north,
  };
  it('przekazuje setParcel; w przykładzie w batch z usunięciem obiektów', () => {
    expect(op(operacjaAkcji('dzialka-z-ewidencji', projekt('pusty'), { dzialka })).type).toBe(
      'setParcel',
    );
    const demo = projekt('demo');
    const o = op(operacjaAkcji('dzialka-z-ewidencji', demo, { dzialka }));
    expect(o.type).toBe('batch');
    const z = zastosuj(demo, o);
    if (!z.ok) throw new Error(z.blad.komunikaty.join());
    expect(z.wartosc.projekt.objects).toHaveLength(0);
    expect(z.wartosc.projekt.site.source).toBe('uldk');
  });
  it('brak lub zepsute dane → błąd', () => {
    const p = projekt('pusty');
    expect(operacjaAkcji('dzialka-z-ewidencji', p, {}).ok).toBe(false);
    expect(operacjaAkcji('dzialka-z-ewidencji', p, { dzialka: null }).ok).toBe(false);
    expect(operacjaAkcji('dzialka-z-ewidencji', p, { dzialka: [] }).ok).toBe(false);
    expect(
      operacjaAkcji('dzialka-z-ewidencji', p, { dzialka: { ...dzialka, parcelId: 5 } }).ok,
    ).toBe(false);
    expect(operacjaAkcji('dzialka-z-ewidencji', p, { dzialka: { boundary: 'x' } }).ok).toBe(false);
  });
});

describe('droga', () => {
  it('setRoad dla boku z granicy; zły bok → błąd', () => {
    const p = projekt('pusty');
    expect(op(operacjaAkcji('droga', p, { bok: 2 }))).toEqual({ type: 'setRoad', edge: 2 });
    for (const bok of [4, -1, 1.5, '1', undefined, Number.NaN]) {
      expect(operacjaAkcji('droga', p, { bok }).ok, String(bok)).toBe(false);
    }
  });
});

describe('plan-mpzp / plan-wz / bez-zmian', () => {
  it('ustawia tylko rodzaj, gdy planu nie ma', () => {
    const p = projekt('pusty');
    expect(op(operacjaAkcji('plan-mpzp', p))).toEqual({
      type: 'setLocalPlan',
      plan: { kind: 'MPZP', reference: '', buildingLines: [] },
    });
    expect(op(operacjaAkcji('plan-wz', p))).toMatchObject({ plan: { kind: 'WZ' } });
  });
  it('istniejący plan → null, wskaźniki zostają', () => {
    const wzorzec = ProjektSchemat.parse(
      JSON.parse(readFileSync('tests/wzorcowe/plan-miejscowy-wskazniki.planer.json', 'utf8')),
    );
    expect(wzorzec.site.rules.local).toBeDefined();
    expect(operacjaAkcji('plan-mpzp', wzorzec)).toEqual({ ok: true, wartosc: null });
    expect(operacjaAkcji('plan-wz', wzorzec)).toEqual({ ok: true, wartosc: null });
  });
  it('bez-zmian → null', () => {
    expect(operacjaAkcji('bez-zmian', projekt('demo'))).toEqual({ ok: true, wartosc: null });
  });
});

describe('właściwość: poza przykładem żadna akcja nie usuwa obiektów', () => {
  it.each(Object.keys(PROJEKTY).filter((n) => n !== 'demo'))('%s', (nazwa) => {
    const p = projekt(nazwa);
    const geo = projekt('geoportal-dzialka');
    const dzialka = {
      boundary: geo.site.boundary,
      parcelId: geo.site.parcelId,
      origin2180: geo.site.origin2180,
      north: geo.site.north,
    };
    for (const akcja of AKCJE) {
      const w = operacjaAkcji(akcja, p, { ...WYMIARY, dzialka, bok: 0 });
      if (!w.ok || w.wartosc === null) continue;
      expect(
        podoperacje(w.wartosc).some((x) => x.type === 'removeObject'),
        `${akcja} / ${nazwa}`,
      ).toBe(false);
      const z = zastosuj(p, w.wartosc);
      expect(z.ok, `${akcja} / ${nazwa}`).toBe(true);
      if (z.ok) expect(z.wartosc.projekt.objects).toEqual(p.objects);
    }
  });
});
