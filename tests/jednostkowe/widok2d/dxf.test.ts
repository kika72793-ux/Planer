import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Dom, Obiekt, Projekt } from '@/projekt/schemat';
import type { MebelWidoku } from '@/widok2d/meble2d';
import {
  CP1250_GORNA,
  OPIS_JEDNOSTEK,
  WARSTWY_DXF,
  type MebleDxf,
  doDxf,
  kodujCp1250,
  nazwaPlikuDxf,
  zbudujDxf,
} from '@/widok2d/dxf';
import { wczytajTekst } from '@/zapis/plik';
import { najlepszyCzasMs } from '../pomocnicze/czas';

// E22-09a: generator DXF R12 — plik wzorcowy bajt w bajt (policzony niezależnie w Pythonie,
// `tests/wzorcowe/dxf-licz.py`), parser grup w teście, CP1250 bajtowo, współrzędne całkowite.

const KATALOG = new URL('../../wzorcowe/', import.meta.url);
const czytaj = (nazwa: string) => readFileSync(new URL(nazwa, KATALOG), 'utf8');
function wzorzec(nazwa: string): Projekt {
  const w = wczytajTekst(czytaj(`${nazwa}.planer.json`));
  if (!w.ok) throw new Error(`wzorzec ${nazwa}`);
  return w.wartosc.projekt;
}
const maly: Projekt = (() => {
  const w = wczytajTekst(czytaj('dxf-maly-projekt.projekt.json'));
  if (!w.ok) throw new Error('dxf-maly-projekt');
  return w.wartosc.projekt;
})();

// --- Prosty parser grup (kod / wartość) ------------------------------------------------------

type Grupa = [number, string];
const dekoduj = (b: Uint8Array) => new TextDecoder('windows-1250').decode(b);
function grupy(b: Uint8Array): Grupa[] {
  const wiersze = dekoduj(b).split('\n');
  expect(wiersze.length % 2).toBe(0);
  const wynik: Grupa[] = [];
  for (let i = 0; i + 1 < wiersze.length; i += 2) {
    const kod = wiersze[i] as string;
    expect(kod).toMatch(/^ *\d{1,3}$/);
    wynik.push([Number(kod), wiersze[i + 1] as string]);
  }
  return wynik;
}

interface Encja {
  rodzaj: string;
  warstwa: string;
  g: Grupa[];
}
/** Encje sekcji ENTITIES (z VERTEX i SEQEND jako osobnymi encjami). */
function encje(b: Uint8Array): Encja[] {
  const wszystkie = grupy(b);
  const od = wszystkie.findIndex((x, i) => x[0] === 2 && x[1] === 'ENTITIES' && i > 0);
  const wynik: Encja[] = [];
  for (const [kod, w] of wszystkie.slice(od + 1)) {
    if (kod === 0) {
      if (w === 'ENDSEC') break;
      wynik.push({ rodzaj: w, warstwa: '', g: [] });
    } else {
      const e = wynik[wynik.length - 1] as Encja;
      if (kod === 8) e.warstwa = w;
      else e.g.push([kod, w]);
    }
  }
  return wynik;
}
const wartosc = (e: Encja, kod: number): string | undefined => e.g.find((x) => x[0] === kod)?.[1];
const punkt = (e: Encja, k = 10): [number, number] => [
  Number(wartosc(e, k)),
  Number(wartosc(e, k + 10)),
];
/** Punkty (VERTEX i końce LINE, środek ARC i TEXT) encji na warstwie. */
function punktyWarstwy(b: Uint8Array, warstwa: string): [number, number][] {
  const wynik: [number, number][] = [];
  for (const e of encje(b)) {
    if (e.warstwa !== warstwa) continue;
    if (e.rodzaj === 'LINE') wynik.push(punkt(e), punkt(e, 11));
    else if (e.rodzaj === 'VERTEX' || e.rodzaj === 'ARC' || e.rodzaj === 'TEXT')
      wynik.push(punkt(e));
  }
  return wynik;
}
const nazwyWarstw = (b: Uint8Array) => [...new Set(encje(b).map((e) => e.warstwa))].filter(Boolean);

