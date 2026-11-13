import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import { utworzSiatke, wysokoscLokalna, type SiatkaWysokosci } from '@/gis/nmt';
import { posadowienie } from '@/gis/spadki';
import {
  KROK_LINII_MM,
  krokDecymacji,
  liniaNaTerenie,
  MAKS_PODZIALOW,
  ponadTerenM,
  PRZEJSCIE_MM,
  siatkaTerenu,
  terenPodPunktemM,
  wypelnijBraki,
  zbudujTeren,
  type DaneTerenu,
  type SiatkaTerenu,
} from '@/scena3d/terenNmt';
import { srodekSceny } from '@/scena3d/uklad';
import { obiektDomyslny } from '@/projekt/domyslne';
import type { Obiekt } from '@/projekt/schemat';
import { srodekObiektu, type ObiektTypu } from '@/projekt/obiekty';
import { dom, obiekt } from './pomocnicze-modele';

const ORIGIN: [number, number] = [500_000_000, 400_000_000];
const GRANICA: [number, number][] = [
  [0, 0],
  [30_000, 0],
  [30_000, 20_000],
  [0, 20_000],
];
const SITE = { boundary: GRANICA, origin2180: ORIGIN } as DaneTerenu['site'];
const SRODEK = srodekSceny(GRANICA);

/** Siatka 1 m pokrywająca działkę z marginesem 20 m; wysokość z funkcji (E, N lokalne) w mm. */
function siatka(f: (x: number, y: number) => number, krok: 1000 | 2000 = 1000): SiatkaWysokosci {
  const kolumny = (30_000 + 40_000) / krok + 1;
  const wiersze = (20_000 + 40_000) / krok + 1;
  const s = utworzSiatke({
    e0Mm: ORIGIN[0] - 20_000,
    n0Mm: ORIGIN[1] - 20_000,
    krokMm: krok,
    kolumny,
    wiersze,
  });
  for (let j = 0; j < wiersze; j++) {
    for (let i = 0; i < kolumny; i++) {
      s.h[j * kolumny + i] = Math.round(f(-20_000 + i * krok, -20_000 + j * krok));
      s.brak[j * kolumny + i] = 0;
    }
  }
  return s;
}

/** Płaszczyzna: 100 m n.p.m. + 5 % na wschód + 2 % na północ. */
const plaszczyzna = (x: number, y: number): number => 100_000 + 0.05 * x + 0.02 * y;

const dane = (s: SiatkaWysokosci, obiekty: Obiekt[] = []): DaneTerenu => ({
  siatka: s,
  site: SITE,
  obiekty,
});

const DOM = dom({
  pos: [10_000, 5_000],
  size: [10_000, 8_000],
  roof: { type: 'flat', pitch: 0, overhang: 0, windows: [] },
});

describe('wypelnijBraki', () => {
  it('bez danych zwraca null, a luki wypełnia średnią sąsiadów', () => {
    const pusta = utworzSiatke({ e0Mm: 0, n0Mm: 0, krokMm: 1000, kolumny: 3, wiersze: 3 });
    expect(wypelnijBraki(pusta)).toBeNull();
    const s = siatka(() => 5000);
    s.brak[40] = 1;
    s.h[40] = 0;
    const w = wypelnijBraki(s);
    expect(w?.[40]).toBe(5000);
    // luka dalej od danych: warstwa po warstwie
    const t = utworzSiatke({ e0Mm: 0, n0Mm: 0, krokMm: 1000, kolumny: 5, wiersze: 1 });
    t.h[0] = 1000;
    t.brak[0] = 0;
    expect(Array.from(wypelnijBraki(t) ?? [])).toEqual([1000, 1000, 1000, 1000, 1000]);
  });
});

