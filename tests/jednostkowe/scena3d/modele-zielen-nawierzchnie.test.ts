import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import { wysokoscDachu } from '@/projekt/dach';
import { obiektDomyslny, TYPY_OBIEKTOW } from '@/projekt/domyslne';
import { pienDrzewa, rzutObiektu, srodekObiektu, type ObiektTypu } from '@/projekt/obiekty';
import { ObiektSchemat, type Obiekt } from '@/projekt/schemat';
import { KOLORY_LINIOWE } from '@/scena3d/materialy';
import { siatkaObiektu } from '@/scena3d/modele';
import { MIN_WYSOKOSC_TARASU, wysokoscNawierzchni } from '@/scena3d/nawierzchnie';
import { miesciSieSamochod, WYMIARY_SAMOCHODU } from '@/scena3d/samochod';
import {
  liczbaTrojkatow,
  obwiedniaSiatki,
  type NazwaCzesci,
  type SiatkaObiektu,
} from '@/scena3d/siatka';
import { srednicaWlazu, srodkiWlazow } from '@/scena3d/instalacje';
import { BEZ_OKIEN, obiekt, poleTrojkatow, trojkaty } from './pomocnicze-modele';

/** Środek sceny: przesunięty, żeby test sprawdzał przeliczenie, nie tylko przypadek (0, 0). */
const SRODEK: Punkt = [1500, -700];
/** Tolerancja Float32 w metrach (0,005 mm). */
const CYFRY = 5;

type Pudlo = { min: [number, number, number]; max: [number, number, number] };

const siatka = (o: Obiekt): SiatkaObiektu => siatkaObiektu(o, SRODEK);

/** Obwiednia części (albo całości) w mm w układzie działki: (x, y, h). */
function pudloMm(s: SiatkaObiektu, czesc?: NazwaCzesci): Pudlo {
  const { min, max } = obwiedniaSiatki(s, czesc);
  // Scena (x, h, −y) względem środka → działka (x, y, h).
  return {
    min: [min[0] * 1000 + SRODEK[0], -max[2] * 1000 + SRODEK[1], min[1] * 1000],
    max: [max[0] * 1000 + SRODEK[0], -min[2] * 1000 + SRODEK[1], max[1] * 1000],
  };
}

const blisko = (a: readonly number[], b: readonly number[]) =>
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i] as number, CYFRY - 3));

function rzutBox(o: Obiekt & { pos: Punkt }): { min: Punkt; max: Punkt } {
  const rzut = rzutObiektu(o as never);
  const xs = rzut.map((p) => p[0]);
  const ys = rzut.map((p) => p[1]);
  return { min: [Math.min(...xs), Math.min(...ys)], max: [Math.max(...xs), Math.max(...ys)] };
}

/** Kwadrat koła o średnicy `size[0]` wokół środka obiektu (korona, studnia, szambo okrągłe). */
function kwadratKola(o: Obiekt & { pos: Punkt; size: Punkt; rot: number }) {
  const [cx, cy] = srodekObiektu(o as never);
  const r = o.size[0] / 2;
  return { min: [cx - r, cy - r] as Punkt, max: [cx + r, cy + r] as Punkt };
}

const nad = <T extends Obiekt['type']>(typ: T, zmiany: Record<string, unknown> = {}) =>
  obiekt({ ...obiektDomyslny(typ, `${typ}-1`, [3000, 2000]), ...zmiany }) as ObiektTypu<T>;

const OBROTY = [0, 3000, 4500, 9000, 31_000];

