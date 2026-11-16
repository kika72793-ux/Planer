import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { czyWolne } from '@/geometria/kolizje';
import { KATEGORIA } from '@/projekt/obiekty';
import { czyInstancjonowany, instancjeZieleni, siatkaJednostkowa } from '@/scena3d/instancje';
import { siatkaObiektu } from '@/scena3d/modele';
import { PROMIEN_PIESZEGO } from '@/scena3d/przeszkody';
import { obwiedniaSiatki } from '@/scena3d/siatka';
import { indeksSpaceru, startPieszego } from '@/scena3d/spacer';
import { srodekSceny } from '@/scena3d/uklad';
import { wczytajTekst } from '@/zapis/plik';

/*
 * E3-05: wzorzec `wydajnosc-spacer` (30 obiektów: 11 zwykłych, 12 drzew, 7 krzewów). Oczekiwania
 * (`.oczekiwane.json`) policzone ręcznie: liczby instancji, budżet (U, R), obwiednie 3D zieleni
 * i start spaceru z wolnym pasem. Obwiednie sprawdzamy dwiema drogami: z siatkaObiektu oraz
 * z instancji (jednostkowa bryła × skala + przesunięcie).
 */

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const TOLERANCJA_MM = 0.005;
/** Oczekiwane obwiednie podane z dokładnością 0,01 mm (rot 3000: przesunięcia z funkcji trygonometrycznych). */
const ZAOKRAGLENIE_OCZEKIWANYCH_MM = 0.005;
type Trojka = [number, number, number];

const w = wczytajTekst(readFileSync(`${KATALOG}wydajnosc-spacer.planer.json`, 'utf8'));
if (!w.ok) throw new Error(w.blad.komunikat);
const projekt = w.wartosc.projekt;
const oczekiwane = JSON.parse(
  readFileSync(`${KATALOG}wydajnosc-spacer.oczekiwane.json`, 'utf8'),
) as {
  instancje: Record<string, number>;
  budzet: { U: number; R: number };
  spacer: {
    start: { pozycjaMm: [number, number]; odchylenieStopnie: number };
    wolnyPasX: [number, number];
    wolnyPasY: [number, number];
  };
  obwiednie3dMm: Record<string, { min: Trojka; max: Trojka }>;
};
const srodek = srodekSceny(projekt.site.boundary);

