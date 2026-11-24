import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CELE_MOZAIKI,
  lokalneZPiksela,
  MAKS_BOK_MOZAIKI_PX,
  pikselMozaiki,
  planMozaiki,
  zlozMozaike,
  type CelMozaiki,
  type PlanMozaiki,
  type PlotnoMozaiki,
} from '@/gis/ortofoto';
import { naLokalny, type DzialkaGis } from '@/gis/uklad';
import { jsonZRepo, macierzUlamkowa, macierzZDanych } from './pomocnicze-gis';

interface Oczekiwany {
  blad?: true;
  poziom: number;
  mmNaPx: number;
  kafle: [number, number][];
  szerokoscPx: number;
  wysokoscPx: number;
  prostokat: { x: number; y: number; szerokosc: number; wysokosc: number };
  ostrzezenie: boolean;
}
interface Dzialka {
  nazwa: string;
  origin2180: [number, number];
  boundary: [number, number][];
  roboczy: Oczekiwany;
  przeglad: Oczekiwany;
}
const wzorzec = jsonZRepo('tests/wzorcowe/gis.mozaika.json') as { dzialki: Dzialka[] };
const macierz = macierzZDanych();
const CELE: CelMozaiki[] = ['roboczy', 'przeglad'];

function ok<T>(w: { ok: true; wartosc: T } | { ok: false; blad: unknown }): T {
  if (!w.ok) throw new Error(String(w.blad));
  return w.wartosc;
}
const site = (d: Dzialka): DzialkaGis => ({ boundary: d.boundary, origin2180: d.origin2180 });

describe('mozaika: wzorzec z mozaika-licz.py (Decimal, bez kodu aplikacji)', () => {
  it('4 działki wymagane (prostokąt, trapez, „L”, styk 4 kafli) + działka za duża', () => {
    expect(wzorzec.dzialki.map((d) => d.nazwa)).toEqual([
      'prostokat',
      'trapez',
      'L',
      'styk-4-kafli',
      'za-duza',
    ]);
  });

  it.each(wzorzec.dzialki.flatMap((d) => CELE.map((c) => [d.nazwa, c, d] as const)))(
    '%s / %s',
    (_nazwa, cel, d) => {
      const o = d[cel];
      const plan = ok(planMozaiki(site(d), cel, macierz));
      expect(plan.poziom).toBe(o.poziom);
      // dane aplikacji mają skale zaokrąglone do 8 miejsc, wzorzec — pełną precyzję capabilities
      expect(plan.mmNaPx).toBeCloseTo(o.mmNaPx, 6);
      expect(plan.kafle.map((k) => [k.kafel.wiersz, k.kafel.kolumna])).toEqual(o.kafle);
      expect([plan.szerokoscPx, plan.wysokoscPx]).toEqual([o.szerokoscPx, o.wysokoscPx]);
      // krawędzie kafli nie leżą na pełnych mm: zgodność ≤ 0,05 mm (≪ piksela)
      expect(Math.abs(plan.prostokat.xMm - o.prostokat.x)).toBeLessThan(0.05);
      expect(Math.abs(plan.prostokat.yMm - o.prostokat.y)).toBeLessThan(0.05);
      expect(Math.abs(plan.prostokat.szerokoscMm - o.prostokat.szerokosc)).toBeLessThan(0.05);
      expect(Math.abs(plan.prostokat.wysokoscMm - o.prostokat.wysokosc)).toBeLessThan(0.05);
      expect(plan.ostrzezenia.length > 0).toBe(o.ostrzezenie);
      expect(plan.cel).toBe(cel);
      expect(plan.liczbaLuk).toBe(0);
    },
  );

  it('rozdzielczość: roboczy ≤ 250 mm/px, przegląd ≈ 1 m/px; mozaika ≤ 4096 px', () => {
    for (const d of wzorzec.dzialki) {
      const r = ok(planMozaiki(site(d), 'roboczy', macierz));
      const p = ok(planMozaiki(site(d), 'przeglad', macierz));
      if (r.ostrzezenia.length === 0)
        expect(r.mmNaPx).toBeLessThanOrEqual(CELE_MOZAIKI.roboczy.maksMmNaPx);
      expect(p.mmNaPx).toBeLessThanOrEqual(1000);
      for (const m of [r, p]) {
        expect(Math.max(m.szerokoscPx, m.wysokoscPx)).toBeLessThanOrEqual(MAKS_BOK_MOZAIKI_PX);
      }
    }
    const duza = wzorzec.dzialki.find((d) => d.nazwa === 'za-duza') as Dzialka;
    expect(ok(planMozaiki(site(duza), 'roboczy', macierz)).ostrzezenia[0]).toContain(
      'mniejszej rozdzielczości',
    );
  });
});

