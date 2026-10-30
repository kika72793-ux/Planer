import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { obiektDomyslny } from '@/projekt/domyslne';
import { poleZeZnakiem } from '@/geometria/wielokat';
import type { Projekt } from '@/projekt/schemat';
import { profilJakosci } from '@/scena3d/jakosc';
import { kameraPoczatkowa } from '@/scena3d/kamera';
import { modelSceny } from '@/scena3d/model';
import { siatkaObiektu } from '@/scena3d/modele';
import { obwiedniaSiatki } from '@/scena3d/siatka';
import { slonce } from '@/scena3d/oswietlenie';
import { MARGINES_OTOCZENIA, modelTerenu } from '@/scena3d/teren';
import {
  katNaScene,
  kierunekGeograficzny,
  mmNaScene,
  punktNaScene,
  punktRzutuNaScene,
  srodekSceny,
} from '@/scena3d/uklad';

describe('uklad', () => {
  it('zamienia mm na metry', () => {
    expect(mmNaScene(20800)).toBe(20.8);
  });
  it('środek sceny to zaokrąglony środek obwiedni', () => {
    expect(
      srodekSceny([
        [0, 0],
        [1001, 0],
        [1001, 400],
      ]),
    ).toEqual([501, 200]);
  });
  it('odwzorowuje osie (x, h, −y) i zachowuje obieg', () => {
    expect(punktNaScene([3000, 2000], [1000, 500], 1500)).toEqual([2, 1.5, -1.5]);
    expect(punktNaScene([0, 0], [0, 0])).toEqual([0, 0, 0]);
    const ccw = [
      [0, 0],
      [4000, 0],
      [4000, 3000],
    ] as const;
    const sc = ccw.map((p) => punktNaScene(p, [0, 0]));
    // pole ze znakiem w (x, −z) > 0
    expect(poleZeZnakiem(sc.map((p) => [p[0], -p[2]] as const))).toBeGreaterThan(0);
    expect(punktRzutuNaScene([1500, -500], [500, 0])).toEqual([1, -0.5]);
  });
  it('kąt i kierunek geograficzny', () => {
    expect(katNaScene(9000)).toBeCloseTo(Math.PI / 2);
    const [x, , z] = kierunekGeograficzny(0, 0);
    expect(x).toBeCloseTo(0);
    expect(z).toBeCloseTo(-1);
    const [x2, , z2] = kierunekGeograficzny(9000, 180);
    expect(x2).toBeCloseTo(Math.sin(Math.PI * 1.5));
    expect(z2).toBeCloseTo(-Math.cos(Math.PI * 1.5));
  });
});

describe('teren', () => {
  const site = projektDemo().site;
  it('otwór równa się granicy, otoczenie ma margines', () => {
    const t = modelTerenu(site);
    expect(t.otoczenie.otwor).toEqual(t.dzialka);
    const xs = t.otoczenie.zewnatrz.map((p) => p[0]);
    const dx = t.dzialka.map((p) => p[0]);
    expect(Math.min(...xs)).toBeCloseTo(Math.min(...dx) - MARGINES_OTOCZENIA / 1000);
    expect(t.granica).toHaveLength(site.boundary.length + 1);
    expect(t.granica[0]?.[1]).toBeCloseTo(0.02);
  });
  it('bok drogi tylko gdy jest ustawiony', () => {
    expect(modelTerenu({ ...site, road: undefined }).bokDrogi).toBeNull();
    const t = modelTerenu({ ...site, road: { edge: site.boundary.length - 1 } });
    expect(t.bokDrogi).toEqual([t.granica[site.boundary.length - 1], t.granica[0]]);
  });
  it('działka „L” zachowuje wszystkie wierzchołki', () => {
    const l = [
      [0, 0],
      [10000, 0],
      [10000, 4000],
      [4000, 4000],
      [4000, 10000],
      [0, 10000],
    ] as [number, number][];
    expect(modelTerenu({ boundary: l, road: undefined }).dzialka).toHaveLength(6);
  });
});

