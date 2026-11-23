import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { odlegloscPunktow, type Punkt } from '@/geometria/odcinki';
import { obwiednia, type Wielokat } from '@/geometria/wielokat';
import { projektDemo } from '@/projekt/demo';
import { obiektDomyslny, TYPY_OBIEKTOW } from '@/projekt/domyslne';
import type { ObiektProstokatny } from '@/projekt/obiekty';
import { odlegloscOdBoku } from '@/projekt/odleglosci';
import type { Dom, Obiekt } from '@/projekt/schemat';
import { dopasuj, swiatNaEkran } from '@/widok2d/kamera';
import { nakladkiRzutu, opisyRzutu } from '@/widok2d/wymiary';
import { lancuchWymiarow, wymiaryOdObiektu } from '@/widok2d/wymiaryObiektu';
import { odcinkiObiektu } from '@/widok2d/przeciaganie';
import { najlepszyCzasMs } from '../pomocnicze/czas';

const demo = projektDemo();
const GRANICA: Wielokat = demo.site.boundary;
const DOM = demo.objects[0] as Dom;

const wg = <T extends { kierunek: string }>(l: T[], k: string) => l.find((w) => w.kierunek === k);

describe('wymiaryOdObiektu — granice', () => {
  it('dom demo: cztery wymiary do granic z dokładnymi długościami i kierunkami', () => {
    const { doGranic, doObiektow } = wymiaryOdObiektu(DOM, GRANICA, [DOM]);
    expect(doObiektow).toEqual([]);
    expect(doGranic).toHaveLength(4);
    // Dom (5400, 12000), 10×10 m na działce 20,8×48,1 m: S 12 m, E 5,4 m, N 26,1 m, W 5,4 m.
    expect(wg(doGranic, 'S')).toMatchObject({
      dlugosc: 12_000,
      cel: { rodzaj: 'granica', bok: 0 },
    });
    expect(wg(doGranic, 'E')).toMatchObject({ dlugosc: 5400, cel: { rodzaj: 'granica', bok: 1 } });
    expect(wg(doGranic, 'N')).toMatchObject({
      dlugosc: 26_100,
      cel: { rodzaj: 'granica', bok: 2 },
    });
    expect(wg(doGranic, 'W')).toMatchObject({ dlugosc: 5400, cel: { rodzaj: 'granica', bok: 3 } });
  });

  it('końce wymiaru leżą na obiekcie i na boku granicy, a długość to ich odległość', () => {
    const { doGranic } = wymiaryOdObiektu(DOM, GRANICA, []);
    const s = wg(doGranic, 'S');
    expect(s?.od[1]).toBeCloseTo(12_000, 6);
    expect(s?.do[1]).toBeCloseTo(0, 6);
    for (const w of doGranic) expect(odlegloscPunktow(w.od, w.do)).toBeCloseTo(w.dlugosc, 6);
  });

  it('obrócony o 90° obiekt: kierunki liczone w osiach obiektu, nie działki', () => {
    const obrocony: Obiekt = { ...DOM, pos: [12_000, 12_000], rot: 9000 }; // obrót wokół pos
    const { doGranic } = wymiaryOdObiektu(obrocony, GRANICA, []);
    expect(doGranic).toHaveLength(4);
    // Oś x obiektu wskazuje północ działki, oś y — zachód.
    const kierunekBoku = (bok: number) =>
      doGranic.find((w) => w.cel.rodzaj === 'granica' && w.cel.bok === bok)?.kierunek;
    expect(kierunekBoku(0)).toBe('W');
    expect(kierunekBoku(1)).toBe('S');
    expect(kierunekBoku(2)).toBe('E');
    expect(kierunekBoku(3)).toBe('N');
    // Długości zgodne z odległością od boku.
    for (const w of doGranic) {
      if (w.cel.rodzaj !== 'granica') continue;
      expect(w.dlugosc).toBeCloseTo(
        odlegloscOdBoku(obrocony, GRANICA, w.cel.bok)?.odleglosc ?? NaN,
        6,
      );
    }
  });
});

