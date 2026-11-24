import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import { polozeniePunktu } from '@/geometria/wielokat';
import { obiektDomyslny } from '@/projekt/domyslne';
import { rzutObiektu } from '@/projekt/obiekty';
import { obrysL } from '@/projekt/obrys';
import type { Dom, Obiekt } from '@/projekt/schemat';
import { miejsceEtykiety } from '@/widok2d/etykieta';
import {
  obiektPodPunktem,
  rysunekObiektu,
  scianaPodPunktem,
  type OdcinekRysunku,
} from '@/widok2d/obiekty2d';
import {
  celePrzyciagania,
  odcinkiObiektu,
  przyciagnijPrzesuniecie,
  punktyObiektu,
} from '@/widok2d/przeciaganie';
import { lancuchWymiarow, wymiaryOdObiektu } from '@/widok2d/wymiaryObiektu';

/**
 * Budynek „L” w rzucie (E2-11, ADR-020). Wzorzec: 12 × 10 m z wycięciem 5 × 4 m w narożniku
 * (12, 10) — wierzchołki lokalne (0,0) (12000,0) (12000,6000) (7000,6000) (7000,10000)
 * (0,10000); wklęsły wierzchołek (7000, 6000). Ściany 0…5 w kolejności wierzchołków.
 * Obroty 0°, 45° i 90° wokół `pos`; wartości dla 0° i 90° policzone ręcznie, dla 45° —
 * niezależnym obrotem punktu w teście.
 */

const OBROTY = [0, 4500, 9000] as const;
const POS: Punkt = [1000, 2000];
const KAT = (rot: number) => (rot / 100) * (Math.PI / 180);

/** Niezależny obrót punktu lokalnego do układu działki (pos + R(rot)·p). */
const swiat = (p: Punkt, pos: Punkt, rot: number): Punkt => {
  const [c, s] = [Math.cos(KAT(rot)), Math.sin(KAT(rot))];
  return [pos[0] + p[0] * c - p[1] * s, pos[1] + p[0] * s + p[1] * c];
};

const zamknij = (p: Punkt, q: Punkt) => {
  expect(p[0]).toBeCloseTo(q[0], 3);
  expect(p[1]).toBeCloseTo(q[1], 3);
};

const OUTLINE = obrysL(12_000, 10_000, 5000, 4000);

function domL(rot: number, pos: Punkt = POS, nad: Partial<Dom> = {}): Dom {
  return {
    ...(obiektDomyslny('house', 'dom-1', pos) as Dom),
    rot,
    size: [12_000, 10_000],
    outline: OUTLINE,
    roof: { type: 'flat', pitch: 0, overhang: 500, windows: [] },
    walls: [],
    ...nad,
  };
}

