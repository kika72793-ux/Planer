import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  kafleObszaru,
  MAKS_KAFLI_OBSZARU,
  polozenieKafla,
  poziomDlaRozdzielczosci,
  type Kafel,
} from '@/gis/kafle';
import type { Obszar2180Mm } from '@/gis/uklad';
import { wczytajUslugi } from '@/gis/uslugi';
import {
  jsonZRepo,
  macierzKratowa,
  macierzUlamkowa,
  macierzZDanych,
  ORIGIN,
  surowaUsluga,
} from './pomocnicze-gis';

/** Pomiar pod pokryciem: najlepszy z 15 ≈ 0,3–0,6 ms; próg ≈ 2× najgorszego pomiaru. */
const PROG_MS = 1.2;

interface Przypadek {
  nazwa: string;
  poziom: number;
  origin2180: [number, number];
  obszar: Obszar2180Mm;
  blad?: true;
  kafle?: [number, number][];
  polozenia?: {
    wiersz: number;
    kolumna: number;
    x: number;
    y: number;
    szerokosc: number;
    wysokosc: number;
  }[];
}
const wzorzec = jsonZRepo('tests/wzorcowe/gis.kafle.json') as {
  macierz: unknown[];
  przypadki: Przypadek[];
};
const macierz = macierzZDanych();
/** Macierz z całkowitym rozmiarem kafla (140 000 mm) — do własności algebraicznych kafli. */
const kratowa = macierzKratowa();
const LEWY = 100_000_000;
const GORA = 850_000_000;
const BOK = 140_000;

function ok<T>(w: { ok: true; wartosc: T } | { ok: false; blad: unknown }): T {
  if (!w.ok) throw new Error(String(w.blad));
  return w.wartosc;
}

describe('kafle: wzorzec ze skryptu kafle-licz.py (Decimal, bez kodu aplikacji)', () => {
  it('ma 6 obszarów poprawnych i co najmniej jeden błędny', () => {
    expect(wzorzec.przypadki.filter((p) => !p.blad).length).toBeGreaterThanOrEqual(6);
    expect(wzorzec.przypadki.some((p) => p.blad)).toBe(true);
  });

  it.each(wzorzec.przypadki.map((p) => [p.nazwa, p] as const))('%s', (_nazwa, p) => {
    const w = kafleObszaru(p.obszar, p.poziom, macierz);
    if (p.blad) {
      expect(w.ok).toBe(false);
      return;
    }
    const kafle = ok(w);
    expect(kafle.map((k) => [k.wiersz, k.kolumna])).toEqual(p.kafle);
    expect(kafle).toHaveLength(p.polozenia?.length ?? -1);
    const mmNaPx = macierz.poziomy[p.poziom]?.mmNaPx ?? 0;
    kafle.forEach((k, i) => {
      const oczekiwane = p.polozenia?.[i];
      const pol = ok(polozenieKafla(k, { origin2180: p.origin2180 }, macierz));
      // ±0,5 piksela (w mm terenu)
      for (const [wynik, wzor] of [
        [pol.xMm, oczekiwane?.x],
        [pol.yMm, oczekiwane?.y],
        [pol.szerokoscMm, oczekiwane?.szerokosc],
        [pol.wysokoscMm, oczekiwane?.wysokosc],
      ] as const) {
        expect(Math.abs(wynik - (wzor ?? Number.NaN))).toBeLessThanOrEqual(0.5 * mmNaPx);
      }
      // prawdziwe skale mają 8 miejsc po kropce (dane aplikacji) vs pełna precyzja capabilities (wzorzec):
      // rozbieżność ≪ piksela — sprawdzamy ją jawnie (≤ 0,05 mm)
      expect(Math.abs(pol.xMm - (oczekiwane?.x ?? Number.NaN))).toBeLessThan(0.05);
      expect(Math.abs(pol.yMm - (oczekiwane?.y ?? Number.NaN))).toBeLessThan(0.05);
    });
  });

  it('macierz z capabilities = dane/gis/uslugi.json', () => {
    expect(surowaUsluga().orto.poziomy).toEqual(wzorzec.macierz);
  });
});

