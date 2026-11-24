import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  KOMUNIKAT_BRAK_PRZEPISOW,
  MAKS_PROPOZYCJI,
  miesciSieGdziekolwiek,
  ocenUstawienie,
  propozycjeUstawienia,
  type Propozycja,
} from '@/gotowce/dopasowanie';
import { obiektyUkladu } from '@/gotowce/katalog';
import { przecieciaWielokatow } from '@/geometria/obszary';
import { czyWielokatWWielokacie, poleZeZnakiem } from '@/geometria/wielokat';
import { nowaHistoria, wykonaj } from '@/projekt/historia';
import { KATEGORIA, jestBudynkiem, maPolozenie, rzutObiektu } from '@/projekt/obiekty';
import { odlegloscDoPokazania, odlegloscOdBoku } from '@/projekt/odleglosci';
import { operacjaWstawUklad, type Przeksztalcenie } from '@/projekt/przeksztalcenia';
import type { Projekt } from '@/projekt/schemat';
import type { Zestaw } from '@/reguly/schemat';
import { wczytajZestaw } from '@/reguly/zestaw';
import { wczytajTekst } from '@/zapis/plik';

/*
 * E14-02b — ocena ustawienia gotowca i propozycje (ADR-043). Oczekiwane propozycje:
 * `tests/wzorcowe/*.ustawienie.json` liczone niezależnym skryptem `tests/wzorcowe/ustawienie-licz.py`.
 */

const plik = (s: string) => fileURLToPath(new URL(s, import.meta.url));
const wczytaj = (sciezka: string): Projekt => {
  const w = wczytajTekst(readFileSync(plik(sciezka), 'utf8'));
  if (!w.ok) throw new Error(sciezka);
  return w.wartosc.projekt;
};
const wzorzec = (n: string) => wczytaj(`../../wzorcowe/${n}.planer.json`);
const uklad = (n: string) => wczytaj(`../../../dane/gotowce/uklady/${n}.planer.json`);
const zestawFikcyjny = (): Zestaw => {
  const w = wczytajZestaw(
    JSON.parse(readFileSync(plik('../../fikstury/reguly/zestaw-fikcyjny.json'), 'utf8')),
  );
  if (!w.ok) throw new Error(w.blad.join('\n'));
  return w.wartosc;
};

const DZIEN = '2026-06-01';
const UKLADY = ['parterowy-3-sypialnie-dwuspadowy', 'pietrowy-4-sypialnie-garaz'] as const;
const BEZ: Przeksztalcenie = { odbicie: false, obrot: 0, przesuniecie: [0, 0] };

const wstaw = (p: Projekt, u: Projekt, przeks: Przeksztalcenie, zastap?: string) => {
  const w = operacjaWstawUklad(obiektyUkladu(u), p.objects, przeks, zastap);
  if (!w) throw new Error('brak wstawienia');
  return w;
};

describe('propozycje — wzorce .ustawienie.json (rachunek niezależny)', () => {
  for (const dzialka of ['demo-20x48', 'dzialka-trapez-dom-i-wiata-przy-skosie']) {
    const oczekiwane = JSON.parse(
      readFileSync(plik(`../../wzorcowe/${dzialka}.ustawienie.json`), 'utf8'),
    ) as {
      uklady: Record<
        string,
        { kat: number; pos: [number, number]; najmniejszaOdlegloscMm: number }[]
      >;
    };
    for (const u of UKLADY) {
      it(`${dzialka} × ${u}`, () => {
        const wynik = propozycjeUstawienia(wzorzec(dzialka), uklad(u), null, DZIEN);
        expect(wynik.powod).toBeNull();
        expect(
          wynik.propozycje.map((x) => ({
            kat: x.kat,
            pos: x.pos,
            najmniejszaOdlegloscMm: x.najmniejszaOdlegloscMm,
          })),
        ).toEqual(oczekiwane.uklady[u]);
      });
    }
  }
});