describe('wymiaryOdObiektu — sąsiednie obiekty', () => {
  const garaz = obiektDomyslny('garage', 'garaz-1', [17_000, 12_000]); // x 17000–20000
  const studnia = obiektDomyslny('well', 'studnia-1', [19_000, 14_000]); // dalej na wschód
  const taras = obiektDomyslny('terrace', 'taras-1', [6000, 24_000]); // 2 m nad domem

  it('wybiera najbliższy obiekt w każdym kierunku', () => {
    const { doObiektow } = wymiaryOdObiektu(DOM, GRANICA, [DOM, studnia, garaz, taras]);
    expect(doObiektow).toHaveLength(2);
    expect(wg(doObiektow, 'E')).toMatchObject({
      dlugosc: 1600,
      cel: { rodzaj: 'obiekt', id: 'garaz-1' },
    });
    expect(wg(doObiektow, 'N')).toMatchObject({
      dlugosc: 2000,
      cel: { rodzaj: 'obiekt', id: 'taras-1' },
    });
  });

  it('pomija obiekty nachodzące na zaznaczony i stykające się z nim', () => {
    const nachodzacy = obiektDomyslny('house', 'dom-2', [10_000, 12_000]);
    const stykajacy = obiektDomyslny('garage', 'garaz-2', [15_400, 12_000]); // krawędź w krawędź
    const { doObiektow } = wymiaryOdObiektu(DOM, GRANICA, [DOM, nachodzacy, stykajacy, garaz]);
    const cele = doObiektow.map((w) => (w.cel.rodzaj === 'obiekt' ? w.cel.id : ''));
    expect(cele).not.toContain('dom-2');
    expect(cele).not.toContain('garaz-2');
    expect(cele).toContain('garaz-1');
  });

  it('sam siebie nie mierzy', () => {
    expect(wymiaryOdObiektu(DOM, GRANICA, [DOM]).doObiektow).toEqual([]);
  });
});

describe('lancuchWymiarow', () => {
  it('dom demo, oś x: trzy ogniwa 5,4 + 10 + 5,4 m, suma = szerokość działki', () => {
    const l = lancuchWymiarow(DOM, GRANICA, [DOM], 'x');
    expect(l.map((o) => Math.round(o.dlugosc))).toEqual([5400, 10_000, 5400]);
    expect(l.reduce((s, o) => s + o.dlugosc, 0)).toBeCloseTo(20_800, 6);
    // Linia przez środek domu (y = 17000), od x = 0 do x = 20800.
    expect(l[0]?.od[0]).toBeCloseTo(0, 6);
    expect(l[0]?.od[1]).toBeCloseTo(17_000, 6);
    expect(l[2]?.do[0]).toBeCloseTo(20_800, 6);
  });

  it('dom demo, oś y: 12 + 10 + 26,1 m = wysokość działki', () => {
    const l = lancuchWymiarow(DOM, GRANICA, [DOM], 'y');
    expect(l.map((o) => Math.round(o.dlugosc))).toEqual([12_000, 10_000, 26_100]);
    expect(l.reduce((s, o) => s + o.dlugosc, 0)).toBeCloseTo(48_100, 6);
  });

  it('dodatkowy obiekt na linii dzieli ogniwo', () => {
    const studnia = obiektDomyslny('well', 'studnia-1', [2000, 16_500]); // przecina y = 17000
    const l = lancuchWymiarow(DOM, GRANICA, [DOM, studnia], 'x');
    expect(l).toHaveLength(5);
    expect(l.every((o) => o.dlugosc > 0)).toBe(true);
    expect(l.reduce((s, o) => s + o.dlugosc, 0)).toBeCloseTo(20_800, 6);
  });

  it('obiekt o środku poza działką: pusty łańcuch', () => {
    const poza: Obiekt = { ...DOM, pos: [30_000, 12_000] };
    expect(lancuchWymiarow(poza, GRANICA, [poza], 'x')).toEqual([]);
    expect(lancuchWymiarow(poza, GRANICA, [poza], 'y')).toEqual([]);
  });
});