describe('zbudujTeren: wysokości', () => {
  it('bez położenia działki albo bez danych nie ma terenu', () => {
    expect(zbudujTeren({ ...dane(siatka(plaszczyzna)), site: { boundary: GRANICA } })).toBeNull();
    const pusta = utworzSiatke({ e0Mm: 0, n0Mm: 0, krokMm: 1000, kolumny: 3, wiersze: 3 });
    expect(zbudujTeren(dane(pusta))).toBeNull();
  });

  it('wysokość NMT = wysokoscLokalna ±0,5 mm, względem bazy w środku sceny', () => {
    const s = siatka(plaszczyzna);
    const t = zbudujTeren(dane(s));
    if (!t) throw new Error('brak terenu');
    expect(t.wysokoscNmt(SRODEK)).toBe(0);
    expect(t.bazaMm).toBe(wysokoscLokalna(s, ORIGIN, SRODEK));
    for (const p of [
      [0, 0],
      [1234, 5678],
      [29_999, 19_001],
      [15_000.5, 777.25],
    ] as Punkt[]) {
      const oczekiwana = wysokoscLokalna(s, ORIGIN, p) as number;
      expect(Math.abs(t.wysokoscNmt(p) + t.bazaMm - oczekiwana)).toBeLessThanOrEqual(0.5);
    }
  });

  it('poza siatką wysokość jest wysokością krawędzi, a luka w danych jest wypełniona', () => {
    const s = siatka(plaszczyzna);
    s.brak[100] = 1;
    s.h[100] = 0;
    const t = zbudujTeren(dane(s));
    if (!t) throw new Error('brak terenu');
    const naKrawedzi = t.wysokoscNmt([50_000, 5_000]);
    expect(t.wysokoscNmt([90_000, 5_000])).toBe(naKrawedzi);
    expect(t.wysokoscNmt([50_000, 500_000])).toBe(t.wysokoscNmt([50_000, 40_000]));
    const i = 100 % s.kolumny;
    const j = (100 - i) / s.kolumny;
    const w = t.wysokoscNmt([-20_000 + i * 1000, -20_000 + j * 1000]) + t.bazaMm;
    expect(Math.abs(w - plaszczyzna(-20_000 + i * 1000, -20_000 + j * 1000))).toBeLessThan(60);
  });
});

describe('zbudujTeren: podłoża', () => {
  it('pod domem teren = posadowienie (najwyższy punkt obrysu), bez zmiany danych NMT', () => {
    const s = siatka(plaszczyzna);
    const kopia = Int32Array.from(s.h);
    const t = zbudujTeren(dane(s, [DOM]));
    if (!t) throw new Error('brak terenu');
    const p = posadowienie(s, SITE, [
      [10_000, 5_000],
      [20_000, 5_000],
      [20_000, 13_000],
      [10_000, 13_000],
    ]);
    if (!p.ok) throw new Error('posadowienie');
    expect(t.poziomObiektu(DOM)).toBe(p.wartosc - t.bazaMm);
    for (const pt of [
      [10_000, 5_000],
      [15_000, 9_000],
      [19_999, 12_999],
    ] as Punkt[]) {
      expect(Math.abs(t.wysokosc(pt) - (p.wartosc - t.bazaMm))).toBeLessThanOrEqual(0.5);
    }
    expect(Array.from(s.h)).toEqual(Array.from(kopia));
  });

  it('przejście 1 m jest monotoniczne, a za nim teren wraca do NMT', () => {
    const t = zbudujTeren(
      dane(
        siatka(() => 100_000),
        [DOM],
      ),
    );
    if (!t) throw new Error('brak terenu');
    // teren płaski, posadowienie = teren: przejście nie zmienia wysokości; podnieś podłoże ręcznie
    const s = siatka((x) => 100_000 + (x > 10_000 ? 0 : 0));
    const wyzej = zbudujTeren(dane(s, [DOM]));
    expect(wyzej?.poziomObiektu(DOM)).toBe(0);

    const stok = zbudujTeren(dane(siatka(plaszczyzna), [DOM]));
    if (!stok) throw new Error('brak terenu');
    const poziom = stok.poziomObiektu(DOM) as number;
    // Od krawędzi domu (x = 10 m) na zachód, gdzie NMT jest niżej niż poziom: rosnąca odległość → malejąca waga.
    let poprzednia = stok.wysokosc([10_000, 9_000]);
    expect(poprzednia).toBeCloseTo(poziom, 6);
    for (let d = 50; d <= PRZEJSCIE_MM; d += 50) {
      const h = stok.wysokosc([10_000 - d, 9_000]);
      expect(h).toBeLessThanOrEqual(poprzednia + 1e-9);
      poprzednia = h;
    }
    expect(stok.wysokosc([10_000 - PRZEJSCIE_MM, 9_000])).toBe(
      stok.wysokoscNmt([10_000 - PRZEJSCIE_MM, 9_000]),
    );
    expect(stok.wysokosc([10_000 - 5_000, 9_000])).toBe(stok.wysokoscNmt([5_000, 9_000]));
  });

  it('nawierzchnia ma własny poziom, a budynek wygrywa z nawierzchnią', () => {
    const taras = obiekt({
      ...obiektDomyslny('terrace', 'taras-1', [4_000, 3_000]),
      pos: [21_000, 5_000],
    });
    const s = siatka(plaszczyzna);
    const t = zbudujTeren(dane(s, [DOM, taras]));
    if (!t) throw new Error('brak terenu');
    expect(t.poziomObiektu(taras)).not.toBe(t.poziomObiektu(DOM));
    expect(t.podloza.map((p) => p.id)).toEqual(['taras-1', 'dom-1']);
    expect(Math.abs(t.wysokosc([22_000, 6_000]) - (t.poziomObiektu(taras) as number))).toBeLessThan(
      0.5,
    );
  });

  it('obiekt punktowy stoi na terenie w swoim środku, ogrodzenie nie ma jednego poziomu', () => {
    const drzewo = obiekt({
      ...obiektDomyslny('tree', 'drzewo-1', [3_000, 3_000]),
      pos: [3_000, 3_000],
    });
    const plot = obiekt(obiektDomyslny('fence', 'plot-1', [0, 0]));
    const t = zbudujTeren(dane(siatka(plaszczyzna), [drzewo, plot]));
    if (!t) throw new Error('brak terenu');
    expect(t.podloza).toHaveLength(0);
    expect(t.poziomObiektu(drzewo)).toBe(t.wysokosc(srodekObiektu(drzewo as ObiektTypu<'tree'>)));
    expect(t.poziomObiektu(plot)).toBeNull();
  });

  it('brak danych pod obrysem — podłoże z dostępnych próbek, oznaczone jako niepewne (E11-09)', () => {
    const s = siatka(plaszczyzna);
    for (let i = 0; i < s.brak.length; i++) s.brak[i] = i % 7 === 0 ? 1 : 0;
    const t = zbudujTeren(dane(s, [DOM]));
    if (!t) throw new Error('brak terenu');
    expect(t.podloza.map((p) => p.id)).toEqual([DOM.id]);
    expect(t.niepewne).toEqual([DOM.id]);
    expect(typeof t.poziomObiektu(DOM)).toBe('number');
  });

  it('klucz zależy od podłoży, nie od innych obiektów', () => {
    const s = siatka(plaszczyzna);
    const a = zbudujTeren(dane(s, [DOM]));
    const b = zbudujTeren(
      dane(s, [DOM, obiekt({ ...obiektDomyslny('tree', 'd-1', [3000, 3000]), pos: [1000, 1000] })]),
    );
    const c = zbudujTeren(dane(s, []));
    expect(a?.klucz).toBe(b?.klucz);
    expect(a?.klucz).not.toBe(c?.klucz);
  });
});

