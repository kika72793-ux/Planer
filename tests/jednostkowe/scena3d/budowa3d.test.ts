import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import surowyModel from '@dane/budowa/model-3d.json';
import surowyProces from '@dane/budowa/proces.json';
import { schematModelu3d } from '@/budowa/model3d';
import { widokBudowyNaDzien, type WidokBudowy } from '@/budowa/model3dWCzasie';
import { schematProcesu } from '@/budowa/proces';
import type { Punkt } from '@/geometria/odcinki';
import type { ObiektTypu } from '@/projekt/obiekty';
import type { Projekt } from '@/projekt/schemat';
import {
  CZESCI_BUDOWY,
  czyObiektWidoczny,
  filtrujCzesci,
  FUNDAMENT_DOMYSLNY,
  indeksMurow,
  kluczBudowy,
  stropyDoIndeksu,
} from '@/scena3d/budowa3d';
import { ARCHITEKTURA_PELNA, POZIOMY_JAKOSCI } from '@/scena3d/jakosc';
import { kolorLiniowy, KOLORY_LINIOWE } from '@/scena3d/materialy';
import { siatkaObiektu } from '@/scena3d/modele';
import { obwiedniaBryly, obwiedniaSiatki, type SiatkaObiektu } from '@/scena3d/siatka';
import { wykonczeniaDomu } from '@/scena3d/wykonczenia3d';
import { wczytajTekst } from '@/zapis/plik';
import { krawedzieOtwarte, obiekt, poleTrojkatow, trojkaty } from './pomocnicze-modele';
import { najlepszyCzasMs } from '../pomocnicze/czas';

/*
 * E16-03b: budynek „na dzień” w scenie — fundament (część `fundamenty`), filtr części i kondygnacji wg
 * `WidokBudowy`, kolor „surowy”. Wzorzec `budowa-plan` (8 dni z `.oczekiwane.json`, liczone niezależnie).
 */

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const wczytaj = (nazwa: string): Projekt => {
  const w = wczytajTekst(readFileSync(`${KATALOG}${nazwa}.planer.json`, 'utf8'));
  if (!w.ok) throw new Error(w.blad.komunikat);
  return w.wartosc.projekt;
};
const projekt = wczytaj('budowa-plan');
const dom = projekt.objects.find((o) => o.type === 'house') as ObiektTypu<'house'>;
const proces = schematProcesu.parse(surowyProces);
const model = schematModelu3d.parse(surowyModel);
const oczekiwane = JSON.parse(readFileSync(`${KATALOG}budowa-plan.oczekiwane.json`, 'utf8')) as {
  widokiBudowy: { dni: ({ dzien: string; opis: string } & WidokBudowy)[] };
};
const SRODEK: Punkt = [0, 0];
const wykonczenia = wykonczeniaDomu(dom, projekt.objects);

const widok = (dzien: string): WidokBudowy => {
  const w = widokBudowyNaDzien(proces, model, projekt, dzien, 'plan');
  if (!w) throw new Error('brak widoku');
  return w;
};
const siatka = (w: WidokBudowy | null, nad: { doKondygnacji?: string } = {}) =>
  siatkaObiektu(dom, SRODEK, ARCHITEKTURA_PELNA, {
    wykonczenia,
    budowa: w ? { widok: w } : null,
    ...nad,
  });
const czesciSiatki = (s: SiatkaObiektu) => s.czesci.filter((c) => c.liczba > 0).map((c) => c.nazwa);
const wMm = (v: [number, number, number]) => [v[0] * 1000, -v[2] * 1000, v[1] * 1000] as const;

describe('fundament', () => {
  const s = siatka(widok('2028-09-10'));

  it('parametry sceny = dane (dane/budowa/model-3d.json)', () => {
    expect(FUNDAMENT_DOMYSLNY).toEqual({
      odsadzkaMm: model.fundament.odsadzkaMm,
      wysokoscNadTerenemMm: model.fundament.wysokoscNadTerenemMm,
    });
  });

  it('obwiednia ławy ±1 mm: obrys ± odsadzka w rzucie, 0 … wysokość nad terenem w pionie', () => {
    const punkty = trojkaty(s, 'fundamenty').flat().map(wMm);
    const os = (i: 0 | 1 | 2) => punkty.map((p) => p[i]);
    // Dom 10 × 8 m w (5000, 10000).
    const oczek = [
      [4800, 9800, 0],
      [15200, 18200, 300],
    ];
    for (const i of [0, 1, 2] as const) {
      expect(Math.abs(Math.min(...os(i)) - (oczek[0]?.[i] as number)), `min${i}`).toBeLessThan(1);
      expect(Math.abs(Math.max(...os(i)) - (oczek[1]?.[i] as number)), `max${i}`).toBeLessThan(1);
    }
  });

  it('to zamknięty pierścień: wierzch = obrys + 200 minus linia wewnętrzna − 200 (pole 27,52 m²)', () => {
    expect(krawedzieOtwarte(trojkaty(s, 'fundamenty'))).toEqual([]);
    const wierzch = trojkaty(s, 'fundamenty').filter((t) =>
      t.every((v) => Math.abs(v[1] - 0.3) < 1e-6),
    );
    expect(poleTrojkatow(wierzch)).toBeCloseTo(10.4 * 8.4 - 8.8 * 6.8, 3);
  });

  it('fundament leży poza rzutem: obwiednia bryły (hak) go nie liczy', () => {
    const { min, max } = obwiedniaBryly(s);
    expect(min[0] * 1000).toBeCloseTo(5000, 3);
    expect(max[0] * 1000).toBeCloseTo(15000, 3);
    expect(obwiedniaSiatki(s, 'fundamenty').min[0] * 1000).toBeCloseTo(4800, 3);
  });
});