describe('własności', () => {
  const obiektLosowy = fc
    .record({
      typ: fc.constantFrom(...TYPY_OBIEKTOW.filter((t) => t !== 'fence' && t !== 'partition')),
      x: fc.integer({ min: 0, max: 18_000 }),
      y: fc.integer({ min: 0, max: 44_000 }),
      rot: fc.integer({ min: 0, max: 35_999 }),
    })
    .map(({ typ, x, y, rot }, i = 0): Obiekt => ({
      ...obiektDomyslny(typ, `o-${i}`, [x, y]),
      rot,
    }));

  it('wymiar do granicy jest nieujemny i równy odlegloscOdBoku wskazanego boku', () => {
    fc.assert(
      fc.property(obiektLosowy, (o) => {
        const { doGranic } = wymiaryOdObiektu(o, GRANICA, []);
        expect(doGranic.length).toBeLessThanOrEqual(4);
        for (const w of doGranic) {
          expect(w.dlugosc).toBeGreaterThanOrEqual(0);
          if (w.cel.rodzaj !== 'granica') throw new Error('oczekiwano granicy');
          expect(w.dlugosc).toBeCloseTo(
            odlegloscOdBoku(o, GRANICA, w.cel.bok)?.odleglosc ?? NaN,
            6,
          );
        }
      }),
    );
  });

  it('wymiary do obiektów są dodatnie, każdy kierunek co najwyżej raz', () => {
    fc.assert(
      fc.property(obiektLosowy, fc.array(obiektLosowy, { maxLength: 6 }), (o, inne) => {
        const lista = inne.map((x, i) => ({ ...x, id: `inny-${i}` }));
        const { doObiektow } = wymiaryOdObiektu(o, GRANICA, [o, ...lista]);
        expect(new Set(doObiektow.map((w) => w.kierunek)).size).toBe(doObiektow.length);
        for (const w of doObiektow) expect(w.dlugosc).toBeGreaterThan(0);
      }),
    );
  });

  it('łańcuch: ogniwa dodatnie, ciągłe, suma = odcinek granica–granica', () => {
    fc.assert(
      fc.property(
        obiektLosowy,
        fc.array(obiektLosowy, { maxLength: 5 }),
        fc.constantFrom('x', 'y'),
        (o, inne, os) => {
          const lista = [o, ...inne.map((x, i) => ({ ...x, id: `inny-${i}` }))];
          const l = lancuchWymiarow(o, GRANICA, lista, os);
          if (l.length === 0) return;
          const pierwsze = l[0];
          const ostatnie = l[l.length - 1];
          if (!pierwsze || !ostatnie) return;
          expect(l.every((x) => x.dlugosc > 0)).toBe(true);
          l.slice(1).forEach((x, i) => {
            expect(odlegloscPunktow((l[i] ?? x).do, x.od)).toBeLessThan(1e-6);
          });
          const suma = l.reduce((s, x) => s + x.dlugosc, 0);
          expect(suma).toBeCloseTo(odlegloscPunktow(pierwsze.od, ostatnie.do), 5);
        },
      ),
    );
  });

  it('łańcuch obiektu osiowego w prostokątnej działce: suma = wymiar działki w tym kierunku', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 15_000 }),
        fc.integer({ min: 0, max: 40_000 }),
        fc.constantFrom('x', 'y'),
        (x, y, os) => {
          const o = obiektDomyslny('garage', 'g', [x, y]); // 3×6 m, środek zawsze w działce
          const suma = lancuchWymiarow(o, GRANICA, [o], os).reduce((s, w) => s + w.dlugosc, 0);
          expect(suma).toBeCloseTo(os === 'x' ? 20_800 : 48_100, 5);
        },
      ),
    );
  });
});

describe('wydajność (kryterium E2-07: ≥ 30 kl./s przy 30 obiektach)', () => {
  const duza: Wielokat = [
    [0, 0],
    [40_000, 0],
    [40_000, 60_000],
    [0, 60_000],
  ];
  const typy = TYPY_OBIEKTOW.filter((t) => t !== 'fence' && t !== 'partition');
  const obiekty: Obiekt[] = Array.from({ length: 30 }, (_, i) =>
    obiektDomyslny(typy[i % typy.length] as (typeof typy)[number], `o-${i}`, [
      2000 + (i % 5) * 7500,
      2000 + Math.floor(i / 5) * 9500,
    ]),
  );
  const rozmiar = { szerokosc: 1280, wysokosc: 720 };

  it('wymiary, łańcuch i etykiety dla zaznaczonego obiektu mieszczą się w klatce (średnio < 12 ms, budżet 33 ms)', () => {
    const kamera = dopasuj(obwiednia(duza), rozmiar);
    const nakladki = nakladkiRzutu(rozmiar, 100);
    const klatka = (i: number) => {
      const zaznaczony: Obiekt = {
        ...(obiekty[7] as ObiektProstokatny),
        pos: [17_000 + i * 10, 11_000],
      };
      const aktualne = obiekty.map((o) => (o.id === zaznaczony.id ? zaznaczony : o));
      const w = wymiaryOdObiektu(zaznaczony, duza, aktualne);
      const lx = lancuchWymiarow(zaznaczony, duza, aktualne, 'x');
      const ly = lancuchWymiarow(zaznaczony, duza, aktualne, 'y');
      const o = opisyRzutu(
        duza,
        kamera,
        rozmiar,
        nakladki,
        aktualne.flatMap((x) =>
          odcinkiObiektu(x).map(([a, b]): [Punkt, Punkt] => [
            swiatNaEkran(kamera, rozmiar, a),
            swiatNaEkran(kamera, rozmiar, b),
          ]),
        ),
      );
      return w.doGranic.length + w.doObiektow.length + lx.length + ly.length + o.wymiary.length;
    };
    for (let i = 0; i < 10; i++) klatka(i); // rozgrzewka JIT
    const POWTORZENIA = 60;
    let suma = 0;
    const srednio =
      najlepszyCzasMs(() => {
        for (let i = 0; i < POWTORZENIA; i++) suma += klatka(i);
      }) / POWTORZENIA;
    expect(suma).toBeGreaterThan(0);
    // Budżet klatki to 33 ms (30 kl./s). Samo liczenie musi zostawić większość budżetu na
    // render: < 12 ms także z instrumentacją pokrycia (npm run weryfikuj spowalnia kod ok. 2×;
    // bez niej ok. 4 ms). Kryterium w przeglądarce mierzy e2e (wymiary-obiektow.spec.ts).
    expect(srednio).toBeLessThan(12);
  });
});