describe('kafle: pułapka osi TopLeftCorner (północ, wschód)', () => {
  const przypadek = wzorzec.przypadki[0] as Przypadek;

  it('zamienione miejscami: dane odrzucone przy wczytaniu', () => {
    const surowa = surowaUsluga();
    const zamienione = {
      ...surowa,
      orto: {
        ...surowa.orto,
        poziomy: surowa.orto.poziomy.map((p) => ({
          ...p,
          lewyGornyRogPolnocWschod: [...(p.lewyGornyRogPolnocWschod as string[])].reverse(),
        })),
      },
    };
    const w = wczytajUslugi(zamienione);
    expect(w.ok).toBe(false);
    if (!w.ok) expect(w.blad.join(' ')).toContain('północ, wschód');
  });

  it('gdyby przeszły, wynik byłby inny niż poprawny', () => {
    const poprawny = ok(kafleObszaru(przypadek.obszar, przypadek.poziom, macierz));
    const zamieniona = {
      ...macierz,
      poziomy: macierz.poziomy.map((p) => ({
        ...p,
        lewyWschodMm: p.gornyPolnocMm,
        gornyPolnocMm: p.lewyWschodMm,
      })),
    };
    const w = kafleObszaru(przypadek.obszar, przypadek.poziom, zamieniona);
    expect(w.ok ? w.wartosc : null).not.toEqual(poprawny);
  });
});

describe('kafle: błędy', () => {
  // jeden kafel macierzy kratowej (kolumna 1000, wiersz 1000)
  const obszar: Obszar2180Mm = {
    minWschod: LEWY + 1000 * BOK,
    minPolnoc: GORA - 1001 * BOK,
    maxWschod: LEWY + 1001 * BOK,
    maxPolnoc: GORA - 1000 * BOK,
  };

  it.each([-1, 1.5, 17, 99, Number.NaN])('nieznany poziom %d', (poziom) => {
    expect(kafleObszaru(obszar, poziom, macierz).ok).toBe(false);
    expect(
      polozenieKafla({ poziom, wiersz: 0, kolumna: 0 }, { origin2180: ORIGIN }, macierz).ok,
    ).toBe(false);
  });

  it('niepoprawny obszar', () => {
    expect(kafleObszaru({ ...obszar, minWschod: 0.5 }, 0, kratowa).ok).toBe(false);
    expect(kafleObszaru({ ...obszar, maxWschod: Number.NaN }, 0, kratowa).ok).toBe(false);
    expect(kafleObszaru({ ...obszar, maxWschod: obszar.minWschod - 1 }, 0, kratowa).ok).toBe(false);
    expect(kafleObszaru({ ...obszar, maxPolnoc: obszar.minPolnoc - 1 }, 0, kratowa).ok).toBe(false);
  });

  it('limit kafli: dokładnie MAKS jeszcze przechodzi, MAKS+1 nie', () => {
    const wys = BOK;
    const wierszy = MAKS_KAFLI_OBSZARU / 20;
    const dobry = {
      ...obszar,
      maxWschod: obszar.minWschod + 20 * wys,
      minPolnoc: obszar.maxPolnoc - wierszy * wys,
    };
    expect(ok(kafleObszaru(dobry, 0, kratowa))).toHaveLength(MAKS_KAFLI_OBSZARU);
    const za = { ...dobry, minPolnoc: dobry.minPolnoc - wys };
    expect(kafleObszaru(za, 0, kratowa).ok).toBe(false);
  });

  it('położenie: brak origin2180 i kafel poza macierzą', () => {
    const k: Kafel = { poziom: 0, wiersz: 0, kolumna: 0 };
    expect(polozenieKafla(k, {}, kratowa).ok).toBe(false);
    const p = kratowa.poziomy[0];
    for (const zly of [
      { ...k, wiersz: -1 },
      { ...k, kolumna: -1 },
      { ...k, wiersz: p?.wysokoscMacierzy ?? 0 },
      { ...k, kolumna: p?.szerokoscMacierzy ?? 0 },
      { ...k, wiersz: 0.5 },
      { ...k, kolumna: Number.NaN },
    ]) {
      expect(polozenieKafla(zly, { origin2180: ORIGIN }, kratowa).ok).toBe(false);
    }
  });
});