/** Krawędzie nieparzyste: te, których nie ma w odwrotnym kierunku (po położeniu wierzchołków). */
function krawedzieBrzegowe(s: SiatkaTerenu): string[] {
  const klucz = (v: number) =>
    [0, 1, 2].map((k) => Math.round((s.pozycje[3 * v + k] as number) * 1e4)).join(',');
  const skierowane = new Map<string, number>();
  for (const lista of [s.indeksyDzialki, s.indeksyOtoczenia]) {
    for (let i = 0; i < lista.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const a = klucz(lista[i + k] as number);
        const b = klucz(lista[i + ((k + 1) % 3)] as number);
        skierowane.set(`${a}>${b}`, (skierowane.get(`${a}>${b}`) ?? 0) + 1);
      }
    }
  }
  return [...skierowane.keys()].filter((k) => {
    const [a, b] = k.split('>') as [string, string];
    return !skierowane.has(`${b}>${a}`);
  });
}

describe('siatkaTerenu', () => {
  const s = siatka(plaszczyzna);

  it('bez podłoży wierzchołki są węzłami siatki (±0,5 mm), normalne skierowane w górę', () => {
    const t = zbudujTeren(dane(s));
    if (!t) throw new Error('brak terenu');
    const m = siatkaTerenu(t, SRODEK, GRANICA, 100_000);
    if (!m) throw new Error('brak siatki');
    expect(m.krok).toBe(1);
    // 71 × 61 węzłów
    const [nx, ny] = [71, 61];
    for (const [i, j] of [
      [0, 0],
      [20, 20],
      [35, 30],
      [70, 60],
    ] as const) {
      const v = j * nx + i;
      const mm = (s.h[j * s.kolumny + i] as number) - t.bazaMm;
      expect(Math.abs((m.pozycje[3 * v + 1] as number) * 1000 - mm)).toBeLessThanOrEqual(0.5);
      expect(m.pozycje[3 * v]).toBeCloseTo((-20_000 + i * 1000 - SRODEK[0]) / 1000, 5);
      expect(m.pozycje[3 * v + 2]).toBeCloseTo((SRODEK[1] - (-20_000 + j * 1000)) / 1000, 5);
    }
    expect(nx * ny).toBe(s.h.length);
    for (let i = 1; i < m.normalne.length; i += 3) expect(m.normalne[i]).toBeGreaterThan(0.9);
    expect(m.trojkaty).toBe((m.indeksyDzialki.length + m.indeksyOtoczenia.length) / 3);
    expect(m.indeksyDzialki.length).toBeGreaterThan(0);
    expect(m.indeksyOtoczenia.length).toBeGreaterThan(m.indeksyDzialki.length);
  });

  it('otoczenie jest bez szczelin: nieparzyste krawędzie leżą tylko na obrzeżu otoczenia', () => {
    const t = zbudujTeren(dane(s, [DOM]));
    if (!t) throw new Error('brak terenu');
    for (const maks of [100_000, 3_000]) {
      const m = siatkaTerenu(t, SRODEK, GRANICA, maks);
      if (!m) throw new Error('brak siatki');
      const brzeg = krawedzieBrzegowe(m);
      const poza = brzeg.filter((k) => {
        const [p, q] = k.split('>').map((w) => w.split(',').map(Number)) as [number[], number[]];
        const naX = Math.abs(p[0] as number) === 1_150_000 && p[0] === q[0];
        const naZ = Math.abs(p[2] as number) === 1_100_000 && p[2] === q[2];
        return !naX && !naZ;
      });
      expect(poza).toEqual([]);
    }
  });

  it('pod domem wierzchołki leżą na posadowieniu, a przy podłożu komórki są dzielone (bez zerowych trójkątów)', () => {
    const t = zbudujTeren(dane(s, [DOM]));
    if (!t) throw new Error('brak terenu');
    const m = siatkaTerenu(t, SRODEK, GRANICA, 100_000);
    if (!m) throw new Error('brak siatki');
    const poziom = (t.poziomObiektu(DOM) as number) / 1000;
    let podDomem = 0;
    for (let v = 0; v < m.pozycje.length / 3; v++) {
      const x = (m.pozycje[3 * v] as number) * 1000 + SRODEK[0];
      const y = SRODEK[1] - (m.pozycje[3 * v + 2] as number) * 1000;
      if (x > 10_000 && x < 20_000 && y > 5_000 && y < 13_000) {
        podDomem++;
        expect(m.pozycje[3 * v + 1]).toBeCloseTo(poziom, 4);
      }
    }
    expect(podDomem).toBeGreaterThan(50);
    expect(m.trojkaty).toBeGreaterThan(2 * 70 * 60 + 100);
    // wszystkie wierzchołki mają skończone wysokości
    expect(Array.from(m.pozycje).every(Number.isFinite)).toBe(true);
  });

  it('decymacja trzyma liczbę trójkątów w budżecie; zero wyłącza teren', () => {
    const t = zbudujTeren(dane(s));
    if (!t) throw new Error('brak terenu');
    expect(siatkaTerenu(t, SRODEK, GRANICA, 0)).toBeNull();
    for (const maks of [24_000, 8_000, 2_000, 500]) {
      const m = siatkaTerenu(t, SRODEK, GRANICA, maks);
      expect(m?.trojkaty).toBeLessThanOrEqual(Math.max(maks, 18));
    }
    const najgrubsza = siatkaTerenu(t, SRODEK, GRANICA, 1);
    expect(najgrubsza?.trojkaty).toBe(18);
  });

  it('krokDecymacji: najmniejszy krok mieszczący się w budżecie', () => {
    expect(krokDecymacji(71, 61, 1_000_000)).toBe(1);
    const k = krokDecymacji(71, 61, 4_000);
    expect(k).toBeGreaterThan(1);
    const a = Math.ceil(70 / k) + 1;
    const b = Math.ceil(60 / k) + 1;
    expect(2 * (a + 1) * (b + 1)).toBeLessThanOrEqual(4_000);
    expect(krokDecymacji(2, 2, 1)).toBe(1);
    expect(MAKS_PODZIALOW).toBe(16);
  });
});