describe('L: rysowanie obrysu, okapu, otworów i połaci', () => {
  it('obrys 6 wierzchołków i okap odsunięty o 500 mm (rot 0 i 90°, ręcznie)', () => {
    const r0 = rysunekObiektu(domL(0, [0, 0]));
    expect(r0.obrys).toEqual(OUTLINE);
    expect(r0.okap).toEqual([
      [-500, -500],
      [12_500, -500],
      [12_500, 6500],
      [7500, 6500],
      [7500, 10_500],
      [-500, 10_500],
    ]);
    // 90° wokół pos = (1000, 2000): (x, y) → (1000 − y, 2000 + x).
    const r90 = rysunekObiektu(domL(9000, POS));
    expect(r90.obrys).toEqual([
      [1000, 2000],
      [1000, 14_000],
      [-5000, 14_000],
      [-5000, 9000],
      [-9000, 9000],
      [-9000, 2000],
    ]);
    expect(r90.okap).toEqual([
      [1500, 1500],
      [1500, 14_500],
      [-5500, 14_500],
      [-5500, 9500],
      [-9500, 9500],
      [-9500, 1500],
    ]);
  });

  it.each(OBROTY)('obrót %i: okap i obrys zgodne z niezależnym obrotem wierzchołków', (rot) => {
    const r = rysunekObiektu(domL(rot));
    const okapLokalny: Punkt[] = [
      [-500, -500],
      [12_500, -500],
      [12_500, 6500],
      [7500, 6500],
      [7500, 10_500],
      [-500, 10_500],
    ];
    expect(r.obrys).toHaveLength(6);
    expect(r.okap).toHaveLength(6);
    OUTLINE.forEach((p, i) => zamknij((r.obrys as Punkt[])[i] as Punkt, swiat(p, POS, rot)));
    okapLokalny.forEach((p, i) => zamknij((r.okap as Punkt[])[i] as Punkt, swiat(p, POS, rot)));
  });

  // Okno (nieparzyste) lub drzwi (parzyste) na każdej z 6 ścian: at 500, szerokość 1000.
  // Początek ściany k = wierzchołek k, kierunek do wierzchołka k + 1 (lokalnie).
  const NA_SCIANACH = [0, 1, 2, 3, 4, 5].map((k) => ({
    side: k,
    openings: [
      {
        id: `o-${k}`,
        kind: k % 2 === 0 ? ('door' as const) : ('window' as const),
        at: 500,
        width: 1000,
      },
    ],
  }));
  const lokalnie = (k: number): { od: Punkt; do: Punkt } => {
    const a = OUTLINE[k] as Punkt;
    const b = OUTLINE[(k + 1) % 6] as Punkt;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uy] = [(b[0] - a[0]) / d, (b[1] - a[1]) / d] as [number, number];
    return {
      od: [a[0] + ux * 500, a[1] + uy * 500],
      do: [a[0] + ux * 1500, a[1] + uy * 1500],
    };
  };

  it('rot 0: okna i drzwi na 6 ścianach — współrzędne policzone ręcznie', () => {
    const r = rysunekObiektu(domL(0, [0, 0], { walls: NA_SCIANACH }));
    // drzwi: ściany 0, 2, 4; okna: 1, 3, 5.
    expect(r.drzwi).toEqual([
      { od: [500, 0], do: [1500, 0] }, // 0: S, w prawo
      { od: [11_500, 6000], do: [10_500, 6000] }, // 2: wycięcie, w lewo
      { od: [6500, 10_000], do: [5500, 10_000] }, // 4: N, w lewo
    ]);
    expect(r.okna).toEqual([
      { od: [12_000, 500], do: [12_000, 1500] }, // 1: E, w górę
      { od: [7000, 6500], do: [7000, 7500] }, // 3: wycięcie, w górę
      { od: [0, 9500], do: [0, 8500] }, // 5: W, w dół
    ]);
  });

  it.each(OBROTY)('obrót %i: 3 okna i 3 drzwi leżą na swoich ścianach', (rot) => {
    const r = rysunekObiektu(domL(rot, POS, { walls: NA_SCIANACH }));
    const oczekiwane = (parzyste: boolean) =>
      [0, 1, 2, 3, 4, 5]
        .filter((k) => (k % 2 === 0) === parzyste)
        .map((k): OdcinekRysunku => {
          const l = lokalnie(k);
          return { od: swiat(l.od, POS, rot), do: swiat(l.do, POS, rot) };
        });
    for (const [wynik, wzor] of [
      [r.drzwi, oczekiwane(true)],
      [r.okna, oczekiwane(false)],
    ] as const) {
      expect(wynik).toHaveLength(3);
      wynik.forEach((o, i) => {
        zamknij(o.od, (wzor[i] as OdcinekRysunku).od);
        zamknij(o.do, (wzor[i] as OdcinekRysunku).do);
      });
    }
  });

  it('połać jednospadowa to cały okap (jedna, 6 wierzchołków), płaski — brak połaci', () => {
    const shed = rysunekObiektu(
      domL(9000, POS, { roof: { type: 'shed', fall: 3, pitch: 1500, overhang: 500, windows: [] } }),
    );
    expect(shed.polacie).toHaveLength(1);
    expect(shed.polacie[0]).toEqual(shed.okap);
    expect(rysunekObiektu(domL(9000)).polacie).toEqual([]);
  });

  it('bez okapu nie ma linii okapu', () => {
    const r = rysunekObiektu(
      domL(0, POS, { roof: { type: 'flat', pitch: 0, overhang: 0, windows: [] } }),
    );
    expect(r.okap).toBeNull();
  });
});

