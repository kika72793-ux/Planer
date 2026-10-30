import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { obiektDomyslny } from '@/projekt/domyslne';
import type { Obiekt, Projekt } from '@/projekt/schemat';
import {
  formatujIntensywnosc,
  formatujProcent,
  opisZrodla,
  parsujIntensywnosc,
  parsujProcent,
  porownajZPlanem,
  wskaznikiProjektu,
} from '@/reguly/wskazniki';
import { wczytajTekst } from '@/zapis/plik';

const KATALOG = new URL('../../wzorcowe/', import.meta.url);

function wzorzec(nazwa: string): { projekt: Projekt; oczekiwane: Record<string, unknown> } {
  const w = wczytajTekst(readFileSync(new URL(`${nazwa}.planer.json`, KATALOG), 'utf8'));
  if (!w.ok) throw new Error(w.blad.komunikat);
  const oczekiwane = JSON.parse(
    readFileSync(new URL(`${nazwa}.oczekiwane.json`, KATALOG), 'utf8'),
  ) as Record<string, unknown>;
  return { projekt: w.wartosc.projekt, oczekiwane };
}

describe('wskaźniki — wzorzec z ręcznym wyliczeniem (E4-08)', () => {
  const { projekt, oczekiwane } = wzorzec('plan-miejscowy-wskazniki');
  const o = oczekiwane.wskazniki as Record<string, unknown>;

  it('wskaźniki projektu zgadzają się z ręcznym wyliczeniem', () => {
    const w = wskaznikiProjektu(projekt);
    expect(w.poleDzialki).toBeCloseTo(o.poleDzialkiMm2 as number, 3);
    expect(w.powierzchniaZabudowy).toBeCloseTo(o.powierzchniaZabudowyMm2 as number, 3);
    expect(w.powierzchniaBiologicznieCzynna).toBeCloseTo(
      o.powierzchniaBiologicznieCzynnaMm2 as number,
      3,
    );
    expect(w.udzialZabudowy).toBe(o.udzialZabudowy);
    expect(w.udzialBiologicznieCzynnej).toBe(o.udzialBiologicznieCzynnej);
    expect(w.intensywnosc).toBe(o.intensywnosc);
    expect(w.budynki).toEqual(o.budynki);
  });

  it('porównanie z MPZP projektu zgadza się z ręcznym wyliczeniem', () => {
    const wynik = porownajZPlanem(projekt);
    expect(wynik).toHaveLength((o.porownanie as unknown[]).length);
    (o.porownanie as Record<string, unknown>[]).forEach((oczek, i) => {
      expect(wynik[i]).toMatchObject({ ...oczek, zrodlo: o.zrodlo });
    });
  });
});

const dom = (zmiany: Partial<Obiekt> = {}): Obiekt =>
  ({ ...(projektDemo().objects[0] as Obiekt), ...zmiany }) as Obiekt;

function zPlanem(plan: Record<string, unknown>, objects?: Obiekt[]): Projekt {
  const p = projektDemo();
  return {
    ...p,
    objects: objects ?? p.objects,
    site: {
      ...p.site,
      rules: { ...p.site.rules, local: { kind: 'WZ', reference: '', buildingLines: [], ...plan } },
    },
  } as Projekt;
}

const status = (p: Projekt, klucz: string) =>
  porownajZPlanem(p)
    .filter((w) => w.klucz === klucz)
    .map((w) => w.status);

