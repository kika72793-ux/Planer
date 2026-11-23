import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsujInfo } from '../../../api/_gis/mpzp';
import { planDoFormularza, punktOdczytu } from '@/app/planZMapy';
import { nazwaKierunku, pobierzGeoportal, type DaneGeoportalu } from '@/app/geoportalPobieranie';
import { kafleObszaru, polozenieKafla } from '@/gis/kafle';
import { utworzKlienta, type PobierzGis } from '@/gis/klient';
import { ustalSiatke, planZapytan } from '@/gis/nmt';
import { lokalneZPiksela, pikselMozaiki, planMozaiki } from '@/gis/ortofoto';
import { utworzMagazynWPamieci, utworzPamiec } from '@/gis/pamiec';
import { posadowienie, roznicaWysokosci, spadek, wPoligonie } from '@/gis/spadki';
import { na2180, naLokalny, obszarPobrania } from '@/gis/uklad';
import { warstwice, type Warstwica } from '@/gis/warstwice';
import { POZIOMY_JAKOSCI } from '@/scena3d/jakosc';
import { krokDecymacji, zbudujTeren } from '@/scena3d/terenNmt';
import { dlugoscMm, poleMm2, porownajZBokiem } from '@/widok2d/pomiar';
import { przygotujGeoportalPdf } from '@/widok2d/geoportalPdf';
import { serializuj, wczytajTekst } from '@/zapis/plik';
import { jsonZRepo, macierzZDanych } from './pomocnicze-gis';

/*
 * E11-09 — test akceptacyjny etapu 11 (geoportal), część jednostkowa, na wzorcu `geoportal-dzialka`:
 * działka „z ULDK” (origin2180) + fikstury formatu (tests/fikstury/gis; PRZYKŁADOWE, nie z GUGiK).
 * Oczekiwane wyniki: niezależny skrypt `tests/wzorcowe/geoportal-licz.py` (Fraction/Decimal, bez kodu
 * aplikacji) → `geoportal-dzialka.geoportal.json`. Cała ścieżka: ULDK origin → obszar → kafle → mozaika →
 * NMT (siatka, bloki, klient z pamięcią) → warstwice → spadek → posadowienie → plan z mapy → pomiar →
 * ustawienia sceny i PDF — zgodna co do mm i piksela.
 */

type P = [number, number];
interface Oczekiwane {
  origin2180: P;
  north: number;
  boundary: P[];
  obrysDomu: P[];
  obrysTarasu: P[];
  powierzchnia: {
    nRef: number;
    spadekMmNa1m: number;
    garb: { e: number; n: number; wysokosc: number; promien: number };
  };
  zdjecie: {
    roboczy: Mozaika;
    przeglad: Mozaika;
    znacznikiRoboczy: { lokalne: P; pikselX: number; pikselY: number; kafel: P }[];
  };
  teren: {
    siatka: { e0Mm: number; n0Mm: number; krokMm: 1000; kolumny: number; wiersze: number };
    bloki: P[];
    probkiPowierzchni: { e: number; n: number; h: number }[];
    zakres: { minMm: number; maxMm: number };
    interwalMm: number;
    warstwice: {
      poziomMm: number;
      pogrubiona: boolean;
      punkty: P[];
      dlugosc: number;
      otwarte: number;
      zamkniete: number;
    }[];
    roznica: {
      minMm: number;
      maxMm: number;
      roznicaMm: number;
      probek: number;
      brakujacych: number;
    };
    roznicaPodDomem: { roznicaMm: number };
    ostrzezeniePodDomem: boolean;
    spadek: {
      sredniSetne: number;
      najwiekszySetne: number;
      kierunekSiatkiSetne: number;
      kierunekGeograficznySetne: number;
      kierunekNajwiekszegoSetne: number;
      komorek: number;
    };
    posadowienieDomuMm: number;
    posadowienieTarasuMm: number;
    bazaScenyMm: number;
    poziomDomuWzgledemBazyMm: number;
    poziomTarasuWzgledemBazyMm: number;
  };
  planZMapy: {
    punktLokalny: P;
    punkt2180Mm: P;
    zapytanie: string;
    fikstura: string;
    kind: 'MPZP';
    reference: string;
    date: string;
  };
  pomiar: {
    bokiMm: number[];
    obwodMm: number;
    poleMm2: number;
    odcinek: {
      a: P;
      b: P;
      dlugoscMm: number;
      bok: number;
      dlugoscBokuMm: number;
      roznicaSetnePromila: number;
      tekst: string;
    };
  };
  pdf: { dataPobrania: string; atrybucje: string[]; tylkoZdjecie: string[]; tylkoTeren: string[] };
  zapytania: { kafle: number; bloki: number };
}
interface Mozaika {
  obszar2180: [number, number, number, number];
  poziom: number;
  mmNaPx: number;
  kafle: P[];
  szerokoscPx: number;
  wysokoscPx: number;
  prostokat: { x: number; y: number; szerokosc: number; wysokosc: number };
}