describe('liniaNaTerenie i kamera', () => {
  const t = zbudujTeren(dane(siatka(plaszczyzna)));
  if (!t) throw new Error('brak terenu');

  it('linia jest dzielona co ≤ 1 m i leży nad terenem', () => {
    const l = liniaNaTerenie(t, SRODEK, GRANICA, 20, true);
    expect(l.length).toBeGreaterThanOrEqual((2 * (30_000 + 20_000)) / KROK_LINII_MM + 1);
    expect(l[0]).toEqual(l[l.length - 1]);
    const p = l[7] as [number, number, number];
    const mm: Punkt = [p[0] * 1000 + SRODEK[0], SRODEK[1] - p[2] * 1000];
    expect(p[1] * 1000).toBeCloseTo(t.wysokosc(mm) + 20, 5);
    expect(liniaNaTerenie(t, SRODEK, [], 0)).toEqual([]);
  });

  it('kamera orbity nie schodzi pod teren', () => {
    const naTerenie = terenPodPunktemM(t, SRODEK, 5, -3);
    expect(ponadTerenM(t, SRODEK, 5, naTerenie - 10, -3)).toBeGreaterThan(naTerenie);
    expect(ponadTerenM(t, SRODEK, 5, naTerenie + 50, -3)).toBe(naTerenie + 50);
  });
});