describe('struktura DXF R12', () => {
  const bajty = zbudujDxf(maly);
  const g = grupy(bajty);

  it('zaczyna się od `  0\\nSECTION`, ma AC1009 i ANSI_1250, kończy się `0\\nEOF`', () => {
    const tekst = dekoduj(bajty);
    expect(tekst.startsWith('  0\nSECTION\n  2\nHEADER\n')).toBe(true);
    expect(tekst.endsWith('0\nEOF')).toBe(true);
    expect(g[g.length - 1]).toEqual([0, 'EOF']);
    expect(g).toContainEqual([1, 'AC1009']);
    expect(g).toContainEqual([3, 'ANSI_1250']);
    expect(g.indexOf(g.find((x) => x[1] === '$ACADVER') as Grupa)).toBeLessThan(
      g.findIndex((x) => x[1] === 'TABLES'),
    );
  });

  it('sekcje są parami SECTION / ENDSEC w kolejności HEADER, TABLES, ENTITIES', () => {
    const otwarcia = g.flatMap((x, i) => (x[0] === 0 && x[1] === 'SECTION' ? [g[i + 1]] : []));
    expect(otwarcia).toEqual([
      [2, 'HEADER'],
      [2, 'TABLES'],
      [2, 'ENTITIES'],
    ]);
    expect(g.filter((x) => x[0] === 0 && x[1] === 'ENDSEC')).toHaveLength(3);
  });

  it('tabela LAYER wymienia dokładnie warstwy użyte w encjach', () => {
    const wTabeli = g.flatMap((x, i) =>
      x[0] === 0 && x[1] === 'LAYER' ? [(g[i + 1] as Grupa)[1]] : [],
    );
    expect(wTabeli.sort()).toEqual(nazwyWarstw(bajty).sort());
    const licznik = g.find((x, i) => x[0] === 70 && (g[i - 1] as Grupa)[1] === 'LAYER');
    expect(Number(licznik?.[1])).toBe(wTabeli.length);
  });

  it('każda POLYLINE ma VERTEX-y i SEQEND, a punkty współrzędnych są całkowite', () => {
    const e = encje(bajty);
    expect(e.filter((x) => x.rodzaj === 'POLYLINE')).toHaveLength(
      e.filter((x) => x.rodzaj === 'SEQEND').length,
    );
    for (const x of e) {
      for (const [kod, w] of x.g) {
        // 10–39 (punkty) i 40 (promień/wysokość) całkowite; 50/51 (kąty) mają dwa miejsca.
        if ((kod >= 10 && kod <= 39) || kod === 40) {
          if (x.rodzaj === 'LTYPE') continue;
          expect(w, `${x.rodzaj} ${kod}`).toMatch(/^-?\d+$/);
        }
      }
    }
  });

  it('opis „Jednostki: mm” jest w OPISY', () => {
    const t = encje(bajty).find((e) => e.rodzaj === 'TEXT' && wartosc(e, 1) === OPIS_JEDNOSTEK);
    expect(t?.warstwa).toBe('OPISY');
    // także przy wyłączonej warstwie OPISY
    const bez = zbudujDxf(maly, { warstwy: ['DZIALKA'] });
    expect(dekoduj(bez)).toContain(OPIS_JEDNOSTEK);
  });
});

describe('plik wzorcowy dxf-maly-projekt', () => {
  it('bajt w bajt równy plikowi policzonemu niezależnie (dxf-licz.py)', () => {
    const oczekiwane = new Uint8Array(
      readFileSync(new URL('dxf-maly-projekt.oczekiwane.dxf', KATALOG)),
    );
    const wynik = zbudujDxf(maly);
    expect(wynik.length).toBe(oczekiwane.length);
    expect(Buffer.from(wynik).equals(Buffer.from(oczekiwane))).toBe(true);
  });

  it('plik wzorcowy zawiera `garaż` w CP1250: bajty 67 61 72 61 BF', () => {
    const b = new Uint8Array(readFileSync(new URL('dxf-maly-projekt.oczekiwane.dxf', KATALOG)));
    expect(Buffer.from(b).includes(Buffer.from([0x67, 0x61, 0x72, 0x61, 0xbf]))).toBe(true);
  });

  it('łuk drzwi ściany działowej: środek, promień i kąty z projektu', () => {
    const luk = encje(zbudujDxf(maly)).find((e) => e.rodzaj === 'ARC');
    expect(luk?.warstwa).toBe('OTWORY_K0');
    expect(punkt(luk as Encja)).toEqual([3000, 3000]);
    expect(wartosc(luk as Encja, 40)).toBe('900');
    expect([wartosc(luk as Encja, 50), wartosc(luk as Encja, 51)]).toEqual(['0.00', '90.00']);
  });
});