describe('miejsceEtykiety (biegun niedostępności)', () => {
  it('kwadrat: środek, promień = połowa boku', () => {
    const m = miejsceEtykiety([
      [0, 0],
      [10_000, 0],
      [10_000, 10_000],
      [0, 10_000],
    ]);
    expect(m.punkt[0]).toBeCloseTo(5000, 0);
    expect(m.punkt[1]).toBeCloseTo(5000, 0);
    expect(m.promien).toBeCloseTo(5000, 0);
  });

  it('wąski prostokąt 10 × 2 m: promień 1000, y = 1000', () => {
    const m = miejsceEtykiety([
      [0, 0],
      [10_000, 0],
      [10_000, 2000],
      [0, 2000],
    ]);
    expect(m.promien).toBeGreaterThan(995);
    expect(m.promien).toBeLessThanOrEqual(1000.001);
    expect(m.punkt[1]).toBeCloseTo(1000, -1);
  });

  it('trójkąt prostokątny 6 × 8 m: środek okręgu wpisanego (2000, 2000), r = 2000', () => {
    const m = miejsceEtykiety([
      [0, 0],
      [6000, 0],
      [0, 8000],
    ]);
    expect(m.promien).toBeGreaterThan(1995);
    expect(m.punkt[0]).toBeCloseTo(2000, -1);
    expect(m.punkt[1]).toBeCloseTo(2000, -1);
  });

  it('„L” 12 × 10 m z wycięciem 5 × 4 m: koło dotyka x = 0, y = 0 i narożnika (7000, 6000)', () => {
    // (r, r): (7000 − r)² + (6000 − r)² = r²  →  r = 13 000 − √(13 000² − 85 000 000) = 3834,85.
    const r = 13_000 - Math.sqrt(13_000 ** 2 - 85_000_000);
    const m = miejsceEtykiety(OUTLINE);
    expect(m.promien).toBeGreaterThan(r - 6);
    expect(m.promien).toBeLessThanOrEqual(r + 0.01);
    expect(Math.abs(m.punkt[0] - r)).toBeLessThan(15);
    expect(Math.abs(m.punkt[1] - r)).toBeLessThan(15);
    // Środek obwiedni (6000, 5000) leży w obrysie, ale (8000, 8000) — środek wycięcia — nie.
    expect(polozeniePunktu(m.punkt, OUTLINE)).toBe('wewnatrz');
  });

  it('wynik zawsze wewnątrz obrysu — także przy bardzo głębokim wycięciu', () => {
    // Środek obwiedni (6000, 5000) leży w wycięciu 11 × 9 m... po obrysie „L” 12 × 10, 11 × 9.
    const gleboki = obrysL(12_000, 10_000, 11_000, 9000);
    expect(polozeniePunktu([6000, 5000], gleboki)).toBe('na-zewnatrz');
    const m = miejsceEtykiety(gleboki);
    expect(polozeniePunktu(m.punkt, gleboki)).toBe('wewnatrz');
    // Koło w narożniku ramion dotyka x = 0, y = 0 i wklęsłego narożnika (1000, 1000).
    const r = (1000 * Math.SQRT2) / (1 + Math.SQRT2);
    expect(m.promien).toBeGreaterThan(r - 6);
    expect(m.promien).toBeLessThanOrEqual(r + 0.01);
  });
});

