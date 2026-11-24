import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { siatkaObiektu } from '@/scena3d/modele';
import { obwiedniaSiatki } from '@/scena3d/siatka';
import { srodekSceny } from '@/scena3d/uklad';
import { wczytajTekst } from '@/zapis/plik';

/*
 * E3-03, kryterium „każdy typ obiektu ma reprezentację 3D”: obwiednie siatek wzorca
 * `zielen-i-samochody` (drzewa, krzew, nawierzchnie z autem i bez, wiaty z autem i bez, tarasy,
 * szamba, studnie) równają się wartościom policzonym ręcznie (`obwiednie3dMm`). Tolerancja jak
 * w `modele-wzorcowe.test.ts`: 0,005 mm (Float32 w metrach) — ponad 100 razy mniej niż 1 mm.
 */

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const TOLERANCJA_MM = 0.005;
type Trojka = [number, number, number];

const w = wczytajTekst(readFileSync(`${KATALOG}zielen-i-samochody.planer.json`, 'utf8'));
if (!w.ok) throw new Error(w.blad.komunikat);
const projekt = w.wartosc.projekt;
const oczekiwane = (
  JSON.parse(readFileSync(`${KATALOG}zielen-i-samochody.oczekiwane.json`, 'utf8')) as {
    obwiednie3dMm: Record<string, { min: Trojka; max: Trojka }>;
  }
).obwiednie3dMm;
const srodek = srodekSceny(projekt.site.boundary);

describe('wzorzec zielen-i-samochody: obwiednie 3D = wartości policzone ręcznie', () => {
  it('wzorzec jest w schemacie 9, bez migracji, a środek sceny to środek działki 40 × 50 m', () => {
    expect(projekt.schemaVersion).toBe(19);
    expect(w.ok && w.wartosc.migracje).toEqual([]);
    expect(srodek).toEqual([20000, 25000]);
  });

  it('oczekiwane obejmują wszystkie obiekty wzorca', () => {
    expect(Object.keys(oczekiwane).sort()).toEqual(projekt.objects.map((o) => o.id).sort());
  });

  it('wzorzec pokrywa każdy wariant z ADR-023', () => {
    const warianty = new Set(
      projekt.objects.map((o) =>
        [
          o.type,
          'kind' in o ? o.kind : '',
          'shape' in o ? o.shape : '',
          'parking' in o ? o.parking : '',
        ]
          .filter((x) => x !== '')
          .join(':'),
      ),
    );
    for (const v of [
      'tree:deciduous',
      'tree:conifer',
      'shrub',
      'driveway',
      'parking',
      'carport:true',
      'carport:false',
      'terrace',
      'septic:tank:rect',
      'septic:treatment:circle',
      'septic:treatment:rect',
      'well:dug',
      'well:drilled',
    ])
      expect(warianty.has(v), v).toBe(true);
    expect(projekt.objects.filter((o) => o.type === 'parking' && o.rot !== 0)).toHaveLength(1);
    const podjazd = projekt.objects.find((o) => o.type === 'driveway' && o.id === 'podjazd-1');
    const postoj4 = projekt.objects.find((o) => o.type === 'parking' && o.id === 'postoj-4');
    if (podjazd?.type !== 'driveway' || postoj4?.type !== 'parking') throw new Error('brak');
    // postoj-4 leży w całości na podjeździe-1 (oba bez obrotu).
    expect(postoj4.pos[0]).toBeGreaterThanOrEqual(podjazd.pos[0]);
    expect(postoj4.pos[1]).toBeGreaterThanOrEqual(podjazd.pos[1]);
    expect(postoj4.pos[0] + postoj4.size[0]).toBeLessThanOrEqual(podjazd.pos[0] + podjazd.size[0]);
    expect(postoj4.pos[1] + postoj4.size[1]).toBeLessThanOrEqual(podjazd.pos[1] + podjazd.size[1]);
    expect(
      projekt.objects
        .filter((o) => o.type === 'terrace')
        .map((o) => 'elevation' in o && o.elevation),
    ).toEqual([0, 600]);
  });

  it.each(Object.keys(oczekiwane))('%s', (id) => {
    const o = projekt.objects.find((x) => x.id === id);
    if (!o) throw new Error(`brak obiektu ${id}`);
    const { min, max } = obwiedniaSiatki(siatkaObiektu(o, srodek));
    // Scena (x, h, −y) → działka (x, y, h) w mm.
    const wmm = {
      min: [min[0] * 1000 + srodek[0], -max[2] * 1000 + srodek[1], min[1] * 1000],
      max: [max[0] * 1000 + srodek[0], -min[2] * 1000 + srodek[1], max[1] * 1000],
    };
    const e = oczekiwane[id] as { min: Trojka; max: Trojka };
    for (const k of ['min', 'max'] as const)
      for (let i = 0; i < 3; i++)
        expect(
          Math.abs((wmm[k][i] as number) - (e[k][i] as number)),
          `${id} ${k}[${i}]`,
        ).toBeLessThan(TOLERANCJA_MM);
  });

  it('samochód jest tylko na miejscach i pod wiatami, które go mieszczą', () => {
    const maAuto = (id: string) =>
      siatkaObiektu(
        projekt.objects.find((o) => o.id === id) ?? (null as never),
        srodek,
      ).czesci.some((c) => c.nazwa === 'samochod');
    const z = ['postoj-1', 'postoj-3', 'postoj-4', 'wiata-1'];
    const bez = [
      'postoj-2',
      'wiata-2',
      'wiata-3',
      'podjazd-1',
      'taras-1',
      'szambo-1',
      'szambo-3',
      'drzewo-1',
    ];
    for (const id of z) expect(maAuto(id), id).toBe(true);
    for (const id of bez) expect(maAuto(id), id).toBe(false);
  });
});