describe('kryterium E3-03: każdy typ obiektu ma model 3D', () => {
  it('typy ze schematu = TYPY_OBIEKTOW (nowy typ bez wartości domyślnej / palety psuje test)', () => {
    const zeSchematu = ObiektSchemat.options.map((s) => s.shape.type.value as string);
    expect([...zeSchematu].sort()).toEqual([...TYPY_OBIEKTOW].sort());
  });

  const warianty: [string, Obiekt][] = [
    ...TYPY_OBIEKTOW.map((t): [string, Obiekt] => [t, nad(t)]),
    ['tree:conifer', nad('tree', { kind: 'conifer' })],
    ['tree:conifer:h1', nad('tree', { kind: 'conifer', height: 1 })],
    ['tree:conifer:h2', nad('tree', { kind: 'conifer', height: 2 })],
    ['septic:circle', nad('septic', { shape: 'circle', size: [2000, 2000] })],
    ['septic:treatment', nad('septic', { kind: 'treatment' })],
    ['well:dug', nad('well', { kind: 'dug' })],
    ['carport:bez-auta', nad('carport', { parking: false })],
    ['terrace:elevation', nad('terrace', { elevation: 600 })],
  ];

  it.each(warianty)(
    '%s: siatka > 0 trójkątów, bez NaN i zerowych, kolory = wierzchołki',
    (_n, o) => {
      const s = siatka(o);
      expect(liczbaTrojkatow(s)).toBeGreaterThan(0);
      expect(s.pozycje.length).toBe(s.kolory.length);
      expect([...s.pozycje, ...s.kolory].every(Number.isFinite)).toBe(true);
      for (const t of trojkaty(s)) expect(poleTrojkatow([t])).toBeGreaterThan(0);
      expect(s.czesci.reduce((n, c) => n + c.liczba, 0)).toBe(liczbaTrojkatow(s));
    },
  );

  it.each(warianty)(
    '%s: żaden trójkąt nie leży w całości na h = 0 (nic w płaszczyźnie terenu)',
    (_n, o) => {
      for (const t of trojkaty(siatka(o))) expect(t.some((w) => Math.abs(w[1]) > 1e-9)).toBe(true);
    },
  );

  it('nie zmienia zamrożonego obiektu', () => {
    const o = Object.freeze(nad('tree'));
    expect(() => siatka(o)).not.toThrow();
  });
});

describe('budżety trójkątów (ADR-023)', () => {
  const trojkatow = (o: Obiekt, czesc?: NazwaCzesci) => {
    const s = siatka(o);
    return czesc ? (s.czesci.find((c) => c.nazwa === czesc)?.liczba ?? 0) : liczbaTrojkatow(s);
  };
  it('drzewo ≤ 200, krzew ≤ 150', () => {
    expect(trojkatow(nad('tree'))).toBeLessThanOrEqual(200);
    expect(trojkatow(nad('tree', { kind: 'conifer' }))).toBeLessThanOrEqual(200);
    expect(trojkatow(nad('shrub'))).toBeLessThanOrEqual(150);
  });
  it('samochód ≤ 300, miejsce postojowe z autem ≤ 320, płyta ≤ 12', () => {
    const miejsce = nad('parking');
    expect(trojkatow(miejsce, 'samochod')).toBeGreaterThan(0);
    expect(trojkatow(miejsce, 'samochod')).toBeLessThanOrEqual(300);
    expect(trojkatow(miejsce)).toBeLessThanOrEqual(320);
    for (const t of ['terrace', 'driveway'] as const) {
      expect(trojkatow(nad(t))).toBeLessThanOrEqual(12);
    }
    expect(trojkatow(nad('parking', { size: [1000, 1000] }))).toBeLessThanOrEqual(12);
  });
  it('szambo ≤ 150 (także okrągłe z dwoma włazami), studnia ≤ 120', () => {
    expect(trojkatow(nad('septic'))).toBeLessThanOrEqual(150);
    expect(
      trojkatow(nad('septic', { shape: 'circle', size: [2000, 2000], kind: 'treatment' })),
    ).toBeLessThanOrEqual(150);
    expect(trojkatow(nad('well', { kind: 'dug' }))).toBeLessThanOrEqual(120);
  });
});