describe('L: etykieta budynku wewnątrz obrysu', () => {
  it('środek obwiedni wklęsłego „L” leży w wycięciu, a etykieta w obrysie (0°/45°/90°)', () => {
    // Wycięcie 11 × 9 m: obrys to dwa wąskie ramiona o szerokości 1 m.
    const gleboki = obrysL(12_000, 10_000, 11_000, 9000);
    for (const rot of OBROTY) {
      const d = domL(rot, POS, { outline: gleboki });
      const r = rysunekObiektu(d);
      const srodekObwiedni = swiat([6000, 5000], POS, rot);
      expect(polozeniePunktu(srodekObwiedni, r.obrys as Punkt[])).toBe('na-zewnatrz');
      expect(polozeniePunktu(r.pozycjaEtykiety, r.obrys as Punkt[])).toBe('wewnatrz');
      const srednica = (2 * 1000 * Math.SQRT2) / (1 + Math.SQRT2);
      expect(r.miejsceEtykiety).toBeGreaterThan(srednica - 12);
      expect(r.miejsceEtykiety).toBeLessThanOrEqual(srednica + 0.02);
    }
  });

  it.each(OBROTY)('„L” 12 × 10 (obrót %i): etykieta w (r, r) lokalnie, obrócona', (rot) => {
    const r = rysunekObiektu(domL(rot));
    const lok = 13_000 - Math.sqrt(13_000 ** 2 - 85_000_000);
    const oczekiwany = swiat([lok, lok], POS, rot);
    expect(Math.abs(r.pozycjaEtykiety[0] - oczekiwany[0])).toBeLessThan(15);
    expect(Math.abs(r.pozycjaEtykiety[1] - oczekiwany[1])).toBeLessThan(15);
    expect(r.miejsceEtykiety).toBeGreaterThan(2 * lok - 12);
  });

  it('prostokąt (także jawny outline = prostokąt kanoniczny): środek obwiedni, bez miejsca', () => {
    const prost = obiektDomyslny('house', 'p', [0, 0]);
    expect(rysunekObiektu(prost).miejsceEtykiety).toBeNull();
    const jawny = { ...(prost as Dom), outline: obrysProstokata(prost as Dom) };
    const r = rysunekObiektu(jawny);
    expect(r.miejsceEtykiety).toBeNull();
    expect(r.pozycjaEtykiety).toEqual(rysunekObiektu(prost).pozycjaEtykiety);
  });
});

function obrysProstokata(d: Dom): [number, number][] {
  const [w, h] = d.size;
  return [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ];
}

describe('L: trafienie kliknięciem (obiektPodPunktem)', () => {
  it.each(OBROTY)('obrót %i: wycięcie nie zaznacza budynku, ramiona tak', (rot) => {
    const d = domL(rot);
    const w = (p: Punkt) => swiat(p, POS, rot);
    expect(obiektPodPunktem([d], w([10_000, 8000]), 0)).toBeNull(); // środek wycięcia
    expect(obiektPodPunktem([d], w([7500, 9500]), 0)).toBeNull(); // przy ścianie wycięcia
    expect(obiektPodPunktem([d], w([11_900, 6200]), 0)).toBeNull(); // nad prawym ramieniem
    expect(obiektPodPunktem([d], w([3500, 8000]), 0)).toBe('dom-1'); // lewe górne ramię
    expect(obiektPodPunktem([d], w([10_000, 3000]), 0)).toBe('dom-1'); // prawe dolne ramię
    expect(obiektPodPunktem([d], w([6900, 6100]), 0)).toBe('dom-1'); // tuż przy narożniku
  });

  it('tolerancja liczy się od krawędzi wycięcia, nie od obwiedni', () => {
    const d = domL(0, [0, 0]);
    expect(obiektPodPunktem([d], [9500, 6004], 10)).toBe('dom-1'); // 4 mm nad ścianą 2
    expect(obiektPodPunktem([d], [9500, 6100], 10)).toBeNull();
    expect(obiektPodPunktem([d], [6996, 8000], 10)).toBe('dom-1');
    expect(obiektPodPunktem([d], [7100, 8000], 10)).toBeNull();
  });

  it('w wycięciu wybierany jest obiekt pod budynkiem, nie budynek', () => {
    const taras = {
      ...obiektDomyslny('terrace', 'taras', [9000, 7000]),
      size: [2000, 2000],
    } as Obiekt;
    expect(obiektPodPunktem([taras, domL(0, [0, 0])], [10_000, 8000], 0)).toBe('taras');
    expect(obiektPodPunktem([taras, domL(0, [0, 0])], [3000, 3000], 0)).toBe('dom-1');
  });
});