// Recenzja E2-07 (uwagi 1–2): obiekt w granicy, wystający, ogrodzenie na granicy, działka „L”.
describe('obiekt w granicy i działki niewypukłe', () => {
  const g = projektDemo().site.boundary;
  const kierunki = (o: Obiekt, granica: Wielokat = g) =>
    Object.fromEntries(
      wymiaryOdObiektu(o, granica, [o]).doGranic.map((w) => [
        w.kierunek,
        [w.cel.rodzaj === 'granica' ? w.cel.bok : -1, Math.round(w.dlugosc)],
      ]),
    );

  it('garaż ścianą na granicy zachodniej: W = 0 do boku 3, pozostałe 3 kierunki zachowane', () => {
    const garaz = obiektDomyslny('garage', 'g', [0, 20_000]);
    expect(kierunki(garaz)).toEqual({ W: [3, 0], S: [0, 20_000], E: [1, 17_800], N: [2, 22_100] });
  });

  it('garaż wystający poza granicę południową: S = 0 do boku 0', () => {
    const garaz = obiektDomyslny('garage', 'g', [8000, -1000]);
    expect(kierunki(garaz).S).toEqual([0, 0]);
    expect(Object.keys(kierunki(garaz)).sort()).toEqual(['E', 'N', 'S', 'W']);
  });

  it('ogrodzenie wzdłuż granicy południowej: S = 0 do boku 0', () => {
    const p = obiektDomyslny('fence', 'p', [2000, 0]);
    expect(kierunki(p).S).toEqual([0, 0]);
  });

  it('łańcuch w działce „L”: kończy się na wcięciu, a nie przechodzi przez nie', () => {
    const l: Wielokat = [
      [0, 0],
      [30_000, 0],
      [30_000, 10_000],
      [10_000, 10_000],
      [10_000, 30_000],
      [0, 30_000],
    ];
    // Garaż 6 × 3 m (obrócony o 90°: x 2–8 m po obrocie wokół pos) w dolnym ramieniu.
    const garaz = { ...obiektDomyslny('garage', 'g', [8000, 2000]), rot: 9000 };
    const x = lancuchWymiarow(garaz, l, [garaz], 'x').map((o) => Math.round(o.dlugosc));
    const y = lancuchWymiarow(garaz, l, [garaz], 'y').map((o) => Math.round(o.dlugosc));
    // Oś y garażu (lokalna) to −x działki: od x = 0 do x = 30 m przez garaż (x 2–8 m).
    expect(y.reduce((a, b) => a + b, 0)).toBe(30_000);
    // Oś x garażu to +y działki: przy x = 5 m od y = 0 do y = 30 m (ramię pionowe).
    expect(x.reduce((a, b) => a + b, 0)).toBe(30_000);
    const wciecie = { ...obiektDomyslny('garage', 'h', [20_000, 2000]) };
    // Garaż pod wcięciem (x 20–23 m): łańcuch w osi y kończy się na y = 10 m.
    expect(
      lancuchWymiarow(wciecie, l, [wciecie], 'y').reduce((a, o) => a + o.dlugosc, 0),
    ).toBeCloseTo(10_000, 6);
  });
});