describe('nawierzchnie: obwiednie 3D = 2D', () => {
  const przypadki: [string, () => Obiekt, number][] = [
    ['podjazd', () => nad('driveway', { size: [3000, 6000] }), 50],
    ['miejsce postojowe bez auta', () => nad('parking', { size: [1500, 3000] }), 70],
    ['taras na gruncie', () => nad('terrace'), MIN_WYSOKOSC_TARASU],
    ['taras 89 mm', () => nad('terrace', { elevation: 89 }), 90],
    ['taras 90 mm', () => nad('terrace', { elevation: 90 }), 90],
    ['taras 600 mm', () => nad('terrace', { elevation: 600 }), 600],
  ];
  it.each(przypadki)(
    '%s: rzut = obwiednia rzutu, pion od 0 do wysokości nawierzchni',
    (_n, fabryka, wysokosc) => {
      for (const rot of OBROTY) {
        const o = { ...fabryka(), rot } as Obiekt & { pos: Punkt };
        const { min, max } = rzutBox(o);
        const p = pudloMm(siatka(o));
        blisko(p.min, [...min, 0]);
        blisko(p.max, [...max, wysokosc]);
      }
    },
  );
  it('wierzchy nawierzchni różnią się o ≥ 20 mm (brak migotania nakładek)', () => {
    const wysokosci = [
      wysokoscNawierzchni(nad('driveway')),
      wysokoscNawierzchni(nad('parking')),
      wysokoscNawierzchni(nad('terrace')),
    ].sort((a, b) => a - b);
    expect((wysokosci[1] as number) - (wysokosci[0] as number)).toBeGreaterThanOrEqual(20);
    expect((wysokosci[2] as number) - (wysokosci[1] as number)).toBeGreaterThanOrEqual(20);
  });
});

describe('nawierzchnie: krawędź (E9-04)', () => {
  it.each([
    ['podjazd', () => nad('driveway', { size: [3000, 6000] }), 'kostka'],
    ['miejsce postojowe', () => nad('parking', { size: [1500, 3000] }), 'postoj'],
    ['taras', () => nad('terrace'), 'deski'],
  ] as const)(
    '%s: boki płyty w kolorze krawędzi, wierzch w kolorze nawierzchni',
    (_n, fabryka, kolor) => {
      const s = siatka(fabryka());
      const plyta = s.czesci.find((c) => c.nazwa === 'nawierzchnia');
      expect(plyta).toBeDefined();
      const f32 = (k: readonly number[]) => k.map(Math.fround);
      let boki = 0;
      let wierzch = 0;
      for (let t = plyta?.od ?? 0; t < (plyta?.od ?? 0) + (plyta?.liczba ?? 0); t++) {
        const y = [0, 1, 2].map((i) => s.pozycje[t * 9 + i * 3 + 1] as number);
        const kol = [0, 1, 2].map((k) => s.kolory[t * 9 + k] as number);
        if (y.every((v) => v === y[0] && v > 0)) {
          expect(kol).toEqual(f32(KOLORY_LINIOWE[kolor]));
          wierzch++;
        } else {
          expect(kol).toEqual(f32(KOLORY_LINIOWE.krawedz));
          boki++;
        }
      }
      // Prostokąt: 4 ściany po 2 trójkąty i wierzch z 2 trójkątów.
      expect([boki, wierzch]).toEqual([8, 2]);
    },
  );
});