describe('L: scianaPodPunktem dla ścian wycięcia', () => {
  it('rot 0: ściana 2 (y = 6000, od x = 12000 w lewo), ściana 3 (x = 7000, od y = 6000 w górę)', () => {
    const d = domL(0, [0, 0]);
    expect(scianaPodPunktem(d, [10_000, 6004], 10)).toEqual({ bok: 2, t: 2000 });
    expect(scianaPodPunktem(d, [6996, 9000], 10)).toEqual({ bok: 3, t: 3000 });
    expect(scianaPodPunktem(d, [10_000, 8000], 10)).toBeNull(); // środek wycięcia
  });

  it('rot 90°: ściany wycięcia po obrocie (x, y) → (1000 − y, 2000 + x)', () => {
    const d = domL(9000);
    // Ściana 2: (−5000, 14000) → (−5000, 9000); punkt na niej o t = 2000: (−5000, 12000).
    expect(scianaPodPunktem(d, [-4996, 12_000], 10)).toEqual({ bok: 2, t: 2000 });
    // Ściana 3: (−5000, 9000) → (−9000, 9000); t = 1000: (−6000, 9000).
    expect(scianaPodPunktem(d, [-6000, 9005], 10)).toEqual({ bok: 3, t: 1000 });
    // Przy narożniku wklęsłym (−5000, 9000): bliżej ściany 2 (1 mm) niż 3 (3 mm).
    expect(scianaPodPunktem(d, [-5001, 9003], 10)).toEqual({ bok: 2, t: 4997 });
    // Środek wycięcia (10000, 8000) → (−7000, 12000).
    expect(scianaPodPunktem(d, [-7000, 12_000], 10)).toBeNull();
  });

  it('rot 45°: ściana 3 w układzie działki', () => {
    const d = domL(4500);
    const a = swiat([7000, 6000], POS, 4500);
    const b = swiat([7000, 10_000], POS, 4500);
    const p: Punkt = [a[0] + (b[0] - a[0]) / 4, a[1] + (b[1] - a[1]) / 4]; // t = 1000
    const w = scianaPodPunktem(d, p, 5);
    expect(w?.bok).toBe(3);
    expect(w?.t).toBeCloseTo(1000, 6);
  });
});