describe('wzorzec wydajnosc-spacer (E3-05)', () => {
  it('schemat 9 bez migracji, działka 40 × 60 m, droga przy boku 0, środek (20000, 30000)', () => {
    expect(projekt.schemaVersion).toBe(17);
    expect(w.ok && w.wartosc.migracje).toEqual([]);
    expect(projekt.site.boundary).toEqual([
      [0, 0],
      [40000, 0],
      [40000, 60000],
      [0, 60000],
    ]);
    expect(projekt.site.road?.edge).toBe(0);
    expect(srodek).toEqual([20000, 30000]);
  });

  it('30 obiektów: 11 zwykłych, 12 drzew (8 liściastych, 4 iglaste, 2 z rot 3000), 7 krzewów', () => {
    expect(projekt.objects).toHaveLength(30);
    expect(new Set(projekt.objects.map((o) => o.id)).size).toBe(30);
    const zwykle = projekt.objects.filter((o) => !czyInstancjonowany(o));
    expect(zwykle).toHaveLength(11);
    expect(oczekiwane.budzet.U).toBe(11);
    expect(zwykle.map((o) => o.type).sort()).toEqual(
      [
        'house',
        'garage',
        'outbuilding',
        'carport',
        'gazebo',
        'terrace',
        'driveway',
        'parking',
        'septic',
        'well',
        'fence',
      ].sort(),
    );
    const drzewa = projekt.objects.flatMap((o) => (o.type === 'tree' ? [o] : []));
    expect(drzewa).toHaveLength(12);
    expect(drzewa.filter((d) => d.kind === 'deciduous')).toHaveLength(8);
    expect(drzewa.filter((d) => d.kind === 'conifer')).toHaveLength(4);
    expect(drzewa.filter((d) => d.rot === 3000)).toHaveLength(2);
    expect(projekt.objects.filter((o) => o.type === 'shrub')).toHaveLength(7);
    expect(projekt.objects.filter((o) => KATEGORIA[o.type] === 'zielen')).toHaveLength(19);
  });

  it('dom: drzwi 900 mm, sześć okien i okno dachowe; ogrodzenie z bramą i furtką; wiata z autem', () => {
    const dom = projekt.objects.find((o) => o.id === 'dom-1');
    if (dom?.type !== 'house') throw new Error('brak domu');
    const otwory = dom.walls.flatMap((s) => s.openings);
    expect(otwory.filter((x) => x.kind === 'door').map((x) => x.width)).toEqual([900]);
    expect(otwory.filter((x) => x.kind === 'window')).toHaveLength(6);
    expect(dom.roof.type).toBe('gable');
    expect(dom.roof.windows).toHaveLength(1);
    const plot = projekt.objects.find((o) => o.id === 'ogrodzenie-1');
    if (plot?.type !== 'fence') throw new Error('brak ogrodzenia');
    expect(plot.gates.map((g) => g.kind).sort()).toEqual(['gate', 'wicket']);
    const wiata = projekt.objects.find((o) => o.id === 'wiata-1');
    expect(wiata?.type === 'carport' && wiata.parking).toBe(true);
  });

  it('instancje: liczby na rodzaj = oczekiwane, R = 4, 4 grupy w stałej kolejności', () => {
    const grupy = instancjeZieleni(projekt.objects, srodek);
    expect(Object.fromEntries(grupy.map((g) => [g.rodzaj, g.instancje.length]))).toEqual(
      oczekiwane.instancje,
    );
    expect(grupy.filter((g) => g.instancje.length > 0)).toHaveLength(oczekiwane.budzet.R);
    expect(oczekiwane.instancje).toEqual({
      pien: 12,
      'korona-lisciasta': 8,
      'korona-iglasta': 4,
      krzew: 7,
    });
  });

  it('oczekiwane obejmują dokładnie 19 sztuk zieleni', () => {
    expect(Object.keys(oczekiwane.obwiednie3dMm).sort()).toEqual(
      projekt.objects
        .filter((o) => KATEGORIA[o.type] === 'zielen')
        .map((o) => o.id)
        .sort(),
    );
  });

  const sprawdz = (id: string, wmm: { min: number[]; max: number[] }) => {
    const e = oczekiwane.obwiednie3dMm[id] as { min: Trojka; max: Trojka };
    for (const k of ['min', 'max'] as const)
      for (let i = 0; i < 3; i++)
        expect(
          Math.abs((wmm[k][i] as number) - (e[k][i] as number)),
          `${id} ${k}[${i}]`,
        ).toBeLessThan(TOLERANCJA_MM + ZAOKRAGLENIE_OCZEKIWANYCH_MM);
  };

  it.each(Object.keys(oczekiwane.obwiednie3dMm))(
    '%s: obwiednia siatkaObiektu = oczekiwana',
    (id) => {
      const o = projekt.objects.find((x) => x.id === id);
      if (!o) throw new Error(`brak obiektu ${id}`);
      const { min, max } = obwiedniaSiatki(siatkaObiektu(o, srodek));
      sprawdz(id, {
        min: [min[0] * 1000 + srodek[0], -max[2] * 1000 + srodek[1], min[1] * 1000],
        max: [max[0] * 1000 + srodek[0], -min[2] * 1000 + srodek[1], max[1] * 1000],
      });
    },
  );

  it('obwiednie z instancji (suma części jednego id) = oczekiwane', () => {
    const mm = new Map<string, { min: Trojka; max: Trojka }>();
    for (const g of instancjeZieleni(projekt.objects, srodek)) {
      const p = siatkaJednostkowa(g.rodzaj).pozycje;
      for (const i of g.instancje) {
        const min: Trojka = [Infinity, Infinity, Infinity];
        const max: Trojka = [-Infinity, -Infinity, -Infinity];
        for (let k = 0; k < p.length; k += 3) {
          for (let a = 0; a < 3; a++) {
            const v = (p[k + a] as number) * (i.skala[a] as number) + (i.przesuniecie[a] as number);
            min[a] = Math.min(min[a] as number, v);
            max[a] = Math.max(max[a] as number, v);
          }
        }
        const stare = mm.get(i.id);
        mm.set(i.id, {
          min: stare ? (stare.min.map((x, a) => Math.min(x, min[a] as number)) as Trojka) : min,
          max: stare ? (stare.max.map((x, a) => Math.max(x, max[a] as number)) as Trojka) : max,
        });
      }
    }
    expect([...mm.keys()].sort()).toEqual(Object.keys(oczekiwane.obwiednie3dMm).sort());
    for (const [id, b] of mm) {
      sprawdz(id, {
        min: [b.min[0] * 1000 + srodek[0], -b.max[2] * 1000 + srodek[1], b.min[1] * 1000],
        max: [b.max[0] * 1000 + srodek[0], -b.min[2] * 1000 + srodek[1], b.max[1] * 1000],
      });
    }
  });

  it('start pieszego zgodny z oczekiwanym, pas trasy wolny na całej długości', () => {
    const indeks = indeksSpaceru(projekt);
    const start = startPieszego(projekt, indeks);
    if (!start.ok) throw new Error('brak startu');
    expect(start.wartosc.pozycja[0]).toBeCloseTo(oczekiwane.spacer.start.pozycjaMm[0], 3);
    expect(start.wartosc.pozycja[1]).toBeCloseTo(oczekiwane.spacer.start.pozycjaMm[1], 3);
    expect((start.wartosc.odchylenie * 180) / Math.PI).toBeCloseTo(
      oczekiwane.spacer.start.odchylenieStopnie,
      3,
    );
    const [x0, x1] = oczekiwane.spacer.wolnyPasX;
    const [y0, y1] = oczekiwane.spacer.wolnyPasY;
    // Koło pieszego jest wolne w każdym punkcie pasa (krok 250 mm), także na jego skrajach.
    for (let y = y0; y <= y1; y += 250) {
      for (const x of [x0 + PROMIEN_PIESZEGO, 20000, x1 - PROMIEN_PIESZEGO]) {
        expect(czyWolne(indeks, [x, y], PROMIEN_PIESZEGO), `(${x}, ${y})`).toBe(true);
      }
    }
  });
});