describe('porownajZPlanem', () => {
  it('bez planu: wartości projektu, wszystkie wyniki „brak danych”, bez źródła', () => {
    const wynik = porownajZPlanem(projektDemo());
    expect(wynik.every((w) => w.status === 'brak-danych' && w.zrodlo === null)).toBe(true);
    expect(wynik.find((w) => w.klucz === 'zabudowa')?.wartosc).toBeGreaterThan(0);
  });

  it('bez budynków: wysokość i kąt dachu „brak danych”, linia bez obiektu', () => {
    const p = zPlanem({ maxHeight: 9000, buildingLines: [{ edge: 0, distance: 1000 }] }, []);
    const wynik = porownajZPlanem(p);
    expect(wynik.find((w) => w.klucz === 'wysokosc')).toMatchObject({
      status: 'brak-danych',
      wartosc: null,
      max: 9000,
    });
    expect(wynik.find((w) => w.klucz === 'kat-dachu')?.status).toBe('brak-danych');
    const linia = wynik.find((w) => w.klucz === 'linia-zabudowy');
    expect(linia).toMatchObject({ status: 'brak-danych', wartosc: null, bok: 0 });
    expect(linia && 'obiektId' in linia).toBe(false);
  });

  it('intensywność: maksimum przekroczone → nie spełnia; minimum osiągnięte → spełnia', () => {
    // Demo: dom 100 m² na 1000,48 m² → ok. 0,1.
    expect(status(zPlanem({ maxIntensity: 500 }), 'intensywnosc')).toEqual(['nie-spelnia']);
    expect(status(zPlanem({ maxIntensity: 5000 }), 'intensywnosc')).toEqual(['wymaga-sprawdzenia']);
    expect(status(zPlanem({ minIntensity: 500 }), 'intensywnosc')).toEqual(['spelnia']);
    expect(status(zPlanem({ minIntensity: 5000 }), 'intensywnosc')).toEqual(['wymaga-sprawdzenia']);
  });

  it('udziały: granice włącznie, minimum i maksimum', () => {
    const p = zPlanem({ maxCoverage: 1000, minBiological: 9000 });
    expect(status(p, 'zabudowa')).toEqual(['spelnia']);
    expect(status(p, 'biologicznie-czynna')).toEqual(['spelnia']);
    expect(status(zPlanem({ maxCoverage: 900 }), 'zabudowa')).toEqual(['nie-spelnia']);
  });

  it('linia zabudowy przy obróconym budynku i budynku za prostą boku', () => {
    // Dom 10 × 10 m obrócony o 45° — najbliższy narożnik.
    const obrocony = dom({ pos: [10000, 10000], rot: 4500 });
    const p = zPlanem({ buildingLines: [{ edge: 0, distance: 10000 }] }, [obrocony]);
    expect(porownajZPlanem(p)[5]).toMatchObject({ status: 'spelnia', wartosc: 10000 });
    const p2 = zPlanem({ buildingLines: [{ edge: 0, distance: 10001 }] }, [obrocony]);
    expect(status(p2, 'linia-zabudowy')).toEqual(['nie-spelnia']);
  });

  it('opis źródła bez numeru i daty', () => {
    expect(opisZrodla({ kind: 'WZ', reference: '  ', buildingLines: [] })).toBe('WZ');
  });
});

describe('procent i intensywność — wpisywanie i pokazywanie', () => {
  it.each([
    ['30', 3000],
    ['30,5', 3050],
    ['30.25 %', 3025],
    ['0', 0],
    ['100', 10000],
  ])('parsujProcent(%s) = %i', (t, w) => {
    expect(parsujProcent(t)).toEqual({ ok: true, wartosc: w });
  });

  it.each(['', 'abc', '30,555', '-5', '100,01'])('parsujProcent odrzuca „%s”', (t) => {
    expect(parsujProcent(t).ok).toBe(false);
  });

  it('intensywność', () => {
    expect(parsujIntensywnosc('0,6')).toEqual({ ok: true, wartosc: 6000 });
    expect(parsujIntensywnosc('1,2345')).toEqual({ ok: true, wartosc: 12345 });
    expect(parsujIntensywnosc('0,12345').ok).toBe(false);
    expect(parsujIntensywnosc('101').ok).toBe(false);
    expect(formatujIntensywnosc(6000)).toBe('0,6');
    expect(formatujIntensywnosc(20000)).toBe('2');
  });

  it('formatowanie', () => {
    expect(formatujProcent(3050)).toBe('30,5 %');
    expect(formatujProcent(3000)).toBe('30 %');
    expect(formatujProcent(1725)).toBe('17,25 %');
  });
});

describe('pokazywana wartość nie przeczy statusowi na granicy (recenzja E4-08)', () => {
  it('zabudowa 30,004 % → 30,01 % i „nie spełnia” przy ≤ 30 %; PBC 69,996 % → 69,99 % i „nie spełnia” przy ≥ 70 %', () => {
    const dom = obiektDomyslny('house', 'dom-g', [0, 0]);
    const p = zPlanem({ maxCoverage: 3000, minBiological: 7000 }, [
      { ...dom, size: [30_004, 100_000], walls: [] } as Obiekt,
    ]);
    const kwadrat: Projekt = {
      ...p,
      site: {
        ...p.site,
        boundary: [
          [0, 0],
          [100_000, 0],
          [100_000, 100_000],
          [0, 100_000],
        ],
      },
    };
    const w = wskaznikiProjektu(kwadrat);
    expect(w.udzialZabudowy).toBe(3001);
    expect(w.udzialBiologicznieCzynnej).toBe(6999);
    expect(status(kwadrat, 'zabudowa')).toEqual(['nie-spelnia']);
    expect(status(kwadrat, 'biologicznie-czynna')).toEqual(['nie-spelnia']);
  });
});