describe('wysokości nawierzchni i instalacji (ADR-023)', () => {
  const wysokosc = (typ: Parameters<typeof obiektDomyslny>[0]) =>
    obwiedniaSiatki(siatkaObiektu(obiektDomyslny(typ, 'o', [1000, 1000]), [0, 0])).max[1];
  it('taras na gruncie 90 mm, podjazd 50 mm, miejsce postojowe 70 mm + auto', () => {
    expect(wysokosc('terrace')).toBeCloseTo(0.09, 6);
    expect(wysokosc('driveway')).toBeCloseTo(0.05, 6);
    expect(wysokosc('parking')).toBeCloseTo(0.07 + 1.5, 6);
  });
  it('studnia kopana 800 mm, szambo 170 mm (właz)', () => {
    const studnia = obiektDomyslny('well', 's', [1000, 1000]);
    if (studnia.type !== 'well') throw new Error('typ');
    const kopana = siatkaObiektu({ ...studnia, kind: 'dug' }, [0, 0]);
    expect(obwiedniaSiatki(kopana).max[1]).toBeCloseTo(0.8, 6);
    expect(wysokosc('septic')).toBeCloseTo(0.17, 6);
  });
  it('taras z podniesioną posadzką ma wysokość elevation', () => {
    const t = { ...obiektDomyslny('terrace', 't', [0, 0]) };
    if (t.type !== 'terrace') throw new Error('typ');
    const s = siatkaObiektu({ ...t, elevation: 300 }, [0, 0]);
    expect(obwiedniaSiatki(s).max[1]).toBeCloseTo(0.3, 6);
  });
});

describe('kamera i oświetlenie', () => {
  const obw = { min: [-10, -24] as [number, number], max: [10, 24] as [number, number] };
  it('kamera widzi całą działkę od południa', () => {
    const k = kameraPoczatkowa(obw, 45, 16 / 9);
    expect(k.cel).toEqual([0, 0, 0]);
    expect(k.pozycja[2]).toBeGreaterThan(0);
    expect(k.pozycja[1]).toBeGreaterThan(0);
    const r = Math.hypot(20, 48) / 2;
    expect(Math.hypot(...k.pozycja)).toBeGreaterThan(r);
    expect(k.maxOdleglosc).toBeGreaterThanOrEqual(Math.hypot(...k.pozycja));
    // portret — dalej niż pejzaż
    const w = kameraPoczatkowa(obw, 45, 0.5);
    expect(Math.hypot(...w.pozycja)).toBeGreaterThan(Math.hypot(...k.pozycja));
    expect(kameraPoczatkowa({ min: [1, 2], max: [1, 2] }, 45, 1).cel).toEqual([1, 0, -2]);
  });
  it('słońce od południa, obszar cieni obejmuje działkę + 10 m', () => {
    const s = slonce(0, obw);
    expect(s.pozycja[2]).toBeGreaterThan(0);
    expect(s.pozycja[1]).toBeGreaterThan(0);
    const r = Math.hypot(20, 48) / 2 + 10;
    expect(s.obszarCieni.prawo).toBeGreaterThanOrEqual(r);
    expect(s.obszarCieni.lewo).toBeLessThanOrEqual(-r);
    const wschod = slonce(9000, obw);
    expect(Math.abs(wschod.pozycja[0])).toBeGreaterThan(Math.abs(wschod.pozycja[2]));
    expect(slonce(0, { min: [0, 3], max: [2, 5] }).cel).toEqual([1, 0, -4]);
  });
  it('profil jakości', () => {
    // ADR-025: profil to poziom startowy i promień cienia; DPR i mapa wynikają z tabeli poziomów.
    expect(profilJakosci(true)).toEqual({ poziomStartowy: 1, promienCieni: 1 });
    expect(profilJakosci(false)).toEqual({ poziomStartowy: 0, promienCieni: 3 });
  });
});

function zamroz<T>(x: T): T {
  if (x && typeof x === 'object') {
    for (const v of Object.values(x)) zamroz(v);
    Object.freeze(x);
  }
  return x;
}

describe('modelSceny', () => {
  it('nie rzuca i nie zmienia zamrożonego projektu', () => {
    const p: Projekt = zamroz(structuredClone(projektDemo()));
    const kopia = JSON.stringify(p);
    const m = modelSceny(p.site);
    expect(JSON.stringify(p)).toBe(kopia);
    expect(m.teren.dzialka).toHaveLength(p.site.boundary.length);
  });
});
