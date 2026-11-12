import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  BLAD_ZA_DUZA,
  planZapytan,
  ustalSiatke,
  utworzSiatke,
  wstawBlok,
  wysokoscLokalna,
  wysokoscW,
  zakresWysokosci,
  zaokraglijMm,
  type BlokWysokosci,
  type ParametrySiatkiNmt,
} from '@/gis/nmt';
import type { DzialkaGis } from '@/gis/uklad';
import {
  ORIGIN,
  przypadkiTerenu,
  siatkaZListy,
  siatkaZPrzypadku,
  siatkaZTekstu,
} from './pomocnicze-gis';

function ok<T>(w: { ok: true; wartosc: T } | { ok: false; blad: unknown }): T {
  if (!w.ok) throw new Error(String(w.blad));
  return w.wartosc;
}
const FIKSTURY = fileURLToPath(new URL('../../fikstury/gis/', import.meta.url));
const przypadki = przypadkiTerenu();

describe('wysokoscW: wzorzec z teren-licz.py (Fraction, bez kodu aplikacji)', () => {
  it.each(przypadki.map((p) => [p.nazwa, p] as const))('%s: zakres i sondy', (_n, p) => {
    const s = siatkaZPrzypadku(p);
    expect(zakresWysokosci(s)).toEqual(p.zakres);
    for (const sonda of p.sondy) expect(wysokoscW(s, [sonda.e, sonda.n])).toBe(sonda.h);
    expect(p.sondy.some((x) => x.h === null)).toBe(true); // są też punkty poza siatką / bez danych
    expect(p.sondy.some((x) => x.h !== null)).toBe(true);
  });

  it('wysokość lokalna = wysokość w EPSG:2180 przesunięta o origin2180', () => {
    const p = przypadki[0] as (typeof przypadki)[number];
    const s = siatkaZPrzypadku(p);
    expect(wysokoscLokalna(s, ORIGIN, [1234, 5678])).toBe(
      wysokoscW(s, [ORIGIN[0] + 1234, ORIGIN[1] + 5678]),
    );
  });

  it('fikstury tekstowe nmt-*.txt dają dokładnie siatki ze wzorca (zaokrąglenie tekstu raz)', () => {
    const wz = (n: string) => przypadki.find((p) => p.nazwa === n) as (typeof przypadki)[number];
    for (const [plik, krok, nazwa] of [
      ['nmt-plaszczyzna.txt', 2000, 'fikstura-plaszczyzna'],
      ['nmt-stozek.txt', 1000, 'fikstura-stozek'],
      ['nmt-braki.txt', 1000, 'fikstura-braki'],
      ['nmt-zaokraglenie.txt', 1000, 'fikstura-zaokraglenie'],
    ] as const) {
      const s = siatkaZTekstu(readFileSync(FIKSTURY + plik, 'utf8'), krok);
      const p = wz(nazwa);
      expect([s.e0Mm, s.n0Mm, s.kolumny, s.wiersze]).toEqual([
        p.e0Mm,
        p.n0Mm,
        p.kolumny,
        p.wiersze,
      ]);
      expect(Array.from(s.h, (v, i) => (s.brak[i] === 1 ? null : v))).toEqual(p.h);
    }
    const z = siatkaZTekstu(readFileSync(FIKSTURY + 'nmt-zaokraglenie.txt', 'utf8'), 1000);
    expect(Array.from(z.h)).toEqual([105370, 105376, 0]); // 105,3755 → 105 376; −0,0004 → 0
    expect(Object.is(z.h[2], 0)).toBe(true);
  });
});