/** Płótno testowe: zapamiętuje, gdzie narysowano który kafel. */
function plotnoTestowe() {
  const rysunki: { kafel: string; x: number; y: number; szer: number; wys: number }[] = [];
  const luki: { x: number; y: number }[] = [];
  let rozmiar: [number, number] = [0, 0];
  const plotno: PlotnoMozaiki<{ id: string }> = {
    rozmiar: (s, w) => (rozmiar = [s, w]),
    rysuj: (o, x, y, szer, wys) => rysunki.push({ kafel: o.id, x, y, szer, wys }),
    luka: (x, y) => luki.push({ x, y }),
  };
  return { plotno, rysunki, luki, rozmiar: () => rozmiar };
}

describe('mozaika: znaczniki w znanych punktach EPSG:2180', () => {
  const lewy = 100_000_000;
  const gora = 850_000_000;

  it.each(wzorzec.dzialki.flatMap((d) => CELE.map((c) => [d.nazwa, c, d] as const)))(
    '%s / %s: znacznik ląduje w miejscu naLokalny(punkt) z błędem ≤ 1 px',
    (_n, cel, d) => {
      const plan = ok(planMozaiki(site(d), cel, macierz));
      const [px] = plan.kafelPx;
      const bok = plan.mmNaPx * px; // mm terenu na kafel
      const { plotno, rysunki } = plotnoTestowe();
      zlozMozaike(plan, plotno, (k) => ({ id: `${k.wiersz}/${k.kolumna}` }));
      // znaczniki: narożniki i środek granicy + środek obszaru
      const punkty = [...d.boundary, [d.boundary[0]?.[0] ?? 0, d.boundary[2]?.[1] ?? 0]].map(
        (p) => [(p?.[0] ?? 0) + d.origin2180[0], (p?.[1] ?? 0) + d.origin2180[1]] as const,
      );
      for (const [e, n] of punkty) {
        const kol = Math.floor((e - lewy) / bok);
        const wie = Math.floor((gora - n) / bok);
        const rys = rysunki.find((r) => r.kafel === `${wie}/${kol}`);
        expect(rys).toBeDefined();
        // piksel znacznika wewnątrz kafla (jak w obrazie: współrzędna / piksel)
        const u = (e - (lewy + kol * bok)) / plan.mmNaPx;
        const v = (gora - wie * bok - n) / plan.mmNaPx;
        const naMozaice: [number, number] = [(rys?.x ?? 0) + u, (rys?.y ?? 0) + v];
        const lok = lokalneZPiksela(plan, naMozaice);
        const oczekiwane = ok(naLokalny([e, n], { origin2180: d.origin2180 }));
        expect(Math.abs(lok[0] - oczekiwane[0])).toBeLessThanOrEqual(plan.mmNaPx);
        expect(Math.abs(lok[1] - oczekiwane[1])).toBeLessThanOrEqual(plan.mmNaPx);
        const odwrotnie = pikselMozaiki(plan, oczekiwane);
        expect(Math.abs(odwrotnie[0] - naMozaice[0])).toBeLessThanOrEqual(1);
        expect(Math.abs(odwrotnie[1] - naMozaice[1])).toBeLessThanOrEqual(1);
      }
    },
  );

  it('własność: pikselMozaiki i lokalneZPiksela są wzajemnie odwrotne', () => {
    const d = wzorzec.dzialki[3] as Dzialka;
    const plan: PlanMozaiki = ok(planMozaiki(site(d), 'roboczy', macierz));
    fc.assert(
      fc.property(
        fc.double({ min: -1e6, max: 1e6, noNaN: true }),
        fc.double({ min: -1e6, max: 1e6, noNaN: true }),
        (x, y) => {
          const p = pikselMozaiki(plan, lokalneZPiksela(plan, [x, y]));
          expect(Math.abs(p[0] - x)).toBeLessThan(1e-6);
          expect(Math.abs(p[1] - y)).toBeLessThan(1e-6);
        },
      ),
    );
  });

  it('znaczniki na granicy kafla (styk 4 kafli): róg działki w pikselu styku', () => {
    const d = wzorzec.dzialki[3] as Dzialka; // środek (10 000, 10 000) = styk kafli poziomu 15 (róg zaokrąglony do mm)
    const plan = ok(planMozaiki(site(d), 'roboczy', macierz));
    const [x, y] = pikselMozaiki(plan, [10_000, 10_000]);
    expect(x).toBeCloseTo(plan.szerokoscPx / 2, 1); // ≤ 0,05 px (róg zaokrąglony do 1 mm ≪ piksela)
    expect(y).toBeCloseTo(plan.wysokoscPx / 2, 1);
  });
});