describe('osiem dni wzorca budowa-plan', () => {
  it.each(oczekiwane.widokiBudowy.dni.map((d) => [d.opis, d] as const))('%s', (_opis, d) => {
    const w = widok(d.dzien);
    expect(w.czesci).toEqual(d.czesci);
    const s = siatka(w);
    // Części siatki domu ⊂ lista widoku; „meble” rysuje osobny komponent, a wzorzec nie ma okien dachowych.
    const obecne = czesciSiatki(s);
    for (const c of obecne) expect(d.czesci, `${d.opis}: ${c}`).toContain(c);
    for (const c of ['fundamenty', 'sciany', 'stropy', 'schody', 'dach', 'szyby', 'skrzydla']) {
      if (d.czesci.includes(c)) expect(obecne, `${d.opis}: brak ${c}`).toContain(c);
    }
    // Części spoza listy nie mają ani jednego trójkąta.
    for (const c of CZESCI_BUDOWY) if (!d.czesci.includes(c)) expect(obecne).not.toContain(c);
  });

  it('wysokość murów rośnie z kondygnacjami: 1 → 2,6 m, 2 → pełne 5,65 m', () => {
    // Parter w toku: mury do wierzchu parteru (bez stropu), potem do wierzchu stropu, potem całość.
    expect(obwiedniaBryly(siatka(widok('2028-09-10'))).max[1]).toBeCloseTo(2.6, 6);
    expect(obwiedniaBryly(siatka(widok('2028-12-05'))).max[1]).toBeCloseTo(5.65, 6);
    expect(obwiedniaBryly(siatka(widok('2029-03-10'))).max[1]).toBeGreaterThanOrEqual(5.65);
  });

  it('kolor surowy ścian do elewacji, wnętrze surowe do tynków', () => {
    const kolory = (w: WidokBudowy) => {
      const s = siatka(w);
      const c = s.czesci.find((x) => x.nazwa === 'sciany');
      const wynik = new Set<string>();
      for (let t = (c?.od ?? 0) * 3; t < ((c?.od ?? 0) + (c?.liczba ?? 0)) * 3; t++) {
        wynik.add([...s.kolory.subarray(3 * t, 3 * t + 3)].join(','));
      }
      return wynik;
    };
    const f = (n: keyof typeof KOLORY_LINIOWE) => KOLORY_LINIOWE[n].map(Math.fround).join(',');
    const surowe = kolory(widok('2029-03-10'));
    expect(surowe.has(f('scianaSurowa'))).toBe(true);
    expect(surowe.has(f('scianaWnetrzaSurowa'))).toBe(true);
    expect(surowe.has(f('sciana'))).toBe(false);
    const gotowe = kolory(widok('2030-02-06'));
    expect(gotowe.has(f('sciana'))).toBe(true);
    expect(gotowe.has(f('scianaWewnatrz'))).toBe(true);
    expect(gotowe.has(f('scianaSurowa'))).toBe(false);
    const tynk = kolory(widok('2029-06-30'));
    expect(tynk.has(f('scianaWewnatrz'))).toBe(true);
    expect(tynk.has(f('sciana'))).toBe(true);
    expect(kolorLiniowy('#b4a58f')).toEqual(KOLORY_LINIOWE.scianaSurowa);
  });

  it('przełączenie dnia < 50 ms (siatka domu wzorca, wykończenia z pamięci)', () => {
    for (const d of oczekiwane.widokiBudowy.dni) siatka(widok(d.dzien)); // rozgrzewka (JIT)
    for (const d of oczekiwane.widokiBudowy.dni) {
      const w = widok(d.dzien);
      expect(
        najlepszyCzasMs(() => siatka(w), { rozgrzewka: 0 }),
        d.opis,
      ).toBeLessThan(50);
    }
  });
});