describe('wysokoscW: dwuliniowo, zaokrąglenie raz, null przy braku', () => {
  const s = siatkaZListy(1_000_000, 2_000_000, 1000, 2, 2, [100, 200, 300, 500]); // SW SE | NW NE
  it('w węzłach — dokładnie wartości węzłów', () => {
    expect(wysokoscW(s, [1_000_000, 2_000_000])).toBe(100);
    expect(wysokoscW(s, [1_001_000, 2_000_000])).toBe(200);
    expect(wysokoscW(s, [1_000_000, 2_001_000])).toBe(300);
    expect(wysokoscW(s, [1_001_000, 2_001_000])).toBe(500);
  });
  it('środek komórki i punkty pośrednie', () => {
    expect(wysokoscW(s, [1_000_500, 2_000_500])).toBe(275); // (100+200+300+500)/4
    expect(wysokoscW(s, [1_000_500, 2_000_000])).toBe(150);
    expect(wysokoscW(s, [1_000_250, 2_000_750])).toBe(
      Math.round((100 * 750 * 250 + 200 * 250 * 250 + 300 * 750 * 750 + 500 * 250 * 750) / 1e6),
    );
  });
  it('połówki od zera, bez -0', () => {
    const a = siatkaZListy(0, 0, 1000, 2, 1, [0, 1]);
    expect(wysokoscW(a, [500, 0])).toBe(1);
    const b = siatkaZListy(0, 0, 1000, 2, 1, [0, -1]);
    expect(wysokoscW(b, [500, 0])).toBe(-1);
    expect(wysokoscW(b, [1, 0])).toBe(0);
    expect(Object.is(wysokoscW(b, [1, 0]), 0)).toBe(true);
    expect(zaokraglijMm(-0.4)).toBe(0);
    expect(Object.is(zaokraglijMm(-0.4), 0)).toBe(true);
    expect(zaokraglijMm(-2.5)).toBe(-3);
    expect(zaokraglijMm(2.5)).toBe(3);
  });
  it('poza siatką i niepoprawny punkt → null', () => {
    for (const p of [
      [999_999, 2_000_000],
      [1_001_001, 2_000_000],
      [1_000_000, 1_999_999],
      [1_000_000, 2_001_001],
    ] as const) {
      expect(wysokoscW(s, p)).toBeNull();
    }
    expect(wysokoscW(s, [Number.NaN, 2_000_000])).toBeNull();
  });
  it('brak węzła o niezerowej wadze → null; w węźle potrzebny tylko on', () => {
    const b = siatkaZListy(0, 0, 1000, 2, 2, [100, null, 300, 500]);
    expect(wysokoscW(b, [500, 500])).toBeNull();
    expect(wysokoscW(b, [500, 0])).toBeNull();
    expect(wysokoscW(b, [0, 500])).toBe(200);
    expect(wysokoscW(b, [0, 0])).toBe(100);
    expect(wysokoscW(b, [1000, 0])).toBeNull();
    expect(wysokoscW(b, [1000, 1000])).toBe(500);
    expect(wysokoscW(b, [1000, 500])).toBeNull(); // krawędź wschodnia: potrzebny SE
    expect(wysokoscW(b, [500, 1000])).toBe(400); // krawędź północna: NW i NE
  });
  it('siatka jednowierszowa i jednokolumnowa', () => {
    const w = siatkaZListy(0, 0, 1000, 3, 1, [0, 1000, 3000]);
    expect(wysokoscW(w, [1500, 0])).toBe(2000);
    expect(wysokoscW(w, [1500, 1])).toBeNull();
    const k = siatkaZListy(0, 0, 1000, 1, 2, [0, 1000]);
    expect(wysokoscW(k, [0, 250])).toBe(250);
    expect(wysokoscW(k, [1, 250])).toBeNull();
  });

  it('własność: na płaszczyźnie wynik = zaokrąglona wysokość płaszczyzny (dokładnie)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -150, max: 150 }),
        fc.integer({ min: -150, max: 150 }),
        fc.integer({ min: -2000, max: 300_000 }),
        fc.integer({ min: 0, max: 7 * 1000 }),
        fc.integer({ min: 0, max: 5 * 1000 }),
        fc.constantFrom(1000, 2000),
        (a, b, baza, de, dn, krok) => {
          const kol = 9;
          const wie = 7;
          const h = Array.from(
            { length: kol * wie },
            (_, idx) => baza + a * (idx % kol) + b * Math.floor(idx / kol),
          );
          const s = siatkaZListy(637_000_000, 487_000_000, krok as 1000 | 2000, kol, wie, h);
          const e = 637_000_000 + Math.floor((de * krok) / 1000);
          const n = 487_000_000 + Math.floor((dn * krok) / 1000);
          const licznik = a * (e - 637_000_000) + b * (n - 487_000_000); // mm·mm / krok
          const wynik = licznik / krok;
          const pelna = baza + wynik; // dokładna wysokość płaszczyzny
          const oczekiwane = Math.sign(pelna) * Math.floor(Math.abs(pelna) + 0.5);
          expect(wysokoscW(s, [e, n])).toBe(oczekiwane + 0);
        },
      ),
      { numRuns: 400 },
    );
  });

  it('własność: wynik mieści się między najniższym i najwyższym węzłem komórki; w węzłach = węzeł', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: -3000, max: 400_000 }), { minLength: 12, maxLength: 12 }),
        fc.integer({ min: 0, max: 3000 }),
        fc.integer({ min: 0, max: 2000 }),
        (h, de, dn) => {
          const s = siatkaZListy(100_000, 200_000, 1000, 4, 3, h);
          const w = wysokoscW(s, [100_000 + de, 200_000 + dn]) as number;
          const i = Math.min(Math.floor(de / 1000), 2);
          const j = Math.min(Math.floor(dn / 1000), 1);
          const rog = [
            h[j * 4 + i],
            h[j * 4 + i + 1],
            h[(j + 1) * 4 + i],
            h[(j + 1) * 4 + i + 1],
          ] as number[];
          expect(w).toBeGreaterThanOrEqual(Math.min(...rog));
          expect(w).toBeLessThanOrEqual(Math.max(...rog));
          const wezel = wysokoscW(s, [100_000 + (de % 4) * 1000, 200_000 + (dn % 3) * 1000]);
          expect(wezel).toBe(h[(dn % 3) * 4 + (de % 4)]);
        },
      ),
    );
  });

  it('własność: przesunięcie siatki i punktu o tę samą wartość nie zmienia wyniku', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 5000 }), { minLength: 6, maxLength: 6 }),
        fc.integer({ min: 0, max: 2000 }),
        fc.integer({ min: 0, max: 1000 }),
        fc.integer({ min: -9, max: 9 }),
        (h, de, dn, ds) => {
          const a = siatkaZListy(0, 0, 1000, 3, 2, h);
          const b = siatkaZListy(ds * 2000, ds * 4000, 1000, 3, 2, h);
          expect(wysokoscW(b, [de + ds * 2000, dn + ds * 4000])).toBe(wysokoscW(a, [de, dn]));
        },
      ),
    );
  });
});