describe('L: przyciąganie', () => {
  const GRANICA: Punkt[] = [
    [-50_000, -50_000],
    [80_000, -50_000],
    [80_000, 80_000],
    [-50_000, 80_000],
  ];
  const taras = (pos: Punkt): Obiekt =>
    ({ ...obiektDomyslny('terrace', 'taras', pos), size: [2000, 2000] }) as Obiekt;

  it.each(OBROTY)('obrót %i: punkty obiektu to 6 wierzchołków, w tym wklęsły', (rot) => {
    const punkty = punktyObiektu(domL(rot));
    expect(punkty).toHaveLength(6);
    zamknij(punkty[3] as Punkt, swiat([7000, 6000], POS, rot));
    expect(odcinkiObiektu(domL(rot))).toHaveLength(6);
  });

  it('narożnik wklęsły (7000, 6000) „L” jest celem narożnika innego obiektu', () => {
    const d = domL(0, [0, 0]);
    const t = taras([9000, 8000]);
    const cele = celePrzyciagania([d, t], 'taras', GRANICA);
    expect(cele.punkty).toContainEqual([7000, 6000]);
    // Narożnik (0, 0) tarasu po przesunięciu o (−1990, −1990) to (7010, 6010): 14 mm od celu.
    const w = przyciagnijPrzesuniecie(t, [-1990, -1990], cele, 50, 50);
    expect(w.przyciagniecie).toEqual({ rodzaj: 'naroznik', punkt: [7000, 6000] });
    expect(w.przesuniecie).toEqual([-2000, -2000]);
  });

  it('ściana wycięcia (y = 6000, x 7000…12000) jest krawędzią-celem; wzdłuż niej krok siatki', () => {
    const d = domL(0, [0, 0]);
    const t = taras([9500, 8000]);
    const cele = celePrzyciagania([d, t], 'taras', GRANICA);
    expect(cele.odcinki).toContainEqual([
      [12_000, 6000],
      [7000, 6000],
    ]);
    // Narożnik (9500, 8000) → (9500, 6020): 20 mm nad krawędzią; korekta prostopadła −20.
    const w = przyciagnijPrzesuniecie(t, [0, -1980], cele, 50, 50);
    expect(w.przyciagniecie).toEqual({ rodzaj: 'krawedz', punkt: [9500, 6000] });
    expect(w.przesuniecie).toEqual([0, -2000]);
    // Z przesunięciem wzdłuż krawędzi o 1223 mm: wzdłuż idzie po kroku 50 mm → 1200.
    const w2 = przyciagnijPrzesuniecie(t, [-1223, -1980], cele, 50, 50);
    expect(w2.przyciagniecie.rodzaj).toBe('krawedz');
    expect(w2.przesuniecie).toEqual([-1200, -2000]);
  });

  it('ściana wycięcia x = 7000 przyciąga bok tarasu od strony wycięcia', () => {
    const d = domL(0, [0, 0]);
    const t = taras([9000, 7000]);
    const cele = celePrzyciagania([d, t], 'taras', GRANICA);
    // Narożnik (9000, 7000) → (7020, 7000): 20 mm od ściany 3 (7000, 6000…10000).
    const w = przyciagnijPrzesuniecie(t, [-1980, 0], cele, 50, 50);
    expect(w.przyciagniecie).toEqual({ rodzaj: 'krawedz', punkt: [7000, 7000] });
    expect(w.przesuniecie).toEqual([-2000, 0]);
  });

  it.each(OBROTY)(
    'obrót %i: wklęsły narożnik przeciąganego „L” przyciąga do narożnika celu',
    (rot) => {
      const d = domL(rot);
      const wklesly = swiat([7000, 6000], POS, rot);
      const cel: Punkt = [Math.round(wklesly[0] + 13_000), Math.round(wklesly[1] + 3000)];
      const t = taras([cel[0], cel[1]]);
      const cele = celePrzyciagania([d, t], 'dom-1', GRANICA);
      // Surowe przesunięcie o 10 mm mniej niż potrzeba w obu osiach (14 mm od celu).
      const w = przyciagnijPrzesuniecie(
        d,
        [cel[0] - wklesly[0] - 10, cel[1] - wklesly[1] - 10],
        cele,
        50,
        50,
      );
      expect(w.przyciagniecie.rodzaj).toBe('naroznik');
      expect(w.przyciagniecie.punkt).toEqual(cel);
      expect(Math.abs(w.przesuniecie[0] - (cel[0] - wklesly[0]))).toBeLessThanOrEqual(0.5);
      expect(Math.abs(w.przesuniecie[1] - (cel[1] - wklesly[1]))).toBeLessThanOrEqual(0.5);
    },
  );

  it('rot 0: ściana wycięcia „L” (x = 7000) przeciągana do narożnika celu — krawędź', () => {
    const d = domL(0, [0, 0]);
    const t = taras([20_000, 7000]);
    const cele = celePrzyciagania([d, t], 'dom-1', GRANICA);
    // Ściana 3 po przesunięciu o 13 010 leży na x = 20 010; narożniki celu (20000, 7000) i (20000, 9000) 10 mm obok.
    const w = przyciagnijPrzesuniecie(d, [13_010, 0], cele, 50, 50);
    expect(w.przyciagniecie).toEqual({ rodzaj: 'krawedz', punkt: [20_000, 7000] });
    expect(w.przesuniecie).toEqual([13_000, 0]);
  });
});