describe('bez widoku budowy i inne brzegi', () => {
  it('widokBudowy = null: siatka identyczna jak bez opcji (zrzuty wzorców bez zmian)', () => {
    const a = siatka(null);
    const b = siatkaObiektu(dom, SRODEK, ARCHITEKTURA_PELNA, { wykonczenia });
    expect(a.pozycje).toEqual(b.pozycje);
    expect(a.kolory).toEqual(b.kolory);
    expect(a.czesci).toEqual(b.czesci);
    expect(czesciSiatki(a)).not.toContain('fundamenty');
  });

  it('„Pokaż do kondygnacji” i widok budowy: niższe przycięcie wygrywa', () => {
    const w = widok('2029-03-10');
    const s = siatka(w, { doKondygnacji: 'dom-1-parter' });
    expect(obwiedniaBryly(s).max[1]).toBeCloseTo(2.6, 6);
  });

  it('filtrujCzesci zostawia części spoza modelu budowy; klucz widoku zależy od części i wyglądu', () => {
    const s = siatka(widok('2028-09-10'));
    const tylkoSciany = filtrujCzesci(s, (n) => n === 'sciany');
    expect(czesciSiatki(tylkoSciany)).toEqual(['sciany']);
    expect(filtrujCzesci(s, () => true)).toBe(s);
    expect(kluczBudowy(null)).toBe('');
    expect(kluczBudowy({ widok: widok('2028-09-10') })).not.toBe(
      kluczBudowy({ widok: widok('2029-03-10') }),
    );
  });

  it('obiekty: budynki wg części, reszta wg listy widoku; piwnice nie liczą się do kondygnacji', () => {
    const w = widok('2029-06-30');
    expect(czyObiektWidoczny({ id: 'dom-1', type: 'house' }, { widok: w })).toBe(true);
    expect(czyObiektWidoczny({ id: 'sciana-p-1', type: 'partition' }, { widok: w })).toBe(true);
    expect(czyObiektWidoczny({ id: 'x', type: 'tree' }, { widok: w })).toBe(false);
    expect(czyObiektWidoczny({ id: 'x', type: 'tree' }, null)).toBe(true);
    const pietra = [{ kind: 'basement' }, { kind: 'ground' }, { kind: 'upper' }];
    const wid = (m: number, s: number) =>
      ({ kondygnacjeMurow: m, kondygnacjeStropow: s }) as unknown as WidokBudowy;
    expect(indeksMurow(wid(0, 0), pietra)).toBeNull();
    expect(indeksMurow(wid(1, 0), pietra)).toBe(1);
    expect(indeksMurow(wid(2, 1), pietra)).toBeNull();
    expect(stropyDoIndeksu(wid(1, 0), pietra)).toBe(1);
    expect(stropyDoIndeksu(wid(2, 1), pietra)).toBe(2);
    expect(stropyDoIndeksu(wid(3, 3), pietra)).toBeUndefined();
  });

  it('każdy poziom jakości ma pole `budowa` (wyłącznik)', () => {
    expect(POZIOMY_JAKOSCI.every((p) => typeof p.budowa === 'boolean')).toBe(true);
  });
});

describe('własność: fundament losowego domu', () => {
  it('ława jest zamkniętą bryłą (prostokąt i „L”, dowolny obrót i grubość ścian), bez NaN', () => {
    fc.assert(
      fc.property(
        fc.record({
          w: fc.integer({ min: 3000, max: 20000 }),
          d: fc.integer({ min: 3000, max: 20000 }),
          l: fc.boolean(),
          a: fc.integer({ min: 1500, max: 12000 }),
          b: fc.integer({ min: 1500, max: 12000 }),
          rot: fc.integer({ min: 0, max: 35999 }),
          grubosc: fc.integer({ min: 100, max: 600 }),
          odsadzka: fc.integer({ min: 0, max: 500 }),
        }),
        (r) => {
          const outline = r.l
            ? [
                [0, 0],
                [r.w, 0],
                [r.w, Math.min(r.b, r.d - 1500)],
                [Math.min(r.a, r.w - 1500), Math.min(r.b, r.d - 1500)],
                [Math.min(r.a, r.w - 1500), r.d],
                [0, r.d],
              ]
            : undefined;
          const d = obiekt({
            id: 'dom-1',
            type: 'house',
            pos: [0, 0],
            rot: r.rot,
            size: [r.w, r.d],
            ...(outline ? { outline } : {}),
            height: 2700,
            wallThickness: r.grubosc,
            roof: { type: 'flat', pitch: 0, overhang: 0, windows: [] },
            walls: [],
          });
          const s = siatkaObiektu(d, SRODEK, ARCHITEKTURA_PELNA, {
            budowa: {
              widok: widok('2028-09-10'),
              fundament: { odsadzkaMm: r.odsadzka, wysokoscNadTerenemMm: 300 },
            },
          });
          expect(s.pozycje.every(Number.isFinite)).toBe(true);
          expect(krawedzieOtwarte(trojkaty(s, 'fundamenty'))).toEqual([]);
        },
      ),
      { numRuns: 300 },
    );
  });
});