describe('mozaika: luki i składanie', () => {
  const d = wzorzec.dzialki[0] as Dzialka;

  it('brakujący kafel to luka w planie, nie błąd całości', () => {
    const plan0 = ok(planMozaiki(site(d), 'roboczy', macierz));
    const brak = [plan0.kafle[2]?.kafel ?? { wiersz: 0, kolumna: 0 }, { wiersz: -9, kolumna: -9 }];
    const plan = ok(planMozaiki(site(d), 'roboczy', macierz, brak));
    expect(plan.liczbaLuk).toBe(1);
    expect(plan.kafle.filter((k) => k.luka)).toHaveLength(1);
    expect(plan.kafle.map((k) => k.kafel)).toEqual(plan0.kafle.map((k) => k.kafel));
    const c = plotnoTestowe();
    const wynik = zlozMozaike(plan, c.plotno, (k) => ({ id: `${k.wiersz}/${k.kolumna}` }));
    expect(plan0.kafle).toHaveLength(4); // 2 × 2 kafle 512 px
    expect(wynik).toEqual({ narysowane: 3, luki: 1 });
    expect(c.rozmiar()).toEqual([plan.szerokoscPx, plan.wysokoscPx]);
    expect(c.luki).toEqual([{ x: plan.kafle[2]?.xPx, y: plan.kafle[2]?.yPx }]);
  });

  it('kafel bez obrazu (undefined) też jest luką; wszystkie na swoich miejscach', () => {
    const plan = ok(planMozaiki(site(d), 'roboczy', macierz));
    const c = plotnoTestowe();
    const w = zlozMozaike(plan, c.plotno, (k) =>
      k.kolumna === plan.kafle[0]?.kafel.kolumna ? undefined : { id: 'x' },
    );
    expect(w.luki).toBe(2); // kolumna pierwszego kafla ma 2 wiersze
    expect(w.narysowane + w.luki).toBe(plan.kafle.length);
    expect(c.rysunki.every((r) => r.szer === 512 && r.wys === 512)).toBe(true);
    expect(new Set(plan.kafle.map((k) => `${k.xPx}/${k.yPx}`)).size).toBe(plan.kafle.length);
  });
});

describe('mozaika: błędy', () => {
  it('działka bez origin2180', () => {
    const w = planMozaiki(
      {
        boundary: [
          [0, 0],
          [1, 0],
          [0, 1],
        ],
      },
      'roboczy',
      macierz,
    );
    expect(w.ok).toBe(false);
    if (!w.ok) expect(w.blad).toContain('Zaimportuj granicę z ULDK');
  });

  it('obszar poza macierzą', () => {
    const w = planMozaiki(
      {
        boundary: [
          [0, 0],
          [1000, 0],
          [0, 1000],
        ],
        origin2180: [2_000_000_000, 100_000_000],
      },
      'roboczy',
      macierz,
    );
    expect(w.ok).toBe(false);
  });

  it('za duża nawet w najgrubszym poziomie', () => {
    const w = planMozaiki(
      {
        boundary: [
          [0, 0],
          [9_000_000, 0],
          [9_000_000, 9_000_000],
        ],
        origin2180: [400_000_000, 400_000_000],
      },
      'roboczy',
      macierzUlamkowa(),
    );
    expect(w.ok).toBe(false);
    if (!w.ok) expect(w.blad).toContain('za duża');
  });

  it('za duża w poziomie roboczym, ale mieści się niżej: ostrzeżenie', () => {
    const w = ok(
      planMozaiki(
        {
          boundary: [
            [0, 0],
            [900_000, 0],
            [900_000, 900_000],
          ],
          origin2180: [400_000_000, 400_000_000],
        },
        'roboczy',
        macierz,
      ),
    );
    expect(w.ostrzezenia.length).toBeGreaterThan(0);
    expect(Math.max(w.szerokoscPx, w.wysokoscPx)).toBeLessThanOrEqual(4096);
  });
});