describe('L: wymiary do granic i obiektów', () => {
  const GR: Punkt[] = [
    [0, 0],
    [30_000, 0],
    [30_000, 30_000],
    [0, 30_000],
  ];
  const wg = <T extends { kierunek: string }>(l: T[], k: string) => l.find((w) => w.kierunek === k);

  it('rot 0, pos (3000, 2000): S 2000, E 15000, N 18000, W 3000 (ręcznie)', () => {
    const d = domL(0, [3000, 2000]);
    const { doGranic } = wymiaryOdObiektu(d, GR, [d]);
    expect(doGranic).toHaveLength(4);
    expect(wg(doGranic, 'S')).toMatchObject({ dlugosc: 2000, cel: { rodzaj: 'granica', bok: 0 } });
    expect(wg(doGranic, 'E')).toMatchObject({
      dlugosc: 15_000,
      cel: { rodzaj: 'granica', bok: 1 },
    });
    expect(wg(doGranic, 'N')).toMatchObject({
      dlugosc: 18_000,
      cel: { rodzaj: 'granica', bok: 2 },
    });
    expect(wg(doGranic, 'W')).toMatchObject({ dlugosc: 3000, cel: { rodzaj: 'granica', bok: 3 } });
  });

  it('rot 90°, pos (20000, 2000): kierunki w osiach budynku (x lokalne = +y działki)', () => {
    // Świat: x ∈ [10000, 20000], y ∈ [2000, 14000]. E = +y: 16000 do boku 2; N = −x: 10000
    // do boku 3; W = −y: 2000 do boku 0; S = +x: 10000 do boku 1.
    const d = domL(9000, [20_000, 2000]);
    const { doGranic } = wymiaryOdObiektu(d, GR, [d]);
    expect(wg(doGranic, 'E')).toMatchObject({ dlugosc: 16_000, cel: { bok: 2 } });
    expect(wg(doGranic, 'N')).toMatchObject({ dlugosc: 10_000, cel: { bok: 3 } });
    expect(wg(doGranic, 'W')).toMatchObject({ dlugosc: 2000, cel: { bok: 0 } });
    expect(wg(doGranic, 'S')).toMatchObject({ dlugosc: 10_000, cel: { bok: 1 } });
  });

  it('obiekt w wycięciu: odległość liczona do ścian wycięcia, nie do obwiedni', () => {
    // Wycięcie świata: x 10000…15000, y 8000…12000. Taras 2 × 2 m na (12000…14000, 9000…11000).
    const d = domL(0, [3000, 2000]);
    const t = { ...obiektDomyslny('terrace', 't', [12_000, 9000]), size: [2000, 2000] } as Obiekt;
    const od = wymiaryOdObiektu(d, GR, [d, t]).doObiektow;
    expect(od).toHaveLength(1);
    // Najbliżej dolna ściana wycięcia (y = 8000) → dolny bok tarasu (y = 9000): 1000 mm w górę.
    expect(od[0]).toMatchObject({
      dlugosc: 1000,
      kierunek: 'N',
      cel: { rodzaj: 'obiekt', id: 't' },
    });
    expect(od[0]?.od[1]).toBeCloseTo(8000, 6);
    expect(od[0]?.do[1]).toBeCloseTo(9000, 6);
    // Z perspektywy tarasu najbliżej jest ta sama ściana: 1000 mm w dół (S).
    const odTarasu = wymiaryOdObiektu(t, GR, [d, t]).doObiektow;
    expect(odTarasu).toHaveLength(1);
    expect(odTarasu[0]).toMatchObject({ dlugosc: 1000, kierunek: 'S', cel: { id: 'dom-1' } });
  });
});