/** Niezależna weryfikacja propozycji na projekcie wynikowym. */
function sprawdzPropozycje(p: Projekt, u: Projekt, prop: Propozycja) {
  const w = wstaw(p, u, prop.przeksztalcenie);
  const wynik = wykonaj(nowaHistoria(p), w.op);
  if (!wynik.ok) throw new Error('operacja odrzucona');
  const po = wynik.wartosc.projekt;
  const nowe = po.objects.filter((o) => w.ids.includes(o.id));
  const stare = po.objects.filter((o) => !w.ids.includes(o.id) && KATEGORIA[o.type] !== 'wnetrze');
  let najmniej = Infinity;
  for (const o of nowe) {
    if (!maPolozenie(o) || KATEGORIA[o.type] === 'wnetrze') continue;
    expect(czyWielokatWWielokacie(rzutObiektu(o), po.site.boundary)).toBe(true);
    for (const s of stare) {
      if (!maPolozenie(s)) continue;
      const wspolne = przecieciaWielokatow(rzutObiektu(o), rzutObiektu(s));
      expect(wspolne.reduce((suma, c) => suma + Math.abs(poleZeZnakiem(c)), 0)).toBe(0);
    }
    if (!jestBudynkiem(o)) continue;
    po.site.boundary.forEach((_, bok) => {
      const d = odlegloscDoPokazania(odlegloscOdBoku(o, po.site.boundary, bok)?.odleglosc ?? NaN);
      najmniej = Math.min(najmniej, d);
      expect(
        prop.ocena.odleglosci.find((x) => x.obiektId === o.id && x.bok === bok)?.odlegloscMm,
      ).toBe(d);
    });
  }
  expect(prop.najmniejszaOdlegloscMm).toBe(najmniej);
}

describe('propozycje — regresja: każdy bok granicy liczony raz (E14-04)', () => {
  // Obieg boków zaczynał się od boku zmienianego w trakcie pętli — część boków była pomijana, a
  // minimum odległości zawyżone (na pustej działce dom lądował przy granicy z odległością 0).
  it('pusta działka prostokątna: minimum = rachunek z rzutu, dom nie stoi przy granicy', () => {
    const baza = wzorzec('demo-20x48');
    const p: Projekt = {
      ...baza,
      objects: [],
      site: {
        ...baza.site,
        boundary: [
          [0, 0],
          [40000, 0],
          [40000, 32000],
          [0, 32000],
        ],
      },
    };
    for (const u of UKLADY) {
      const wynik = propozycjeUstawienia(p, uklad(u), null, DZIEN);
      expect(wynik.propozycje.length).toBeGreaterThan(0);
      for (const prop of wynik.propozycje) {
        sprawdzPropozycje(p, uklad(u), prop);
        expect(prop.najmniejszaOdlegloscMm).toBeGreaterThan(0);
      }
    }
  });
});

