import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { applyPatches } from 'immer';
import { describe, expect, it } from 'vitest';
import { odlegloscPunktOdcinek, type Punkt } from '@/geometria/odcinki';
import { czyProsty, obwod, pole, poleZeZnakiem } from '@/geometria/wielokat';
import { projektDemo } from '@/projekt/demo';
import {
  importujGraniceUldk,
  parsujWktWielokatow,
  TOLERANCJA_WSPOLLINIOWOSCI,
} from '@/projekt/importUldk';
import { zastosuj } from '@/projekt/operacje';

interface Fikstura {
  nazwa: string;
  region: string;
  origin: [string, string];
  wkt: string;
  poleEwidencyjneM2: number;
  wierzcholkiPoUproszczeniu: number;
  ostrzezenia: number;
}

const FIKSTURY = JSON.parse(
  readFileSync(new URL('../../fikstury/uldk/dzialki-syntetyczne.json', import.meta.url), 'utf8'),
) as Fikstura[];

const importuj = (wkt: string, id = '146501_8.0101.1') => {
  const w = importujGraniceUldk(wkt, id);
  if (!w.ok) throw new Error(w.blad);
  return w.wartosc;
};

/** Metry z dokładnością do mm jako tekst — bez błędów zaokrągleń przy budowie WKT. */
const m = (mm: number) => (mm / 1000).toFixed(3);
const wktZMm = (punkty: readonly Punkt[]) =>
  `POLYGON((${[...punkty, punkty[0] as Punkt].map(([x, y]) => `${m(x)} ${m(y)}`).join(',')}))`;

describe('importujGraniceUldk — 10 działek syntetycznych (E4-02)', () => {
  it('fikstury: 10 działek z 10 różnych regionów', () => {
    expect(FIKSTURY).toHaveLength(10);
    expect(new Set(FIKSTURY.map((f) => f.region)).size).toBe(10);
  });

  it.each(FIKSTURY)(
    '$nazwa ($region): pole zgodne, mm całkowite, CCW, operacja przechodzi',
    (f) => {
      const { operacja, poleMm2, ostrzezenia } = importuj(f.wkt);
      const ewid = f.poleEwidencyjneM2 * 1e6;
      const roznica = Math.abs(poleMm2 - ewid) / ewid;
      expect(roznica).toBeLessThan(0.005);
      expect(roznica).toBeLessThan(0.0001);
      expect(operacja.boundary).toHaveLength(f.wierzcholkiPoUproszczeniu);
      expect(operacja.boundary[0]).toEqual([0, 0]);
      expect(operacja.boundary.flat().every(Number.isInteger)).toBe(true);
      expect(operacja.origin2180.every(Number.isInteger)).toBe(true);
      expect(poleZeZnakiem(operacja.boundary)).toBeGreaterThan(0);
      expect(czyProsty(operacja.boundary)).toBe(true);
      expect(ostrzezenia).toHaveLength(f.ostrzezenia);
      expect(Number.isInteger(operacja.north)).toBe(true);

      const zmiana = zastosuj(projektDemo(), operacja);
      if (!zmiana.ok) throw new Error(zmiana.blad.komunikaty.join('\n'));
      const site = zmiana.wartosc.projekt.site;
      expect(site.source).toBe('uldk');
      expect(site.parcelId).toBe('146501_8.0101.1');
      expect(site.boundary).toEqual(operacja.boundary);
      expect(site.road).toBeUndefined();
    },
  );

  it('punkt zerowy = pierwszy narożnik WKT; pierwszy punkt na środku boku jest pomijany', () => {
    const [e, n] = ['637412.35', '486215.70'].map((x) => Math.round(Number(x) * 1000));
    expect(importuj(FIKSTURY[0]?.wkt ?? '').operacja.origin2180).toEqual([e, n]);
    const pas = FIKSTURY.find((f) => f.nazwa.startsWith('pas-12x60'));
    const { operacja } = importuj(pas?.wkt ?? '');
    expect(operacja.origin2180).toEqual([770_666_180, 580_392_710]);
    expect(operacja.boundary).toEqual([
      [0, 0],
      [-12000, 0],
      [-12000, -60000],
      [0, -60000],
    ]);
  });

  it('CW → CCW z zachowaniem pierwszego narożnika (trapez)', () => {
    const trapez = FIKSTURY.find((f) => f.nazwa === 'trapez-cw');
    expect(importuj(trapez?.wkt ?? '').operacja.boundary).toEqual([
      [0, 0],
      [30000, 0],
      [25000, 25000],
      [5000, 25000],
    ]);
  });

  it('otwór pominięty z ostrzeżeniem', () => {
    const f = FIKSTURY.find((x) => x.ostrzezenia > 0);
    expect(importuj(f?.wkt ?? '').ostrzezenia[0]).toMatch(/otwory/);
  });

  it('cofnięcie importu przywraca poprzednią działkę', () => {
    const przed = projektDemo();
    const zmiana = zastosuj(przed, importuj(FIKSTURY[0]?.wkt ?? '').operacja);
    if (!zmiana.ok) throw new Error('import');
    const cofniety = applyPatches(zmiana.wartosc.projekt, zmiana.wartosc.latkiOdwrotne);
    expect(cofniety).toEqual(przed);
  });

  it('kolejność osi północ-wschód daje tę samą granicę', () => {
    const f = FIKSTURY[2] as Fikstura;
    const zamienione = f.wkt.replace(/(-?[\d.]+) (-?[\d.]+)/g, '$2 $1');
    const w = importujGraniceUldk(zamienione, 'x', 'polnoc-wschod');
    expect(w.ok && w.wartosc.operacja).toEqual(importuj(f.wkt, 'x').operacja);
  });

  it('północ: zbieżność południków — Szczecin na zachód (north małe dodatnie), Białystok na wschód', () => {
    const north = (nazwa: string) =>
      importuj(FIKSTURY.find((f) => f.region === nazwa)?.wkt ?? '').operacja.north;
    expect(north('Szczecin')).toBeGreaterThan(200);
    expect(north('Szczecin')).toBeLessThan(500);
    expect(north('Białystok')).toBeGreaterThan(36000 - 450);
    expect(north('Białystok')).toBeLessThan(36000 - 200);
  });
});