const O = jsonZRepo('tests/wzorcowe/geoportal-dzialka.geoportal.json') as Oczekiwane;
const TEKST_PROJEKTU = readFileSync('tests/wzorcowe/geoportal-dzialka.planer.json', 'utf8');
const wczytany = wczytajTekst(TEKST_PROJEKTU);
if (!wczytany.ok) throw new Error(JSON.stringify(wczytany.blad));
const projekt = wczytany.wartosc.projekt;
const macierz = macierzZDanych();
const SITE = { boundary: O.boundary, origin2180: O.origin2180, north: O.north } as const;
const T0 = Date.UTC(2026, 10, 12);

// ---- fikstury i „proxy” z fikstur: powierzchnia analityczna z wzorca, kafel z pliku, plan z parsera proxy
const KAFEL = new Uint8Array(readFileSync('tests/fikstury/gis/kafel-a.jpg'));
const FIKSTURA_PLANU = readFileSync(`tests/fikstury/gis/${O.planZMapy.fikstura}`, 'utf8');

/** Powierzchnia z opisu we wzorcu (h = 150000 − 60·((N − nRef)/1000) + garb; mm n.p.m.). */
function powierzchnia(e: number, n: number): number {
  const { nRef, spadekMmNa1m, garb } = O.powierzchnia;
  const r = Math.hypot(e - garb.e, n - garb.n);
  const bump = Math.max(0, Math.round(garb.wysokosc - (r * garb.wysokosc) / garb.promien));
  return 150_000 - spadekMmNa1m * Math.floor((n - nRef) / 1000) + bump;
}