describe('L: łańcuch wymiarów', () => {
  const GR: Punkt[] = [
    [0, 0],
    [30_000, 0],
    [30_000, 30_000],
    [0, 30_000],
  ];
  const dlugosci = (l: { dlugosc: number }[]) => l.map((o) => Math.round(o.dlugosc));
  const ciagly = (l: { od: Punkt; do: Punkt }[]) =>
    l.slice(1).forEach((o, i) => {
      expect(o.od[0]).toBeCloseTo((l[i] as { do: Punkt }).do[0], 6);
      expect(o.od[1]).toBeCloseTo((l[i] as { do: Punkt }).do[1], 6);
    });

  it('środek obwiedni w wycięciu: łańcuch przez wycięcie, od granicy do granicy', () => {
    // Wycięcie 9 × 7 m w „L” 12 × 10 m, pos (2000, 1000): wycięcie świata x 5000…14000,
    // y 4000…11000; środek obwiedni (8000, 6000) leży w wycięciu.
    const d = domL(0, [2000, 1000], { outline: obrysL(12_000, 10_000, 9000, 7000) });
    expect(polozeniePunktu([8000, 6000], rzutObiektu(d))).toBe('na-zewnatrz');
    const x = lancuchWymiarow(d, GR, [d], 'x');
    // y = 6000: granica x = 0 → lewa ściana „L” x = 2000 → ściana wycięcia x = 5000 → granica 30000.
    expect(dlugosci(x)).toEqual([2000, 3000, 25_000]);
    ciagly(x);
    const y = lancuchWymiarow(d, GR, [d], 'y');
    // x = 8000: granica y = 0 → dół „L” y = 1000 → dno wycięcia y = 4000 → granica 30000.
    expect(dlugosci(y)).toEqual([1000, 3000, 26_000]);
    ciagly(y);
  });

  it('łańcuch obiektu w wycięciu przecina obrys „L” czterokrotnie — ogniwa poprawne i ciągłe', () => {
    // Prosta y = 14000 − x (kierunek (1, −1)/√2) przecina „L” w (4000,10000), (7000,7000),
    // (8000,6000) i (12000,2000); środek małego obiektu (7500, 6500) jest w wycięciu.
    const d = domL(0, [0, 0]);
    const polowa = 200 * Math.SQRT2; // środek kwadratu 400 × 400 obróconego o −45° względem pos
    const maly = {
      ...obiektDomyslny('terrace', 'm', [7500 - polowa, 6500]),
      size: [400, 400],
      rot: 31_500,
    } as Obiekt;
    const l = lancuchWymiarow(maly, GR, [d, maly], 'x');
    const s2 = Math.SQRT2;
    // Granica (0,14000) → (4000,10000) → (7000,7000) → bok małego (−200) → (+200) →
    // (8000,6000) → (12000,2000) → granica (14000,0).
    const oczekiwane = [
      4000 * s2,
      3000 * s2,
      500 * s2 - 200,
      400,
      500 * s2 - 200 + 0,
      4000 * s2,
      2000 * s2,
    ];
    expect(l).toHaveLength(7);
    l.forEach((o, i) => expect(o.dlugosc).toBeCloseTo(oczekiwane[i] as number, 3));
    ciagly(l);
    expect(l[0]?.od[0]).toBeCloseTo(0, 6);
    expect(l[0]?.od[1]).toBeCloseTo(14_000, 6);
    expect(l[6]?.do[0]).toBeCloseTo(14_000, 6);
    expect(l[6]?.do[1]).toBeCloseTo(0, 6);
    // Suma ogniw = cały odcinek granica–granica.
    expect(l.reduce((a, o) => a + o.dlugosc, 0)).toBeCloseTo(14_000 * s2, 3);
  });
});