describe('importujGraniceUldk — błędy', () => {
  const kwadrat =
    'POLYGON((500000 400000,500010 400000,500010 400010,500000 400010,500000 400000))';
  it.each([
    [
      'MULTIPOLYGON z dwiema częściami',
      `MULTIPOLYGON(((${kwadrat.slice(9, -2)})),((1 1,2 1,2 2,1 1)))`,
      /2 oddzielnych części/,
    ],
    ['inny układ', `SRID=4326;${kwadrat}`, /EPSG:4326/],
    ['nie wielokąt', 'POINT(1 2)', /nie jest wielokątem/],
    ['śmieci', 'POLYGON((1 2, 3 4', /Niepoprawny zapis/],
    ['nadmiarowy tekst', `${kwadrat} x`, /Niepoprawny zapis/],
    ['trzy współrzędne', 'POLYGON((1 2 3,4 5 6,7 8 9,1 2 3))', /oczekiwano x y/],
    ['zagnieżdżenie za płytkie', 'POLYGON(1 2,3 4,5 6)', /oczekiwano x y/],
    ['pusty', 'POLYGON EMPTY', /Niepoprawny zapis/],
    ['zerowe pole', 'POLYGON((0 0,10 0,20 0,0 0))', /zerowe pole/],
    ['ósemka', 'POLYGON((0 0,10 10,10 0,0 10,0 0))', /przecina się/],
    [
      'za duża',
      'POLYGON((100000 100000,120000 100000,120000 120000,100000 100000))',
      /większa niż 10 km/,
    ],
    ['za mało punktów', 'POLYGON((0 0,1 1,0 0))', /zerowe pole/],
  ])('%s', (_, wkt, komunikat) => {
    const w = importujGraniceUldk(wkt, 'x');
    expect(!w.ok && w.blad).toMatch(komunikat);
  });

  it('pusty identyfikator', () => {
    expect(importujGraniceUldk(kwadrat, ' ').ok).toBe(false);
  });

  it('parser: POLYGON i MULTIPOLYGON, wielkość liter, odstępy, wykładnik', () => {
    const w = parsujWktWielokatow(' srid=2180 ; polygon ( ( 1 2 , 3e0 4 , 5 6 , 1 2 ) )');
    expect(w.ok && w.wartosc).toEqual([
      [
        [
          [1, 2],
          [3, 4],
          [5, 6],
          [1, 2],
        ],
      ],
    ]);
  });
});