describe('kodowanie CP1250', () => {
  const MALE = 'ąćęłńóśźż';
  const DUZE = 'ĄĆĘŁŃÓŚŹŻ';

  it('polskie litery to właściwe bajty (sprawdzone bajtowo)', () => {
    expect([...kodujCp1250(MALE)]).toEqual([0xb9, 0xe6, 0xea, 0xb3, 0xf1, 0xf3, 0x9c, 0x9f, 0xbf]);
    expect([...kodujCp1250(DUZE)]).toEqual([0xa5, 0xc6, 0xca, 0xa3, 0xd1, 0xd3, 0x8c, 0x8f, 0xaf]);
  });

  it('cała górna połowa strony kodowej zgadza się z dekoderem windows-1250', () => {
    const dekoder = new TextDecoder('windows-1250');
    for (let i = 0; i < 128; i++) {
      const znak = [...CP1250_GORNA][i] as string;
      const oczekiwany = dekoder.decode(Uint8Array.of(0x80 + i));
      // bajty niezdefiniowane dekoder zamienia na U+FFFD albo zostawia sterujące
      if (znak === '￿') {
        expect([...kodujCp1250(znak)]).toEqual([0x3f]);
      } else {
        expect(znak).toBe(oczekiwany);
        expect([...kodujCp1250(znak)]).toEqual([0x80 + i]);
      }
    }
  });

  it('znaki spoza CP1250 → `?` (jeden na znak, także poza BMP); ² i ³ → 2 i 3', () => {
    expect([...kodujCp1250('a→b😀c')]).toEqual([0x61, 0x3f, 0x62, 0x3f, 0x63]);
    expect(dekoduj(kodujCp1250('m² m³'))).toBe('m2 m3');
    expect([...kodujCp1250('\u0001')]).toEqual([0x3f]);
  });

  it('nazwa pomieszczenia z polskimi literami trafia do pliku w CP1250 i wraca po dekodowaniu', () => {
    const projekt = structuredClone(maly);
    const dom = projekt.objects.find((o) => o.type === 'house') as Dom;
    const parter = dom.floors[0] as Dom['floors'][number];
    parter.rooms = [{ id: 'pokoj-1', at: [3000, 1000], name: `${MALE} ${DUZE}`, use: 'living' }];
    const bajty = zbudujDxf(projekt);
    const tekst = encje(bajty)
      .filter((e) => e.rodzaj === 'TEXT' && e.warstwa === 'OPISY')
      .map((e) => wartosc(e, 1));
    expect(tekst.some((t) => t?.includes(`${MALE} ${DUZE}`))).toBe(true);
    // bajty surowe: litery małe i duże, bez znaków > 0x7F poza CP1250 (brak UTF-8)
    const surowe = Buffer.from(bajty);
    expect(surowe.includes(Buffer.from(kodujCp1250(`${MALE} ${DUZE}`)))).toBe(true);
    expect(surowe.includes(Buffer.from([0xc4, 0x85]))).toBe(false);
  });

  it('znaki nowej linii w opisie nie psują struktury grup', () => {
    const projekt = structuredClone(maly);
    projekt.dimensions = [];
    const dom = projekt.objects.find((o) => o.type === 'house') as Dom;
    (dom.floors[0] as Dom['floors'][number]).rooms = [
      { id: 'pokoj-1', at: [3000, 1000], name: 'a\nb\r\nc', use: 'living' },
    ];
    expect(() => grupy(zbudujDxf(projekt))).not.toThrow();
  });
});

interface Oczekiwane {
  wzorce: Record<string, { warstwy: string[]; punkty: Record<string, [number, number][]> }>;
}
const oczekiwane = JSON.parse(czytaj('dxf.oczekiwane.json')) as Oczekiwane;