describe('propozycje — działki „L” i trójkątna (własności)', () => {
  const dzialki = [
    'dzialka-L-dom-i-garaz',
    'dzialka-L-dom-przy-wkleslym-narozniku',
    'dzialka-trojkat-3-4-5-dom-przy-przeciwprostokatnej',
  ];
  for (const d of dzialki) {
    for (const u of UKLADY) {
      it(`${d} × ${u}`, () => {
        const p = wzorzec(d);
        const wynik = propozycjeUstawienia(p, uklad(u), null, DZIEN);
        expect(wynik.propozycje.length).toBeLessThanOrEqual(MAKS_PROPOZYCJI);
        if (wynik.propozycje.length === 0) expect(wynik.powod).toMatch(/\S/);
        else expect(wynik.powod).toBeNull();
        for (const prop of wynik.propozycje) {
          expect(prop.ocena.miesciSie).toBe(true);
          expect(prop.ocena.kolizje).toEqual([]);
          sprawdzPropozycje(p, uklad(u), prop);
        }
      });
    }
  }

  it('na działce „L” są propozycje (układ mieści się w ramieniu)', () => {
    const wynik = propozycjeUstawienia(
      wzorzec('dzialka-L-dom-i-garaz'),
      uklad(UKLADY[0]),
      null,
      DZIEN,
    );
    expect(wynik.propozycje.length).toBeGreaterThan(0);
  });

  it('deterministyczne i bez powtórzeń', () => {
    const p = wzorzec('dzialka-L-dom-i-garaz');
    const a = propozycjeUstawienia(p, uklad(UKLADY[1]), null, DZIEN);
    expect(propozycjeUstawienia(p, uklad(UKLADY[1]), null, DZIEN)).toEqual(a);
    const klucze = a.propozycje.map((x) => JSON.stringify(x.przeksztalcenie));
    expect(new Set(klucze).size).toBe(klucze.length);
  });

  it('id obiektu „constructor” w projekcie nie psują wyniku', () => {
    const p = structuredClone(wzorzec('dzialka-L-dom-i-garaz'));
    const dom = p.objects.find((o) => o.id === 'dom-1');
    if (dom) dom.id = 'constructor';
    const wynik = propozycjeUstawienia(p, uklad(UKLADY[0]), null, DZIEN);
    expect(wynik.propozycje.length).toBeGreaterThan(0);
  });
});

describe('powody pustej listy', () => {
  it('działka za mała', () => {
    const p = structuredClone(wzorzec('demo-20x48'));
    p.site.boundary = [
      [0, 0],
      [8000, 0],
      [8000, 8000],
      [0, 8000],
    ];
    p.objects = [];
    const wynik = propozycjeUstawienia(p, uklad(UKLADY[0]), null, DZIEN);
    expect(wynik.propozycje).toEqual([]);
    expect(wynik.powod).toContain('nie mieści się');
  });

  it('wszystko koliduje z istniejącym obiektem', () => {
    const p = structuredClone(wzorzec('plan-miejscowy-wskazniki'));
    p.objects = [
      { id: 'podjazd-1', type: 'driveway', pos: [0, 0], size: [20000, 40000], rot: 0 },
    ] as Projekt['objects'];
    const wynik = propozycjeUstawienia(p, uklad(UKLADY[0]), null, DZIEN);
    expect(wynik.propozycje).toEqual([]);
    expect(wynik.powod).toContain('kolidują');
  });
});