describe('importujGraniceUldk — własności', () => {
  /** Wielokąt gwiaździsty (prosty): rosnące kąty, losowe promienie, środek w (0, 0). */
  const gwiazda = fc
    .uniqueArray(fc.integer({ min: 0, max: 359 }), { minLength: 3, maxLength: 12 })
    .chain((katy) =>
      fc
        .array(fc.integer({ min: 5_000, max: 60_000 }), {
          minLength: katy.length,
          maxLength: katy.length,
        })
        .map((r) =>
          [...katy]
            .sort((a, b) => a - b)
            .map((k, i): Punkt => {
              const rad = (k * Math.PI) / 180;
              const d = r[i] as number;
              return [Math.round(d * Math.cos(rad)), Math.round(d * Math.sin(rad))];
            }),
        ),
    );
  const przesuniecie = fc.tuple(
    fc.integer({ min: 150_000_000, max: 850_000_000 }),
    fc.integer({ min: 150_000_000, max: 850_000_000 }),
  );

  it('przesunięcie origin nie zmienia granicy ani pola; CW i CCW dają ten sam wynik', () => {
    fc.assert(
      fc.property(gwiazda, przesuniecie, przesuniecie, (w, [ax, ay], [bx, by]) => {
        fc.pre(czyProsty(w));
        const a = importujGraniceUldk(wktZMm(w.map(([x, y]) => [x + ax, y + ay])), 'x');
        const b = importujGraniceUldk(wktZMm(w.map(([x, y]) => [x + bx, y + by])), 'x');
        const odwrocony = [w[0] as Punkt, ...w.slice(1).reverse()];
        const c = importujGraniceUldk(wktZMm(odwrocony.map(([x, y]) => [x + ax, y + ay])), 'x');
        // Wierzchołki wyraźnie poza prostą sąsiadów → nic nie znika, granica = wejście.
        const wyrazne = w.every(
          (p, i) =>
            odlegloscPunktOdcinek(
              p,
              w[(i + w.length - 1) % w.length] as Punkt,
              w[(i + 1) % w.length] as Punkt,
            ) >= TOLERANCJA_WSPOLLINIOWOSCI,
        );
        expect(b.ok).toBe(a.ok);
        expect(c.ok).toBe(a.ok);
        if (wyrazne) expect(a.ok).toBe(true);
        if (!a.ok || !b.ok || !c.ok) return;
        const [x0, y0] = w[0] as Punkt;
        const ccw = poleZeZnakiem(w) > 0 ? w : [w[0] as Punkt, ...w.slice(1).reverse()];
        if (wyrazne) {
          // `+ 0`: generator potrafi dać −0, a dane projektu są bez −0 (import normalizuje).
          expect(a.wartosc.operacja.boundary).toEqual(
            ccw.map(([x, y]) => [x - x0 + 0, y - y0 + 0]),
          );
        }
        expect(b.wartosc.operacja.boundary).toEqual(a.wartosc.operacja.boundary);
        expect(c.wartosc.operacja.boundary).toEqual(a.wartosc.operacja.boundary);
        expect(b.wartosc.poleMm2).toBe(a.wartosc.poleMm2);
        // Usunięte punkty współliniowe zmieniają pole co najwyżej o pas tolerancji wzdłuż obwodu.
        expect(Math.abs(a.wartosc.poleMm2 - pole(w))).toBeLessThanOrEqual(
          TOLERANCJA_WSPOLLINIOWOSCI * obwod(w),
        );
      }),
      { numRuns: 300 },
    );
  });

  it('zaokrąglenie do mm (współrzędne z ułamkami mm) daje wielokąt prosty o tym samym polu ±0,01%', () => {
    fc.assert(
      fc.property(
        gwiazda,
        przesuniecie,
        fc.double({ min: 0, max: 1, noNaN: true }),
        (w, [ax, ay], u) => {
          fc.pre(czyProsty(w) && pole(w) > 50_000_000);
          // Ułamek mm w każdej współrzędnej (jak dokładniejsze dane z ewidencji).
          const wkt = `POLYGON((${[...w, w[0] as Punkt]
            .map(
              ([x, y]) => `${((x + ax + u) / 1000).toFixed(4)} ${((y + ay - u) / 1000).toFixed(4)}`,
            )
            .join(',')}))`;
          const r = importujGraniceUldk(wkt, 'x');
          if (!r.ok) throw new Error(r.blad);
          expect(czyProsty(r.wartosc.operacja.boundary)).toBe(true);
          expect(Math.abs(r.wartosc.poleMm2 - pole(w)) / pole(w)).toBeLessThan(
            1e-4 + (TOLERANCJA_WSPOLLINIOWOSCI * obwod(w)) / pole(w),
          );
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('granica z ULDK a ręczna zmiana (recenzja E4-02)', () => {
  it('setBoundary na działce z ULDK zmienia source na manual, zostawia parcelId i origin2180', () => {
    const imp = zastosuj(projektDemo(), importuj(FIKSTURY[0]?.wkt ?? '').operacja);
    if (!imp.ok) throw new Error('import');
    const { origin2180, parcelId } = imp.wartosc.projekt.site;
    const nowa = zastosuj(imp.wartosc.projekt, {
      type: 'setBoundary',
      boundary: [
        [0, 0],
        [20_000, 0],
        [20_000, 30_000],
        [0, 30_000],
      ],
    });
    if (!nowa.ok) throw new Error('setBoundary');
    expect(nowa.wartosc.projekt.site).toMatchObject({ source: 'manual', parcelId, origin2180 });
  });
  it('setBoundary na działce demo zostawia source bez zmian', () => {
    const p = projektDemo();
    const w = zastosuj(p, { type: 'setBoundary', boundary: p.site.boundary });
    expect(w.ok && w.wartosc.projekt.site.source).toBe(p.site.source);
  });
  it('setParcel odrzuca pusty i zbyt długi identyfikator', () => {
    const op = importuj(FIKSTURY[0]?.wkt ?? '').operacja;
    expect(zastosuj(projektDemo(), { ...op, parcelId: '   ' }).ok).toBe(false);
    expect(zastosuj(projektDemo(), { ...op, parcelId: 'x'.repeat(65) }).ok).toBe(false);
  });
});