describe('instalacje: obwiednie 3D = 2D', () => {
  it('szambo prostokątne (tank i treatment): rzut = obwiednia rzutu, pion [0, 170]', () => {
    for (const kind of ['tank', 'treatment'] as const) {
      for (const rot of OBROTY) {
        const o = nad('septic', { kind, rot, size: [2500, 1500] });
        const { min, max } = rzutBox(o);
        const p = pudloMm(siatka(o));
        blisko(p.min, [...min, 0]);
        blisko(p.max, [...max, 170]);
      }
    }
  });
  it('szambo okrągłe: kwadrat koła, pion [0, 170]', () => {
    for (const rot of OBROTY) {
      const o = nad('septic', { shape: 'circle', size: [2000, 2000], rot, kind: 'treatment' });
      const { min, max } = kwadratKola(o);
      const p = pudloMm(siatka(o));
      blisko(p.min, [...min, 0]);
      blisko(p.max, [...max, 170]);
    }
  });
  it('włazy: tank — jeden w środku, treatment — dwa w 1/3 i 2/3 osi x; średnica ≤ 600 i 0,6 boku', () => {
    const tank = nad('septic', { size: [3000, 2000] });
    const wlaz = pudloMm(siatka(tank), 'wlazy');
    blisko([wlaz.min[0], wlaz.max[0]], [3000 + 1500 - 300, 3000 + 1500 + 300]);
    const dwa = nad('septic', { kind: 'treatment', size: [3000, 2000] });
    const w2 = pudloMm(siatka(dwa), 'wlazy');
    // Włazy w 1/3 i 2/3 szerokości: skrajne krawędzie ± promień.
    blisko([w2.min[0], w2.max[0]], [3000 + 1000 - 300, 3000 + 2000 + 300]);
    const maly = nad('septic', { shape: 'circle', size: [500, 500] });
    expect(srednicaWlazu(maly)).toBeCloseTo(300);
    const wm = pudloMm(siatka(maly), 'wlazy');
    expect(wm.max[0] - wm.min[0]).toBeCloseTo(300, 2);
  });
  it('włazy treatment nie nachodzą na siebie ani nie wychodzą poza szambo (małe szamba)', () => {
    for (const shape of ['rect', 'circle'] as const) {
      for (const szer of [300, 600, 1000, 1500, 1800, 3000]) {
        const o = nad('septic', {
          kind: 'treatment',
          shape,
          size: shape === 'circle' ? [szer, szer] : [szer, Math.round(szer / 2)],
        });
        const [a, b] = srodkiWlazow(o) as [Punkt, Punkt];
        const promien = srednicaWlazu(o) / 2;
        expect(b[0] - a[0] - 2 * promien).toBeGreaterThan(0);
        const w = pudloMm(siatka(o), 'wlazy');
        expect(w.min[0]).toBeGreaterThanOrEqual(pudloMm(siatka(o), 'pokrywa').min[0] - 0.01);
        expect(w.max[0]).toBeLessThanOrEqual(pudloMm(siatka(o), 'pokrywa').max[0] + 0.01);
        // Rozstaw skrajnych krawędzi = odstęp środków + średnica (dwa osobne walce).
        expect(w.max[0] - w.min[0]).toBeCloseTo(b[0] - a[0] + 2 * promien, 1);
      }
    }
  });
  it('studnia kopana do 800, wiercona do 300; kwadrat koła', () => {
    for (const [kind, h] of [
      ['dug', 800],
      ['drilled', 300],
    ] as const) {
      for (const rot of OBROTY) {
        const o = nad('well', { kind, rot, size: [1200, 1200] });
        const { min, max } = kwadratKola(o);
        const p = pudloMm(siatka(o));
        blisko(p.min, [...min, 0]);
        blisko(p.max, [...max, h]);
      }
    }
  });
});

describe('zieleń: obwiednie 3D = 2D (korona), pień z pienDrzewa', () => {
  it('drzewo liściaste i iglaste: korona = kwadrat koła, pion [0, height]', () => {
    for (const kind of ['deciduous', 'conifer'] as const) {
      for (const rot of OBROTY) {
        const o = nad('tree', { kind, rot, size: [5000, 5000], height: 9000 });
        const { min, max } = kwadratKola(o);
        const s = siatka(o);
        const korona = pudloMm(s, 'korona');
        blisko(korona.min.slice(0, 2), min);
        blisko(korona.max.slice(0, 2), max);
        const calosc = pudloMm(s);
        blisko([calosc.min[2], calosc.max[2]], [0, 9000]);
        // Całe drzewo mieści się w rzucie korony.
        blisko(calosc.min.slice(0, 2), min);
        blisko(calosc.max.slice(0, 2), max);
      }
    }
  });
  it('krzew: kwadrat koła, pion [0, height]', () => {
    for (const rot of OBROTY) {
      const o = nad('shrub', { rot, size: [1800, 1800], height: 1200 });
      const { min, max } = kwadratKola(o);
      const p = pudloMm(siatka(o));
      blisko(p.min, [...min, 0]);
      blisko(p.max, [...max, 1200]);
    }
  });
  it('korona liściasta: wierzchołek na height, spód na height − hk (hk = min(ø, 2/3 height))', () => {
    const o = nad('tree', { size: [4000, 4000], height: 6000 });
    const k = pudloMm(siatka(o), 'korona');
    blisko([k.min[2], k.max[2]], [6000 - 4000, 6000]);
    const niskie = nad('tree', { size: [8000, 8000], height: 1000 });
    const n = pudloMm(siatka(niskie), 'korona');
    // Korona spłaszczona: 2/3 wysokości.
    blisko([n.min[2], n.max[2]], [1000 - 667, 1000]);
    const p = pudloMm(siatka(niskie), 'pien');
    expect(p.max[2] - p.min[2]).toBeGreaterThanOrEqual(1000 / 3);
  });
  it('korona iglasta: stożek od round(height / 6) do height', () => {
    const o = nad('tree', { kind: 'conifer', size: [3000, 3000], height: 7000 });
    const k = pudloMm(siatka(o), 'korona');
    blisko([k.min[2], k.max[2]], [Math.round(7000 / 6), 7000]);
    const najnizsze = nad('tree', { kind: 'conifer', size: [1000, 1000], height: 1 });
    expect(liczbaTrojkatow(siatka(najnizsze))).toBeGreaterThan(0);
    expect(pudloMm(siatka(najnizsze)).max[2]).toBeCloseTo(1, 2);
  });
  it('pień: wewnątrz koła pienDrzewa, o średnicy z projektu, od terenu do środka korony', () => {
    for (const [d, kind] of [
      [200, 'deciduous'],
      [4000, 'deciduous'],
      [4000, 'conifer'],
      [30_000, 'deciduous'],
    ] as const) {
      for (const rot of [0, 4500]) {
        const o = nad('tree', { size: [d, d], kind, rot, height: 8000 });
        const { srodek, srednica } = pienDrzewa(o);
        const pien = pudloMm(siatka(o), 'pien');
        const r = srednica / 2;
        expect(pien.min[0]).toBeCloseTo(srodek[0] - r, 2);
        expect(pien.max[0]).toBeCloseTo(srodek[0] + r, 2);
        expect(pien.min[2]).toBeCloseTo(0, 2);
        expect(srednica).toBeLessThanOrEqual(d / 2);
        // Wszystkie wierzchołki pnia w kole pnia.
        for (const [x, y] of pienWierzcholki(siatka(o))) {
          expect(Math.hypot(x - srodek[0], y - srodek[1])).toBeLessThanOrEqual(r + 0.01);
        }
      }
    }
  });
});