describe('kafle: własności', () => {
  const pKrat = kratowa.poziomy[0];
  const szer = BOK;
  const pole = fc
    .record({
      e: fc.integer({ min: LEWY, max: 840_000_000 }),
      n: fc.integer({ min: 140_000_000, max: 840_000_000 }),
      dE: fc.integer({ min: 1, max: 1_200_000 }),
      dN: fc.integer({ min: 1, max: 1_200_000 }),
    })
    .map(({ e, n, dE, dN }): Obszar2180Mm => ({
      minWschod: e,
      minPolnoc: n,
      maxWschod: e + dE,
      maxPolnoc: n + dN,
    }));
  const zero = { origin2180: [0, 0] as [number, number] };

  it('granice: kafle pokrywają obszar, są najmniejsze i mieszczą się w macierzy', () => {
    fc.assert(
      fc.property(pole, (o) => {
        const kafle = ok(kafleObszaru(o, 0, kratowa));
        const polozenia = kafle.map((k) => ok(polozenieKafla(k, zero, kratowa)));
        const lewe = Math.min(...polozenia.map((p) => p.xMm));
        const prawe = Math.max(...polozenia.map((p) => p.xMm + p.szerokoscMm));
        const gora = Math.max(...polozenia.map((p) => p.yMm));
        const dol = Math.min(...polozenia.map((p) => p.yMm - p.wysokoscMm));
        expect(lewe).toBeLessThanOrEqual(o.minWschod);
        expect(lewe + szer).toBeGreaterThan(o.minWschod);
        expect(prawe).toBeGreaterThanOrEqual(o.maxWschod);
        expect(prawe - szer).toBeLessThan(o.maxWschod);
        expect(gora).toBeGreaterThanOrEqual(o.maxPolnoc);
        expect(gora - szer).toBeLessThan(o.maxPolnoc);
        expect(dol).toBeLessThanOrEqual(o.minPolnoc);
        expect(dol + szer).toBeGreaterThan(o.minPolnoc);
        for (const k of kafle) {
          expect(k.kolumna).toBeGreaterThanOrEqual(0);
          expect(k.kolumna).toBeLessThan(pKrat?.szerokoscMacierzy ?? 0);
          expect(k.wiersz).toBeGreaterThanOrEqual(0);
          expect(k.wiersz).toBeLessThan(pKrat?.wysokoscMacierzy ?? 0);
        }
        expect(kafle).toHaveLength(new Set(kafle.map((k) => `${k.wiersz}/${k.kolumna}`)).size);
      }),
      { numRuns: 300 },
    );
  });

  it('przesunięcie o kafel: kolumny +1 na wschód, wiersze +1 na południe', () => {
    fc.assert(
      fc.property(pole, (o) => {
        const a = ok(kafleObszaru(o, 0, kratowa));
        const wschod = ok(
          kafleObszaru(
            { ...o, minWschod: o.minWschod + szer, maxWschod: o.maxWschod + szer },
            0,
            kratowa,
          ),
        );
        expect(wschod).toEqual(a.map((k) => ({ ...k, kolumna: k.kolumna + 1 })));
        const poludnie = ok(
          kafleObszaru(
            { ...o, minPolnoc: o.minPolnoc - szer, maxPolnoc: o.maxPolnoc - szer },
            0,
            kratowa,
          ),
        );
        expect(poludnie).toEqual(a.map((k) => ({ ...k, wiersz: k.wiersz + 1 })));
      }),
      { numRuns: 200 },
    );
  });

  it('przesunięcie początku układu: położenia przesuwają się dokładnie o różnicę origin2180', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 20_000_000 }),
        fc.integer({ min: 0, max: 20_000_000 }),
        (dx, dy) => {
          const k: Kafel = { poziom: 0, wiersz: 1000, kolumna: 1000 };
          const a = ok(polozenieKafla(k, { origin2180: ORIGIN }, kratowa));
          const b = ok(
            polozenieKafla(k, { origin2180: [ORIGIN[0] + dx, ORIGIN[1] + dy] }, kratowa),
          );
          expect(a.xMm - b.xMm).toBe(dx);
          expect(a.yMm - b.yMm).toBe(dy);
        },
      ),
    );
  });

  it('niecałkowity rozmiar kafla: kafel punktu zawiera ten punkt (±0,001 mm), też na granicach', () => {
    const m = macierzUlamkowa();
    const lewy = LEWY;
    const gora = GORA;
    const bok = 1234.5678 * 0.28 * 512; // mm, tylko do generowania punktów testowych
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 5000 }),
        fc.integer({ min: 1, max: 5000 }),
        fc.integer({ min: -2, max: 2 }),
        (c, r, odchylka) => {
          const x = Math.round(lewy + c * bok) + odchylka;
          const y = Math.round(gora - r * bok) + odchylka;
          const k = ok(
            kafleObszaru({ minWschod: x, minPolnoc: y, maxWschod: x, maxPolnoc: y }, 0, m),
          );
          const kafel = k[0] as Kafel;
          const pol = ok(polozenieKafla(kafel, { origin2180: [0, 0] }, m));
          expect(pol.xMm).toBeLessThanOrEqual(x + 0.001);
          expect(pol.xMm + pol.szerokoscMm).toBeGreaterThan(x - 0.001);
          expect(pol.yMm).toBeGreaterThanOrEqual(y - 0.001);
          expect(pol.yMm - pol.wysokoscMm).toBeLessThan(y + 0.001);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('ułamkowy rozmiar: położenie bez -0 i ze skończonymi liczbami', () => {
    const m = macierzUlamkowa();
    const pol = ok(
      polozenieKafla({ poziom: 0, wiersz: 0, kolumna: 0 }, { origin2180: [LEWY, GORA] }, m),
    );
    expect(Object.is(pol.xMm, 0)).toBe(true);
    expect(Object.is(pol.yMm, 0)).toBe(true);
    expect(pol.szerokoscMm).toBeCloseTo(1234.5678 * 143.36, 6);
  });
});