describe('ocenUstawienie', () => {
  const demo = wzorzec('demo-20x48');
  const gotowiec = uklad(UKLADY[0]);

  it('operacja niepoprawna → porażka z komunikatem', () => {
    const w = ocenUstawienie(demo, { type: 'removeObject', id: 'nie-ma' }, null, DZIEN);
    expect(w.ok).toBe(false);
  });

  it('zestaw null i zestaw WT (pusty) → komunikat, same odległości', () => {
    const wt = wczytajZestaw(
      JSON.parse(readFileSync(plik('../../../reguly/WT-2024.json'), 'utf8')),
    );
    if (!wt.ok) throw new Error('WT');
    // dom układu w lewym górnym rogu (x = 1000, y = 30000), bez kolizji z istniejącym
    const op = wstaw(demo, gotowiec, { ...BEZ, przesuniecie: [-4000, 22000] }).op;
    for (const zestaw of [null, wt.wartosc]) {
      const o = ocenUstawienie(demo, op, zestaw, DZIEN);
      if (!o.ok) throw new Error('ocena');
      expect(o.wartosc.reguly.komunikat).toBe(KOMUNIKAT_BRAK_PRZEPISOW);
      expect(o.wartosc.reguly.komunikat).toContain('brak zweryfikowanych przepisów'.slice(1));
      expect(o.wartosc.reguly.wyniki).toEqual([]);
      expect(o.wartosc.odleglosci).toHaveLength(4);
      // dom 13000 × 10000 w (1000, 30000) na działce 20800 × 48100: odstępy 30000, 1000, 6800, 8100
      expect(o.wartosc.odleglosci.map((x) => x.odlegloscMm)).toEqual([30000, 6800, 8100, 1000]);
      expect(o.wartosc.najmniejszaOdlegloscMm).toBe(1000);
      expect(o.wartosc.miesciSie).toBe(true);
    }
  });

  it('zestaw fikcyjny z regułą odległości: przy granicy nie-spełnia, w środku mniej uwag', () => {
    const zestaw = zestawFikcyjny();
    const przy = ocenUstawienie(
      demo,
      wstaw(demo, gotowiec, { ...BEZ, przesuniecie: [-4000, 22000] }).op,
      zestaw,
      DZIEN,
    );
    if (!przy.ok) throw new Error('ocena');
    expect(przy.wartosc.reguly.komunikat).toBeNull();
    expect(przy.wartosc.reguly.wyniki.some((w) => w.status === 'nie-spelnia')).toBe(true);
    expect(przy.wartosc.nieSpelnia).toBeGreaterThan(0);
    const wyniki = propozycjeUstawienia(demo, gotowiec, zestaw, DZIEN);
    expect(wyniki.propozycje.length).toBeGreaterThan(0);
    for (const x of wyniki.propozycje)
      expect(x.ocena.nieSpelnia).toBeLessThanOrEqual(przy.wartosc.nieSpelnia);
  });

  it('linia zabudowy z planu miejscowego: przekroczona → nie-spełnia (2000 mm < 6000 mm)', () => {
    const p = wzorzec('plan-miejscowy-wskazniki');
    // dom układu (5000, 8000) przesunięty o −6000 w y → y = 2000, x = 5000
    const o = ocenUstawienie(
      p,
      wstaw(p, gotowiec, { ...BEZ, przesuniecie: [-3000, -6000] }, 'dom-1').op,
      null,
      DZIEN,
    );
    if (!o.ok) throw new Error('ocena');
    const bok0 = o.wartosc.linieZabudowy.find((w) => w.bok === 0);
    expect(bok0?.status).toBe('nie-spelnia');
    expect(bok0?.wartosc).toBe(2000);
    // linia przy boku 1 jest naruszona przez istniejący garaż (x do 18000 przy granicy x = 20000), nie przez układ
    expect(o.wartosc.linieZabudowy.find((w) => w.bok === 1)?.obiektId).toBe('garaz-1');
    expect(o.wartosc.nieSpelnia).toBeGreaterThan(0);
    // propozycje unikają naruszenia linii, gdy się da
    const wynik = propozycjeUstawienia(p, gotowiec, null, DZIEN, { zastap: 'dom-1' });
    expect(wynik.propozycje.length).toBeGreaterThan(0);
    for (const x of wynik.propozycje)
      expect(x.ocena.linieZabudowy.find((w) => w.bok === 0)?.status).not.toBe('nie-spelnia');
  });

  it('styk krawędzią z garażem to nie kolizja, 1 mm nachodzenia — kolizja', () => {
    const p = wzorzec('plan-miejscowy-wskazniki'); // garaż 15000…18000 × 8000…14000
    // dom (5000, 8000) 13000 szer. → przesunięcie −3000: prawa krawędź x = 15000 (styk)
    const styk = ocenUstawienie(
      p,
      wstaw(p, gotowiec, { ...BEZ, przesuniecie: [-3000, 0] }, 'dom-1').op,
      null,
      DZIEN,
    );
    if (!styk.ok) throw new Error('ocena');
    expect(styk.wartosc.kolizje).toEqual([]);
    const nach = ocenUstawienie(
      p,
      wstaw(p, gotowiec, { ...BEZ, przesuniecie: [-2999, 0] }, 'dom-1').op,
      null,
      DZIEN,
    );
    if (!nach.ok) throw new Error('ocena');
    expect(nach.wartosc.kolizje.map((k) => k.idIstniejacego)).toEqual(['garaz-1']);
    // bez „Zastąp” kolidowałby też z dotychczasowym domem
    const bez = ocenUstawienie(
      p,
      wstaw(p, gotowiec, { ...BEZ, przesuniecie: [-3000, 0] }).op,
      null,
      DZIEN,
    );
    if (!bez.ok) throw new Error('ocena');
    expect(bez.wartosc.kolizje.map((k) => k.idIstniejacego)).toContain('dom-1');
  });

  it('układ wystający poza działkę: miesciSie = false i lista `poza`', () => {
    const o = ocenUstawienie(
      demo,
      wstaw(demo, gotowiec, { ...BEZ, przesuniecie: [-6000, 0] }).op,
      null,
      DZIEN,
    );
    if (!o.ok) throw new Error('ocena');
    expect(o.wartosc.miesciSie).toBe(false);
    expect(o.wartosc.poza).toEqual(o.wartosc.idUkladu.filter((id) => o.wartosc.poza.includes(id)));
    expect(o.wartosc.poza.length).toBeGreaterThan(0);
  });
});