describe('ustalSiatke / planZapytan / wstawBlok', () => {
  const dzialka = (szer: number, wys: number): DzialkaGis => ({
    boundary: [
      [0, 0],
      [szer, 0],
      [szer, wys],
      [0, wys],
    ],
    origin2180: ORIGIN,
  });

  it('mała działka: krok 1 m, obwiednia + 20 m wyrównana do 1 m (wzorzec ręczny)', () => {
    expect(ok(ustalSiatke(dzialka(15_000, 10_000)))).toEqual({
      e0Mm: 637_908_000,
      n0Mm: 487_103_000,
      krokMm: 1000,
      kolumny: 57, // (637 964 000 − 637 908 000) / 1000 + 1
      wiersze: 52,
    });
  });

  it('większa działka: krok 2 m (do 10 000 węzłów), jeszcze większa: odmowa', () => {
    const p = ok(ustalSiatke(dzialka(150_000, 100_000)));
    expect(p.krokMm).toBe(2000);
    expect(p.kolumny * p.wiersze).toBeLessThanOrEqual(10_000);
    expect(p.e0Mm % 2000).toBe(0);
    const duza = ustalSiatke(dzialka(400_000, 300_000));
    expect(duza.ok).toBe(false);
    if (!duza.ok) expect(duza.blad).toContain(BLAD_ZA_DUZA);
  });

  it('granica 10 000 węzłów: dokładnie 10 000 przy kroku 1 m jeszcze przechodzi', () => {
    // obwiednia 60 m × 60 m + 2 × 20 m → 101 × 101 = 10 201 > 10 000 → krok 2 m
    expect(ok(ustalSiatke(dzialka(60_000, 60_000))).krokMm).toBe(2000);
    // 58 m: 99 × 99 = 9 801 → krok 1 m (origin wyrównany do 1 m: bez ułamków)
    expect(
      ok(
        ustalSiatke({
          boundary: [
            [0, 0],
            [58_000, 58_000],
            [0, 58_000],
          ],
          origin2180: [637_000_000, 487_000_000],
        }),
      ).krokMm,
    ).toBe(1000);
  });

  it('bez origin2180 → błąd z podpowiedzią importu', () => {
    const w = ustalSiatke({
      boundary: [
        [0, 0],
        [1, 0],
        [0, 1],
      ],
    });
    expect(w.ok).toBe(false);
    if (!w.ok) expect(w.blad).toContain('Zaimportuj granicę z ULDK');
  });

  it('planZapytan: pełne bloki 50 × 50 wyrównane globalnie (wzorzec ręczny)', () => {
    const p = ok(ustalSiatke(dzialka(15_000, 10_000)));
    expect(planZapytan(p)).toEqual(
      [487_100_000, 487_150_000].flatMap((n0Mm) =>
        [637_900_000, 637_950_000].map((e0Mm) => ({
          e0Mm,
          n0Mm,
          krokMm: 1000,
          kolumny: 50,
          wiersze: 50,
        })),
      ),
    );
  });

  it('własność: bloki pokrywają wszystkie węzły, mają ≤ 2 500 węzłów i globalne wyrównanie', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 100_000, max: 900_000 }),
        fc.integer({ min: 100_000, max: 900_000 }),
        fc.integer({ min: 1, max: 100 }),
        fc.integer({ min: 1, max: 100 }),
        fc.constantFrom(1000, 2000),
        (e, n, kol, wie, krok) => {
          const p: ParametrySiatkiNmt = {
            e0Mm: e * krok,
            n0Mm: n * krok,
            krokMm: krok as 1000 | 2000,
            kolumny: kol,
            wiersze: wie,
          };
          const bloki = planZapytan(p);
          for (const b of bloki) {
            expect(b.kolumny * b.wiersze).toBeLessThanOrEqual(2500);
            expect(b.e0Mm % (50 * krok)).toBe(0);
            expect(b.n0Mm % (50 * krok)).toBe(0);
          }
          for (const [i, j] of [
            [0, 0],
            [kol - 1, 0],
            [0, wie - 1],
            [kol - 1, wie - 1],
            [Math.floor(kol / 2), Math.floor(wie / 2)],
          ] as const) {
            const ee = p.e0Mm + i * krok;
            const nn = p.n0Mm + j * krok;
            expect(
              bloki.filter(
                (b) =>
                  ee >= b.e0Mm &&
                  ee < b.e0Mm + 50 * krok &&
                  nn >= b.n0Mm &&
                  nn < b.n0Mm + 50 * krok,
              ),
            ).toHaveLength(1);
          }
          expect(new Set(bloki.map((b) => `${b.e0Mm}/${b.n0Mm}`)).size).toBe(bloki.length);
        },
      ),
    );
  });

  it('wstawBlok: składanie siatki z bloków, braki (null) i węzły poza siatką', () => {
    const p = ok(ustalSiatke(dzialka(15_000, 10_000)));
    const s = utworzSiatke(p);
    expect(zakresWysokosci(s)).toBeNull();
    const f = (e: number, n: number): number =>
      100_000 + Math.floor((e - 637_000_000) / 10) + Math.floor((n - 487_000_000) / 20);
    let wstawione = 0;
    for (const b of planZapytan(p)) {
      const h: (number | null)[] = [];
      for (let j = 0; j < b.wiersze; j++) {
        for (let i = 0; i < b.kolumny; i++) {
          const e = b.e0Mm + i * b.krokMm;
          const n = b.n0Mm + j * b.krokMm;
          h.push(e === 637_920_000 && n === 487_120_000 ? null : f(e, n));
        }
      }
      const blok: BlokWysokosci = { ...b, h };
      wstawione += ok(wstawBlok(s, blok));
    }
    expect(wstawione).toBe(p.kolumny * p.wiersze - 1);
    expect(wysokoscW(s, [637_925_000, 487_110_000])).toBe(f(637_925_000, 487_110_000));
    expect(wysokoscW(s, [637_920_000, 487_120_000])).toBeNull();
    expect(wysokoscW(s, [637_920_500, 487_120_500])).toBeNull();
    // ponowne wstawienie z wartością i potem z null — nadpisuje
    const b0 = planZapytan(p)[0] as ParametrySiatkiNmt;
    ok(wstawBlok(s, { ...b0, h: new Array<number | null>(2500).fill(null) }));
    expect(wysokoscW(s, [b0.e0Mm + 20_000, b0.n0Mm + 10_000])).toBeNull();
  });

  it('wstawBlok: niezgodny blok to błąd (krok, wyrównanie, liczba wartości); nieskończone wartości = brak', () => {
    const s = utworzSiatke({ e0Mm: 0, n0Mm: 0, krokMm: 1000, kolumny: 3, wiersze: 3 });
    const baza = { e0Mm: 0, n0Mm: 0, krokMm: 1000 as const, kolumny: 2, wiersze: 1, h: [1, 2] };
    expect(wstawBlok(s, { ...baza, krokMm: 2000 }).ok).toBe(false);
    expect(wstawBlok(s, { ...baza, e0Mm: 500 }).ok).toBe(false);
    expect(wstawBlok(s, { ...baza, n0Mm: 1 }).ok).toBe(false);
    expect(wstawBlok(s, { ...baza, h: [1] }).ok).toBe(false);
    expect(ok(wstawBlok(s, { ...baza, h: [1.5, 2] }))).toBe(1);
    expect(ok(wstawBlok(s, { ...baza, e0Mm: -1000, h: [7, 8] }))).toBe(1); // jeden węzeł poza siatką
    expect(s.h[0]).toBe(8);
  });
});