/** Wierzchołki pnia (część `pien`) w mm w układzie działki. */
function pienWierzcholki(s: SiatkaObiektu): Punkt[] {
  return trojkaty(s, 'pien')
    .flat()
    .map(([x, , z]): Punkt => [x * 1000 + SRODEK[0], -z * 1000 + SRODEK[1]]);
}

describe('samochód', () => {
  /** Wierzchołki części `samochod` w układzie lokalnym obiektu: (u, v, h) w mm. */
  function autoLokalnie(s: SiatkaObiektu, o: { pos: Punkt; rot: number }) {
    const kat = (o.rot / 100) * (Math.PI / 180);
    return trojkaty(s, 'samochod')
      .flat()
      .map(([x, h, z]) => {
        const dx = x * 1000 + SRODEK[0] - o.pos[0];
        const dy = -z * 1000 + SRODEK[1] - o.pos[1];
        return [
          dx * Math.cos(kat) + dy * Math.sin(kat),
          -dx * Math.sin(kat) + dy * Math.cos(kat),
          h * 1000,
        ] as const;
      });
  }
  const rozpietosc = (w: readonly (readonly number[])[], k: number) => {
    const [od, doK] = zakres(w, k) as [number, number];
    return doK - od;
  };
  const zakres = (w: readonly (readonly number[])[], k: number) => [
    Math.min(...w.map((p) => p[k] as number)),
    Math.max(...w.map((p) => p[k] as number)),
  ];

  it('miejsce postojowe 2500 × 5000: auto 4500 × 1800 × 1500 wzdłuż y, wyśrodkowane, na płycie', () => {
    const o = nad('parking', { size: [2500, 5000] });
    expect(miesciSieSamochod(o)).toBe(true);
    const w = autoLokalnie(siatka(o), o);
    blisko(zakres(w, 0), [(2500 - 1800) / 2, (2500 + 1800) / 2]);
    blisko(zakres(w, 1), [(5000 - 4500) / 2, (5000 + 4500) / 2]);
    blisko(zakres(w, 2), [70, 70 + 1500]);
  });
  it('wzdłuż dłuższego boku: x dla szerokiego miejsca, y dla kwadratu', () => {
    const szerokie = nad('parking', { size: [5000, 2500] });
    const w = autoLokalnie(siatka(szerokie), szerokie);
    expect(rozpietosc(w, 0)).toBeCloseTo(4500, 2);
    const kwadrat = nad('parking', { size: [5000, 5000] });
    const k = autoLokalnie(siatka(kwadrat), kwadrat);
    expect(rozpietosc(k, 0)).toBeCloseTo(1800, 2);
    expect(rozpietosc(k, 1)).toBeCloseTo(4500, 2);
  });
  it('auto mieści się dokładnie 1800 × 4500, 1799 × 4500 — bez auta', () => {
    const dokladnie = nad('parking', { size: [1800, 4500] });
    expect(miesciSieSamochod(dokladnie)).toBe(true);
    expect(siatka(dokladnie).czesci.map((c) => c.nazwa)).toContain('samochod');
    const zaWaskie = nad('parking', { size: [1799, 4500] });
    expect(miesciSieSamochod(zaWaskie)).toBe(false);
    expect(siatka(zaWaskie).czesci.map((c) => c.nazwa)).toEqual(['nawierzchnia']);
    expect(miesciSieSamochod(nad('parking', { size: [1800, 4499] }))).toBe(false);
  });
  it('auto zawsze wewnątrz rzutu obiektu, także dla obróconych miejsc', () => {
    for (const rot of OBROTY) {
      for (const size of [
        [2500, 5000],
        [5000, 2500],
        [6000, 6000],
        [1800, 4500],
      ] as Punkt[]) {
        const o = nad('parking', { size, rot });
        const w = autoLokalnie(siatka(o), o);
        const [u0, u1] = zakres(w, 0) as [number, number];
        const [v0, v1] = zakres(w, 1) as [number, number];
        expect(u0).toBeGreaterThanOrEqual(-0.01);
        expect(u1).toBeLessThanOrEqual(size[0] + 0.01);
        expect(v0).toBeGreaterThanOrEqual(-0.01);
        expect(v1).toBeLessThanOrEqual(size[1] + 0.01);
      }
    }
  });
  it('szerokość auta (z kołami) to 1800 mm — koła nie wystają poza nadwozie', () => {
    const o = nad('parking', { size: [1800, 4500] });
    const w = autoLokalnie(siatka(o), o);
    expect(rozpietosc(w, 0)).toBeCloseTo(WYMIARY_SAMOCHODU.szerokosc, 2);
  });

  const wiata = (zmiany: Record<string, unknown> = {}) =>
    nad('carport', { size: [2040, 4740], height: 2500, roof: BEZ_OKIEN('flat'), ...zmiany });
  it('wiata: auto tylko z parking: true, gdy mieści się po odjęciu słupów i height ≥ 1600', () => {
    const ma = (o: Obiekt) => siatka(o).czesci.some((c) => c.nazwa === 'samochod');
    expect(ma(wiata())).toBe(true);
    expect(ma(wiata({ parking: false }))).toBe(false);
    expect(ma(wiata({ size: [2039, 4740] }))).toBe(false);
    expect(ma(wiata({ size: [2040, 4739] }))).toBe(false);
    expect(ma(wiata({ height: 1599 }))).toBe(false);
    expect(ma(wiata({ height: 1600 }))).toBe(true);
    expect(miesciSieSamochod(wiata({ height: 1599 }))).toBe(false);
    expect(ma(nad('gazebo'))).toBe(false);
  });
  it('auto pod wiatą: na terenie, między słupami, pod spodem dachu', () => {
    for (const roof of [
      BEZ_OKIEN('flat', { overhang: 200 }),
      BEZ_OKIEN('gable', { ridge: 'y', pitch: 2000, overhang: 0 }),
      BEZ_OKIEN('shed', { fall: 1, pitch: 1500, overhang: 100 }),
    ]) {
      for (const rot of [0, 9000]) {
        const o = wiata({ size: [3000, 5200], roof, rot });
        const w = autoLokalnie(siatka(o), o);
        const [u0, u1] = zakres(w, 0) as [number, number];
        const [v0, v1] = zakres(w, 1) as [number, number];
        expect(u0).toBeGreaterThanOrEqual(120 - 0.01);
        expect(u1).toBeLessThanOrEqual(3000 - 120 + 0.01);
        expect(v0).toBeGreaterThanOrEqual(120 - 0.01);
        expect(v1).toBeLessThanOrEqual(5200 - 120 + 0.01);
        blisko(zakres(w, 2), [0, 1500]);
        for (const [u, v] of [
          [u0, v0],
          [u1, v0],
          [u1, v1],
          [u0, v1],
        ]) {
          expect(wysokoscDachu(o, [u as number, v as number])).toBeGreaterThanOrEqual(1500);
        }
      }
    }
  });
});