interface Siec {
  zapytania: string[];
  pobierz: PobierzGis;
}
function proxy(opcje: { nmt?: number } = {}): Siec {
  const zapytania: string[] = [];
  const pobierz: PobierzGis = (url) => {
    zapytania.push(url);
    const q = new URL(url, 'https://planer.test').searchParams;
    const usluga = q.get('usluga');
    if (usluga === 'orto') {
      return Promise.resolve(new Response(KAFEL, { headers: { 'Content-Type': 'image/jpeg' } }));
    }
    if (usluga === 'nmt') {
      if (opcje.nmt !== undefined) return Promise.resolve(new Response('x', { status: opcje.nmt }));
      const e0 = Math.round(Number(q.get('e0')) * 1000);
      const n0 = Math.round(Number(q.get('n0')) * 1000);
      const krok = Math.round(Number(q.get('krok')) * 1000);
      const kol = Number(q.get('kolumny'));
      const wie = Number(q.get('wiersze'));
      const h: number[] = [];
      for (let j = 0; j < wie; j++)
        for (let i = 0; i < kol; i++) h.push(powierzchnia(e0 + i * krok, n0 + j * krok));
      const siatka = {
        e0Mm: e0,
        n0Mm: n0,
        krokMm: krok,
        kolumny: kol,
        wiersze: wie,
        h,
        uklad: 'PL-EVRF2007-NH',
      };
      return Promise.resolve(
        new Response(JSON.stringify({ ok: true, siatka }), {
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }
    if (usluga === 'mpzp-info') {
      const plany = parsujInfo(FIKSTURA_PLANU, 'text/html');
      return Promise.resolve(
        new Response(JSON.stringify({ ok: true, plany }), {
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }
    return Promise.resolve(new Response('?', { status: 404 }));
  };
  return { zapytania, pobierz };
}

function srodowisko(siec: Siec, online = () => true) {
  const magazyn = utworzMagazynWPamieci();
  const pamiec = utworzPamiec(magazyn, { teraz: () => T0 });
  const klient = utworzKlienta({
    pobierz: siec.pobierz,
    pamiec,
    teraz: () => T0,
    czyOnline: online,
  });
  return { klient, magazyn, pamiec };
}

const wejscie = (klient: ReturnType<typeof utworzKlienta>) => ({
  site: SITE,
  obrys: O.obrysDomu,
  klient,
  macierz,
  zlozObraz: () => Promise.resolve('blob:mozaika'),
  sygnal: new AbortController().signal,
  postep: () => undefined,
});

const dane = (w: Awaited<ReturnType<typeof pobierzGeoportal>>): DaneGeoportalu => {
  if (!w.ok) throw new Error(JSON.stringify(w.blad));
  return w.wartosc;
};

const sortuj = (p: readonly (readonly [number, number])[]): P[] =>
  p.map(([x, y]) => [x, y] as P).sort((a, b) => a[0] - b[0] || a[1] - b[1]);

describe('E11-09: wzorzec geoportal-dzialka (projekt)', () => {
  it('działka z ULDK, schemat 17, dom, taras, drzewa i ogrodzenie; położenie z origin2180', () => {
    expect(projekt.schemaVersion).toBe(19);
    expect(projekt.site.source).toBe('uldk');
    expect(projekt.site.origin2180).toEqual(O.origin2180);
    expect(projekt.site.boundary).toEqual(O.boundary);
    expect(projekt.objects.map((o) => o.type).sort()).toEqual(
      ['fence', 'house', 'terrace', 'tree', 'tree'].sort(),
    );
  });

  it('plik projektu nie zawiera danych geoportalu (schemat bez zmian) i zapis → odczyt nic nie zmienia', () => {
    const tekst = serializuj(projekt);
    expect(tekst).not.toMatch(/orto|nmt|mozaik|warstwic|geoportal|wysokosc|terrain/i);
    const ponownie = wczytajTekst(tekst);
    expect(ponownie.ok && ponownie.wartosc.projekt).toEqual(projekt);
    // Pobranie danych niczego nie dopisuje do projektu: serializacja dalej taka sama.
    expect(serializuj(projekt)).toBe(tekst);
  });

  it('przejście 2180 ↔ lokalny: dokładne na liczbach całkowitych dla granicy i obrysu domu', () => {
    for (const p of [...O.boundary, ...O.obrysDomu]) {
      const w = na2180(p, SITE);
      if (!w.ok) throw new Error('na2180');
      expect(w.wartosc).toEqual([p[0] + O.origin2180[0], p[1] + O.origin2180[1]]);
      const z = naLokalny(w.wartosc, SITE);
      expect(z.ok && z.wartosc).toEqual(p);
    }
  });
});

describe('E11-09: obszar → kafle → mozaika (zdjęcie)', () => {
  for (const cel of ['roboczy', 'przeglad'] as const) {
    it(`mozaika „${cel}”: poziom, kafle, piksele i położenie = wzorzec (co do mm)`, () => {
      const w = planMozaiki(SITE, cel, macierz);
      if (!w.ok) throw new Error(w.blad);
      const e = O.zdjecie[cel];
      const p = w.wartosc;
      expect(p.poziom).toBe(e.poziom);
      // skale w danych aplikacji zaokrąglone do 8 miejsc, wzorzec — pełna precyzja capabilities
      expect(p.mmNaPx).toBeCloseTo(e.mmNaPx, 6);
      expect(p.kafle.map((k) => [k.kafel.wiersz, k.kafel.kolumna])).toEqual(e.kafle);
      expect([p.szerokoscPx, p.wysokoscPx]).toEqual([e.szerokoscPx, e.wysokoscPx]);
      // krawędzie kafli nie leżą na pełnych mm — zgodność ≤ 0,05 mm (≪ piksela)
      expect(Math.abs(p.prostokat.xMm - e.prostokat.x)).toBeLessThan(0.05);
      expect(Math.abs(p.prostokat.yMm - e.prostokat.y)).toBeLessThan(0.05);
      expect(Math.abs(p.prostokat.szerokoscMm - e.prostokat.szerokosc)).toBeLessThan(0.05);
      expect(Math.abs(p.prostokat.wysokoscMm - e.prostokat.wysokosc)).toBeLessThan(0.05);
      expect(p.liczbaLuk).toBe(0);
      expect(p.ostrzezenia).toEqual([]);
    });
  }

  it('obszar pobrania i lista kafli z `kafleObszaru` zgodne z wzorcem', () => {
    const ob = obszarPobrania(SITE, 20_000);
    if (!ob.ok) throw new Error(ob.blad);
    const [minE, minN, maxE, maxN] = O.zdjecie.roboczy.obszar2180;
    expect(ob.wartosc).toEqual({
      minWschod: minE,
      minPolnoc: minN,
      maxWschod: maxE,
      maxPolnoc: maxN,
    });
    const k = kafleObszaru(ob.wartosc, O.zdjecie.roboczy.poziom, macierz);
    if (!k.ok) throw new Error(k.blad);
    expect(k.wartosc.map((x) => [x.wiersz, x.kolumna])).toEqual(O.zdjecie.roboczy.kafle);
  });

  it('znaczniki (narożniki działki, obrysu domu, środek): piksel zgodny z wzorcem, błąd ≤ 1 px', () => {
    const w = planMozaiki(SITE, 'roboczy', macierz);
    if (!w.ok) throw new Error(w.blad);
    const plan = w.wartosc;
    expect(O.zdjecie.znacznikiRoboczy.length).toBeGreaterThanOrEqual(9);
    for (const z of O.zdjecie.znacznikiRoboczy) {
      const [px, py] = pikselMozaiki(plan, z.lokalne);
      expect(px).toBeCloseTo(z.pikselX, 4);
      expect(py).toBeCloseTo(z.pikselY, 4);
      // z powrotem do mm: mniej niż piksel (w mm) różnicy
      const [x, y] = lokalneZPiksela(plan, [px, py]);
      expect(Math.abs(x - z.lokalne[0])).toBeLessThanOrEqual(plan.mmNaPx);
      expect(Math.abs(y - z.lokalne[1])).toBeLessThanOrEqual(plan.mmNaPx);
      // znacznik leży w kaflu wskazanym przez wzorzec
      const pol = polozenieKafla(
        { poziom: plan.poziom, wiersz: z.kafel[0], kolumna: z.kafel[1] },
        SITE,
        macierz,
      );
      if (!pol.ok) throw new Error(pol.blad);
      const k = pol.wartosc;
      expect(z.lokalne[0]).toBeGreaterThanOrEqual(k.xMm);
      expect(z.lokalne[0]).toBeLessThan(k.xMm + k.szerokoscMm);
      expect(z.lokalne[1]).toBeLessThanOrEqual(k.yMm);
      expect(z.lokalne[1]).toBeGreaterThan(k.yMm - k.wysokoscMm);
      expect(
        plan.kafle.some((m) => m.kafel.wiersz === z.kafel[0] && m.kafel.kolumna === z.kafel[1]),
      ).toBe(true);
    }
  });
});

describe('E11-09: powierzchnia wzorca = oczekiwane węzły (spójność wyroczni)', () => {
  it('próbki policzone w Pythonie (Decimal) = powierzchnia użyta w „proxy” testu', () => {
    for (const s of O.teren.probkiPowierzchni) expect(powierzchnia(s.e, s.n)).toBe(s.h);
  });
});

describe('E11-09: NMT — siatka, bloki, pobranie przez klienta, warstwice, spadek, posadowienie', () => {
  it('siatka i bloki zapytań = wzorzec', () => {
    const s = ustalSiatke(SITE);
    if (!s.ok) throw new Error(s.blad);
    expect(s.wartosc).toEqual(O.teren.siatka);
    const bloki = planZapytan(s.wartosc);
    expect(bloki.map((b) => [b.e0Mm, b.n0Mm])).toEqual(O.teren.bloki);
    expect(bloki.every((b) => b.kolumny * b.wiersze <= 2500 && b.krokMm === 1000)).toBe(true);
  });

  let wynik: DaneGeoportalu;
  let siec: Siec;
  it('pełne pobranie (zdjęcie + teren): liczba zapytań i każdy węzeł siatki = powierzchnia ± 0 mm', async () => {
    siec = proxy();
    const s = srodowisko(siec);
    wynik = dane(await pobierzGeoportal(wejscie(s.klient)));
    expect(siec.zapytania.filter((u) => u.includes('usluga=orto'))).toHaveLength(O.zapytania.kafle);
    expect(siec.zapytania.filter((u) => u.includes('usluga=nmt'))).toHaveLength(O.zapytania.bloki);
    // nic poza /api/gis: żadnych bezpośrednich adresów usług
    expect(siec.zapytania.every((u) => u.startsWith('/api/gis?'))).toBe(true);
    expect(siec.zapytania.some((u) => /gov\.pl/.test(u))).toBe(false);
    expect(wynik.zPamieci).toBe(false);
    expect(wynik.komunikaty).toEqual([]);
    expect(wynik.obraz).toBe('blob:mozaika');

    const g = wynik.siatka;
    if (g === null) throw new Error('brak siatki');
    expect([g.e0Mm, g.n0Mm, g.krokMm, g.kolumny, g.wiersze]).toEqual([
      O.teren.siatka.e0Mm,
      O.teren.siatka.n0Mm,
      1000,
      O.teren.siatka.kolumny,
      O.teren.siatka.wiersze,
    ]);
    let rozne = 0;
    for (let j = 0; j < g.wiersze; j++)
      for (let i = 0; i < g.kolumny; i++) {
        const idx = j * g.kolumny + i;
        if (g.brak[idx] === 1 || g.h[idx] !== powierzchnia(g.e0Mm + i * 1000, g.n0Mm + j * 1000))
          rozne++;
      }
    expect(rozne).toBe(0);
  });

  it('plan mozaiki z pobrania = wzorzec (poziom roboczy, 9 kafli)', () => {
    expect(wynik.plan?.poziom).toBe(O.zdjecie.roboczy.poziom);
    expect(wynik.plan?.kafle.map((k) => [k.kafel.wiersz, k.kafel.kolumna])).toEqual(
      O.zdjecie.roboczy.kafle,
    );
  });

  it('warstwice: poziomy, pogrubienie, liczba otwartych i zamkniętych, punkty i długość = wzorzec', () => {
    const linie = wynik.linie as readonly Warstwica[];
    expect(linie).not.toBeNull();
    const wg = new Map<number, Warstwica[]>();
    for (const l of linie) wg.set(l.poziomMm, [...(wg.get(l.poziomMm) ?? []), l]);
    expect([...wg.keys()].sort((a, b) => a - b)).toEqual(O.teren.warstwice.map((w) => w.poziomMm));
    for (const e of O.teren.warstwice) {
      const lista = wg.get(e.poziomMm) as Warstwica[];
      expect(
        lista.every((l) => l.pogrubiona === e.pogrubiona),
        `pogrubiona ${e.poziomMm}`,
      ).toBe(true);
      expect(lista.filter((l) => !l.zamknieta).length, `otwarte ${e.poziomMm}`).toBe(e.otwarte);
      expect(lista.filter((l) => l.zamknieta).length, `zamknięte ${e.poziomMm}`).toBe(e.zamkniete);
      const punkty = lista.flatMap((l) => [...l.punkty]);
      expect(sortuj(punkty), `punkty ${e.poziomMm}`).toEqual(e.punkty);
      expect(punkty.every(([x, y]) => Number.isInteger(x) && Number.isInteger(y))).toBe(true);
      let dl = 0;
      for (const l of lista) {
        const n = l.zamknieta ? l.punkty.length : l.punkty.length - 1;
        for (let i = 0; i < n; i++) {
          const a = l.punkty[i] as P;
          const b = l.punkty[(i + 1) % l.punkty.length] as P;
          dl += Math.hypot(b[0] - a[0], b[1] - a[1]);
        }
      }
      expect(dl).toBeCloseTo(e.dlugosc, 3);
    }
    expect(O.teren.interwalMm).toBe(500);
    // wszystkie poziomy są wielokrotnością interwału i mieszczą się w zakresie siatki
    for (const w of O.teren.warstwice) {
      expect(w.poziomMm % O.teren.interwalMm).toBe(0);
      expect(w.poziomMm).toBeGreaterThanOrEqual(O.teren.zakres.minMm);
      expect(w.poziomMm).toBeLessThanOrEqual(O.teren.zakres.maxMm);
    }
  });

  it('warstwice liczone wprost z siatki są te same (kolejność i liczba linii bez zmian)', () => {
    const g = wynik.siatka;
    if (g === null) throw new Error('brak siatki');
    const bezposrednio = warstwice(g, O.origin2180);
    expect(bezposrednio).toEqual(wynik.linie);
  });

  it('różnica wysokości w granicy i pod domem, spadki, kierunek, ostrzeżenie pod domem', () => {
    const g = wynik.siatka;
    if (g === null) throw new Error('brak siatki');
    const r = roznicaWysokosci(g, SITE);
    if (!r.ok) throw new Error(r.blad);
    expect(r.wartosc).toEqual(O.teren.roznica);
    const sp = spadek(g, SITE);
    if (!sp.ok) throw new Error(sp.blad);
    expect(sp.wartosc).toEqual(O.teren.spadek);
    const t = wynik.teren;
    expect(t).toMatchObject({
      minMm: O.teren.roznica.minMm,
      maxMm: O.teren.roznica.maxMm,
      roznicaMm: O.teren.roznica.roznicaMm,
      sredniSetne: O.teren.spadek.sredniSetne,
      najwiekszySetne: O.teren.spadek.najwiekszySetne,
      kierunekSetne: O.teren.spadek.kierunekGeograficznySetne,
      posadowienieMm: O.teren.posadowienieDomuMm,
    });
    expect(t?.ostrzezeniePodDomem).toBe(O.teren.ostrzezeniePodDomem);
    expect(t?.brakujacychProbek).toBe(0);
    // stok 6 % w dół na północ: średni spadek bliski 6 % (garb podnosi go do 7,37 %), kierunek siatki 0
    expect(O.teren.spadek.kierunekSiatkiSetne).toBe(0);
    // kierunek geograficzny = kierunek siatki − north (mod 36000); teren opada na północ
    expect(O.teren.spadek.kierunekGeograficznySetne).toBe(36_000 - O.north);
    expect(nazwaKierunku(O.teren.spadek.kierunekGeograficznySetne)).toBe('północ');
  });

  it('posadowienie: najwyższy teren pod obrysem (dom i taras); brak „tonięcia”', () => {
    const g = wynik.siatka;
    if (g === null) throw new Error('brak siatki');
    for (const [obrys, mm] of [
      [O.obrysDomu, O.teren.posadowienieDomuMm],
      [O.obrysTarasu, O.teren.posadowienieTarasuMm],
    ] as const) {
      const p = posadowienie(g, SITE, obrys);
      if (!p.ok) throw new Error(p.blad);
      expect(p.wartosc).toBe(mm);
    }
    // żaden węzeł pod obrysem domu nie jest wyższy od posadowienia
    const e = O.origin2180;
    const wyzsze = [...Array(g.kolumny * g.wiersze).keys()].filter((idx) => {
      const x = g.e0Mm + (idx % g.kolumny) * 1000 - e[0];
      const y = g.n0Mm + Math.floor(idx / g.kolumny) * 1000 - e[1];
      return wPoligonie(x, y, O.obrysDomu) && (g.h[idx] as number) > O.teren.posadowienieDomuMm;
    });
    expect(wyzsze).toEqual([]);
  });

  it('scena 3D: baza, poziomy domu i tarasu względem bazy; drzewa i ogrodzenie bez podłoża', () => {
    const g = wynik.siatka;
    if (g === null) throw new Error('brak siatki');
    const teren = zbudujTeren({ siatka: g, site: SITE, obiekty: projekt.objects });
    if (teren === null) throw new Error('brak terenu');
    expect(teren.bazaMm).toBe(O.teren.bazaScenyMm);
    const poziom = (id: string) => teren.podloza.find((p) => p.id === id)?.poziomMm;
    expect(poziom('dom-1')).toBe(O.teren.poziomDomuWzgledemBazyMm);
    expect(poziom('taras-1')).toBe(O.teren.poziomTarasuWzgledemBazyMm);
    expect(teren.podloza.map((p) => p.id).sort()).toEqual(['dom-1', 'taras-1']);
    // dom na rzędnej: posadowienie − baza = poziom obiektu
    const dom = projekt.objects.find((o) => o.id === 'dom-1');
    if (!dom) throw new Error('brak domu');
    expect(teren.poziomObiektu(dom)).toBe(O.teren.poziomDomuWzgledemBazyMm);
  });

  it('ustawienia sceny: siatka mieści się w budżecie trójkątów każdego poziomu, tekstura mieści mozaikę', () => {
    const g = O.teren.siatka;
    const mozaika = O.zdjecie.roboczy;
    for (const [numer, p] of POZIOMY_JAKOSCI.entries()) {
      const krok = krokDecymacji(g.kolumny, g.wiersze, p.terenNmt);
      const a = Math.ceil((g.kolumny - 1) / krok) + 1;
      const b = Math.ceil((g.wiersze - 1) / krok) + 1;
      expect(2 * (a + 1) * (b + 1), `poziom ${numer}`).toBeLessThanOrEqual(
        Math.max(p.terenNmt, 2 * 4 * 4),
      );
      if (p.teksturaOrto > 0) {
        // mozaika robocza (768 × 768 px) nie jest większa od limitu tekstury
        expect(
          Math.max(mozaika.szerokoscPx, mozaika.wysokoscPx),
          `poziom ${numer}`,
        ).toBeLessThanOrEqual(p.teksturaOrto);
      }
    }
    // najniższy poziom: bez tekstury (zdjęcie wyłączone), pozostałe z teksturą
    expect(POZIOMY_JAKOSCI.at(-1)?.teksturaOrto).toBe(0);
    expect(POZIOMY_JAKOSCI.slice(0, -1).every((p) => p.teksturaOrto > 0)).toBe(true);
  });

  it('offline: drugie pobranie w całości z pamięci, bez żadnego zapytania, te same dane i data', async () => {
    const s = srodowisko(siec);
    const przed = siec.zapytania.length;
    // pamięć zasilona pierwszym pobraniem: powtórz pobranie z tym samym magazynem
    const pierwsze = dane(await pobierzGeoportal(wejscie(s.klient)));
    expect(siec.zapytania.length).toBeGreaterThan(przed);
    const po = siec.zapytania.length;
    let online = false;
    const offline = utworzKlienta({
      pobierz: siec.pobierz,
      pamiec: s.pamiec,
      teraz: () => T0 + 2 * 24 * 3600 * 1000,
      czyOnline: () => online,
    });
    const drugie = dane(await pobierzGeoportal(wejscie(offline)));
    online = true;
    expect(siec.zapytania.length).toBe(po);
    expect(drugie.zPamieci).toBe(true);
    expect(drugie.nieaktualne).toBe(false);
    expect(drugie.pobrano).toBe(T0);
    expect(drugie.linie).toEqual(pierwsze.linie);
    expect(drugie.teren).toEqual(pierwsze.teren);
    expect(Array.from(drugie.siatka?.h ?? [])).toEqual(Array.from(pierwsze.siatka?.h ?? []));
  });

  it('503 usługi bez pamięci: porażka z kodem usługi, projekt bez zmian', async () => {
    const przed = serializuj(projekt);
    const s = srodowisko({
      ...proxy(),
      pobierz: () => Promise.resolve(new Response('x', { status: 503 })),
    });
    const w = await pobierzGeoportal(wejscie(s.klient));
    expect(w.ok).toBe(false);
    if (!w.ok) expect(w.blad.kod).toBe('usluga-niedostepna');
    expect(serializuj(projekt)).toBe(przed);
  });
});

describe('E11-09: plan z mapy (parser proxy na fiksturze → formularz)', () => {
  it('punkt odczytu = środek ciężkości działki (wzorzec), zapytanie z mm → m z 3 miejscami', async () => {
    const p = punktOdczytu(O.boundary);
    expect(p).toEqual(O.planZMapy.punktLokalny);
    const w2180 = na2180(p as P, SITE);
    if (!w2180.ok) throw new Error(w2180.blad);
    expect(w2180.wartosc).toEqual(O.planZMapy.punkt2180Mm);

    const siec = proxy();
    const s = srodowisko(siec);
    const wynik = await s.klient.pobierzPlan(w2180.wartosc[0], w2180.wartosc[1]);
    if (!wynik.ok) throw new Error(JSON.stringify(wynik.blad));
    expect(siec.zapytania).toEqual([`/api/gis?${O.planZMapy.zapytanie}`]);
    const plany = wynik.wartosc.dane;
    expect(plany).toHaveLength(1);
    expect(plany[0]?.symbol).toBe('1MN');

    const formularz = planDoFormularza(plany[0] as NonNullable<(typeof plany)[0]>, undefined);
    expect(formularz.kind).toBe(O.planZMapy.kind);
    expect(formularz.reference).toBe(O.planZMapy.reference);
    expect(formularz.date).toBe(O.planZMapy.date);
    // wskaźników mapa nie podaje — nie są wypełniane
    expect(Object.keys(formularz).sort()).toEqual(['buildingLines', 'date', 'kind', 'reference']);
  });
});

describe('E11-09: pomiar boku i pola', () => {
  it('boki, obwód i pole granicy = wzorzec; porównanie odcinka z bokiem (setne procenta)', () => {
    const g = O.boundary;
    const boki = g.map((_, i) => dlugoscMm([g[i] as P, g[(i + 1) % g.length] as P]));
    expect(boki).toEqual(O.pomiar.bokiMm);
    expect(dlugoscMm(g, true)).toBe(O.pomiar.obwodMm);
    expect(poleMm2(g)).toBe(O.pomiar.poleMm2);
    const o = O.pomiar.odcinek;
    expect(dlugoscMm([o.a, o.b])).toBe(o.dlugoscMm);
    const por = porownajZBokiem(o.a, o.b, g);
    expect(por).toEqual({
      bok: o.bok,
      dlugoscBokuMm: o.dlugoscBokuMm,
      roznicaSetnePromila: o.roznicaSetnePromila,
      tekst: o.tekst,
    });
  });
});

describe('E11-09: PDF — atrybucja z datą i zastrzeżenia', () => {
  it('zdjęcie + warstwice: atrybucje ortofotomapy i NMT z datą; zastrzeżenia z danych', async () => {
    const w = dane(await pobierzGeoportal(wejscie(srodowisko(proxy()).klient)));
    const zrodla = jsonZRepo('dane/gis/zrodla.json') as {
      zastrzezeniaPdf: Record<string, string>;
    };
    const mozaika = { plan: w.plan as NonNullable<typeof w.plan>, jpeg: KAFEL };
    const pdf = przygotujGeoportalPdf({
      mozaika,
      warstwice: w.linie,
      dataPobrania: O.pdf.dataPobrania,
    });
    expect(pdf?.atrybucje).toEqual(O.pdf.atrybucje);
    expect(pdf?.zastrzezenia).toEqual(zrodla.zastrzezeniaPdf);
    expect(pdf?.mozaika?.plan.poziom).toBe(O.zdjecie.roboczy.poziom);
    expect(pdf?.warstwice).toHaveLength(w.linie?.length ?? -1);

    const tylkoZdjecie = przygotujGeoportalPdf({ mozaika, dataPobrania: O.pdf.dataPobrania });
    expect(tylkoZdjecie?.atrybucje).toEqual(O.pdf.tylkoZdjecie);
    const tylkoTeren = przygotujGeoportalPdf({
      warstwice: w.linie,
      dataPobrania: O.pdf.dataPobrania,
    });
    expect(tylkoTeren?.atrybucje).toEqual(O.pdf.tylkoTeren);
    // opcja wyłączona (brak danych) → PDF jak dotąd
    expect(przygotujGeoportalPdf({ dataPobrania: O.pdf.dataPobrania })).toBeNull();
  });
});