describe('miesciSieGdziekolwiek', () => {
  const demo = wzorzec('demo-20x48');
  it('prostokąt mieszczący się / niemieszczący się', () => {
    expect(miesciSieGdziekolwiek(demo.site, [13000, 10000])).toBe(true);
    expect(miesciSieGdziekolwiek(demo.site, [21000, 21000])).toBe(false);
    expect(miesciSieGdziekolwiek(demo.site, [60000, 1000])).toBe(false);
  });
  it('trapez: pas 20000 mm wysokości, szerokość 25000 przy skosie', () => {
    const t = wzorzec('dzialka-trapez-dom-i-wiata-przy-skosie');
    expect(miesciSieGdziekolwiek(t.site, [25000, 20000])).toBe(true);
    expect(miesciSieGdziekolwiek(t.site, [26000, 20000])).toBe(false);
  });
});

describe('brak liczb progów w src/gotowce', () => {
  it('dopasowanie.ts zawiera tylko stałe techniczne (siatka, kąty, liczby kandydatów)', () => {
    const zrodlo = readFileSync(plik('../../../src/gotowce/dopasowanie.ts'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '')
      .replace(/'[^'\n]*'/g, "''");
    const liczby = new Set(
      (zrodlo.match(/(?<![\w.])\d[\d_]*(?:\.\d+)?(?:e-?\d+)?/g) ?? []).map((x) =>
        x.replace(/_/g, ''),
      ),
    );
    const dozwolone = new Set(['0', '1', '2', '3', '4', '500', '1000', '9000', '18000', '1e-6']);
    expect([...liczby].filter((x) => !dozwolone.has(x))).toEqual([]);
  });
  it('żaden plik src/gotowce nie cytuje paragrafów ani aktów', () => {
    for (const f of ['dopasowanie.ts', 'katalog.ts']) {
      const tekst = readFileSync(plik(`../../../src/gotowce/${f}`), 'utf8');
      expect(tekst).not.toMatch(/§|Dz\.\s?U\./);
    }
  });
});

describe('czas', () => {
  const najlepszy = (f: () => void) => {
    for (let i = 0; i < 3; i++) f();
    let min = Infinity;
    for (let i = 0; i < 15; i++) {
      const t = performance.now();
      f();
      min = Math.min(min, performance.now() - t);
    }
    return min;
  };
  it('propozycje 1 układu na działce 20 × 48 m < 100 ms', () => {
    const p = wzorzec('demo-20x48');
    const u = uklad(UKLADY[1]);
    expect(najlepszy(() => propozycjeUstawienia(p, u, null, DZIEN))).toBeLessThan(100);
  });
  it('miesciSieGdziekolwiek dla 24 układów < 50 ms', () => {
    const p = wzorzec('dzialka-trapez-dom-i-wiata-przy-skosie');
    const obw: [number, number][] = Array.from({ length: 24 }, (_, i) => [
      9000 + 500 * (i % 8),
      8000 + 500 * Math.floor(i / 8),
    ]);
    expect(najlepszy(() => obw.forEach((o) => miesciSieGdziekolwiek(p.site, o)))).toBeLessThan(50);
  });
});