describe('wzorce: współrzędne z projektu (dxf.oczekiwane.json z dxf-wzorce-licz.py)', () => {
  it.each(Object.keys(oczekiwane.wzorce))('%s', (nazwa) => {
    const oczek = oczekiwane.wzorce[nazwa] as Oczekiwane['wzorce'][string];
    const bajty = zbudujDxf(wzorzec(nazwa));
    expect(nazwyWarstw(bajty).sort()).toEqual(oczek.warstwy);
    for (const [warstwa, punkty] of Object.entries(oczek.punkty)) {
      const maja = new Set(punktyWarstwy(bajty, warstwa).map((p) => p.join(',')));
      expect(maja.size, `warstwa ${warstwa} niepusta`).toBeGreaterThan(0);
      for (const p of punkty) expect(maja.has(p.join(',')), `${warstwa} ${p}`).toBe(true);
    }
    // nie ma liczb ułamkowych we współrzędnych (kody 10–39) i są tylko wartości całkowite
    for (const e of encje(bajty)) {
      for (const [kod, w] of e.g) {
        if (kod >= 10 && kod <= 39 && e.rodzaj !== 'LTYPE') expect(w).toMatch(/^-?\d+$/);
      }
    }
  });

  it('dom-pietrowy: ściany K0 i K1 oraz otwory osobno, bez zmieszania kondygnacji', () => {
    const bajty = zbudujDxf(wzorzec('dom-pietrowy-pokoje-schody'));
    const k0 = punktyWarstwy(bajty, 'OTWORY_K0').map((p) => p.join(','));
    const k1 = punktyWarstwy(bajty, 'OTWORY_K1').map((p) => p.join(','));
    // drzwi wejściowe 5000+1000..2000 y=10000 (parter), okno hol-południe 6500..8300 (piętro)
    expect(k0).toContain('6000,10000');
    expect(k0).not.toContain('6500,10000');
    expect(k1).toContain('6500,10000');
  });

  it('opcje: kondygnacje i warstwy ograniczają wynik', () => {
    const p = wzorzec('dom-pietrowy-pokoje-schody');
    const tylkoPietro = nazwyWarstw(zbudujDxf(p, { kondygnacje: [1] }));
    expect(tylkoPietro).toContain('SCIANY_K1');
    expect(tylkoPietro).not.toContain('SCIANY_K0');
    expect(tylkoPietro).not.toContain('OTWORY_K0');
    const bezMebli = nazwyWarstw(zbudujDxf(p, { warstwy: ['DZIALKA', 'OTWORY'] })).sort();
    expect(bezMebli).toEqual(['DZIALKA', 'OPISY', 'OTWORY_K0', 'OTWORY_K1']);
    expect(WARSTWY_DXF).toHaveLength(7);
  });
});

describe('doDxf, meble, nazwa pliku', () => {
  it('doDxf zaokrągla do całych mm, nie odbija osi y i nie daje -0', () => {
    expect(doDxf([1234.4, -5678.6])).toEqual([1234, -5679]);
    expect(Object.is(doDxf([-0.2, 0.2])[0], -0)).toBe(false);
  });

  it('meble: obrys i przód na MEBLE_K<n> tylko przy podanych meblach', () => {
    const dom = maly.objects.find((o) => o.type === 'house') as Dom;
    const mebel = {
      obrys: [
        [3000, 1500],
        [4000, 1500],
        [4000, 2000],
        [3000, 2000],
      ],
      front: [
        [3000, 1500],
        [4000, 1500],
      ],
    };
    const meble: MebleDxf = (d) =>
      d.id === dom.id ? ([mebel] as unknown as readonly MebelWidoku[]) : [];
    expect(nazwyWarstw(zbudujDxf(maly))).not.toContain('MEBLE_K0');
    const z = zbudujDxf(maly, { meble });
    expect(nazwyWarstw(z)).toContain('MEBLE_K0');
    expect(punktyWarstwy(z, 'MEBLE_K0')).toContainEqual([4000, 2000]);
  });

  it('nazwaPlikuDxf: numer działki albo „projekt”', () => {
    expect(nazwaPlikuDxf({ ...maly, site: { ...maly.site, parcelId: '12/3 AB' } })).toBe(
      'dzialka-12_3_AB.dxf',
    );
    expect(nazwaPlikuDxf(maly)).toBe('dzialka-projekt.dxf');
  });
});

describe('wydajność', () => {
  it('1000 obiektów < 100 ms (obiektów, nie encji)', () => {
    const baza = maly.objects.find((o) => o.type === 'garage') as Obiekt;
    const objects: Obiekt[] = Array.from({ length: 1000 }, (_, i) => ({
      ...baza,
      id: `garaz-${i}`,
      pos: [(i % 40) * 1000, Math.floor(i / 40) * 1000],
      size: [800, 800],
    })) as Obiekt[];
    const projekt: Projekt = { ...maly, objects };
    let rozmiar = 0;
    // Margines pod pokryciem jest wąski (ok. 65-90 ms z 100), więc więcej rozgrzewek i przebiegów.
    const ms = najlepszyCzasMs(
      () => {
        rozmiar = zbudujDxf(projekt).length;
      },
      { rozgrzewka: 3, powtorzenia: 15 },
    );
    expect(rozmiar).toBeGreaterThan(100_000);
    expect(ms).toBeLessThan(100);
  });
});