describe('poziomDlaRozdzielczosci', () => {
  it('wybiera najgrubszy poziom o pikselu ≤ żądanego (prawdziwa macierz GUGiK)', () => {
    expect(ok(poziomDlaRozdzielczosci(300, macierz))).toBe(14); // 264,58 mm/px
    expect(ok(poziomDlaRozdzielczosci(264.5838625, macierz))).toBe(14);
    expect(ok(poziomDlaRozdzielczosci(264.58, macierz))).toBe(15); // 132,29 mm/px
    expect(ok(poziomDlaRozdzielczosci(250, macierz))).toBe(15); // roboczy cel mozaiki
    expect(ok(poziomDlaRozdzielczosci(1000, macierz))).toBe(13); // 529,17 mm/px — przegląd
    expect(ok(poziomDlaRozdzielczosci(1e12, macierz))).toBe(0);
  });

  it('dokładniejsze niż najdokładniejszy poziom → najdokładniejszy', () => {
    expect(ok(poziomDlaRozdzielczosci(1, macierz))).toBe(macierz.poziomy.length - 1);
  });

  it('jest monotoniczne: mniejszy dopuszczalny piksel nie daje grubszego poziomu', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 1, max: 1e7, noNaN: true }),
        fc.double({ min: 1, max: 1e7, noNaN: true }),
        (a, b) => {
          const [maly, duzy] = a < b ? [a, b] : [b, a];
          expect(ok(poziomDlaRozdzielczosci(maly, macierz))).toBeGreaterThanOrEqual(
            ok(poziomDlaRozdzielczosci(duzy, macierz)),
          );
        },
      ),
    );
  });

  it.each([0, -5, Number.NaN, Number.POSITIVE_INFINITY])('odrzuca %d', (x) => {
    expect(poziomDlaRozdzielczosci(x, macierz).ok).toBe(false);
  });
});

describe('kafle: czas', () => {
  it('spis 400 kafli i ich położeń mieści się w progu (rozgrzewka 3, najlepszy z 15)', () => {
    const obszar: Obszar2180Mm = {
      minWschod: LEWY + 1000 * BOK,
      minPolnoc: GORA - 1020 * BOK,
      maxWschod: LEWY + 1020 * BOK,
      maxPolnoc: GORA - 1000 * BOK,
    };
    const przebieg = (): number => {
      const kafle = ok(kafleObszaru(obszar, 0, kratowa));
      let s = 0;
      for (const k of kafle) s += ok(polozenieKafla(k, { origin2180: ORIGIN }, kratowa)).xMm;
      return s;
    };
    for (let i = 0; i < 3; i++) przebieg();
    let najlepszy = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 15; i++) {
      const t0 = performance.now();
      przebieg();
      najlepszy = Math.min(najlepszy, performance.now() - t0);
    }

    expect(najlepszy).toBeLessThan(PROG_MS);
  });
});
