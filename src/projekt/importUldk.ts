import { odlegloscPunktOdcinek, type Punkt } from '@/geometria/odcinki';
import { zbieznoscPoludnikow1992 } from '@/geometria/uklad1992';
import { czyProsty, pole, poleZeZnakiem } from '@/geometria/wielokat';
import { MAKS_WSPOLRZEDNA, normalizujKat, type Mm } from '@/wspolne/jednostki';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';

/**
 * Import granicy działki z ULDK (E4-02, ADR-028): WKT w EPSG:2180 (metry) → operacja
 * `setParcel` z granicą w mm względem pierwszego narożnika.
 */

/**
 * Kolejność współrzędnych w WKT. ULDK (PostGIS) podaje je w kolejności GIS: najpierw wschód
 * (easting), potem północ — odwrotnie niż geodezyjne X = północ. Niezweryfikowane na żywo
 * (ADR-027), więc kolejność jest parametrem.
 */
export type KolejnoscOsi = 'wschod-polnoc' | 'polnoc-wschod';

/**
 * Wierzchołek odchylony od odcinka między sąsiednimi zachowanymi wierzchołkami o mniej niż
 * tyle mm usuwamy (punkt „współliniowy”). ULDK podaje współrzędne do 1 cm, więc punkt leżący
 * w terenie na prostej może od niej odstawać o ok. 7 mm (√2 · 5 mm) — 10 mm to pokrywa,
 * a jest wielokrotnie mniej niż dokładność punktów granicznych w ewidencji (0,1–0,3 m).
 * Zmiana pola ≤ 10 mm · długość boku / 2 (bok 100 m → 0,5 m²).
 */
export const TOLERANCJA_WSPOLLINIOWOSCI: Mm = 10;

/** Najwięcej wierzchołków przyjmowanych z WKT (ochrona przed kosztem upraszczania). */
export const MAKS_WIERZCHOLKOW_WKT = 5000;

export interface OperacjaImportuUldk {
  type: 'setParcel';
  boundary: [Mm, Mm][];
  parcelId: string;
  /** Pierwszy narożnik w EPSG:2180, mm: [wschód, północ] — osie lokalnego x i y. */
  origin2180: [Mm, Mm];
  north: number;
}

export interface ImportUldk {
  operacja: OperacjaImportuUldk;
  /** Pole granicy po przeliczeniu na mm (mm²). */
  poleMm2: number;
  /** Np. pominięte otwory; pusta lista — nic do zgłoszenia. */
  ostrzezenia: string[];
}

type Wezel = { wsp: number[] } | Wezel[];

const TOKEN = /\s*(\(|\)|,|[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?)/y;

/** Parsuje nawiasy WKT na drzewo list; liście to współrzędne (liczby oddzielone spacją). */
function parsujNawiasy(tekst: string): Wezel[] | null {
  const tokeny: string[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < tekst.length) {
    const start = TOKEN.lastIndex;
    const m = TOKEN.exec(tekst);
    if (!m) {
      if (/^\s*$/.test(tekst.slice(start))) break;
      return null;
    }
    tokeny.push(m[1] as string);
  }
  let i = 0;
  const lista = (): Wezel[] | null => {
    if (tokeny[i] !== '(') return null;
    i++;
    const elementy: Wezel[] = [];
    for (;;) {
      if (tokeny[i] === '(') {
        const pod = lista();
        if (!pod) return null;
        elementy.push(pod);
      } else {
        const wsp: number[] = [];
        while (i < tokeny.length && tokeny[i] !== ',' && tokeny[i] !== ')') {
          if (tokeny[i] === '(') return null;
          wsp.push(Number(tokeny[i]));
          i++;
        }
        if (wsp.length === 0) return null;
        elementy.push({ wsp });
      }
      if (tokeny[i] === ',') i++;
      else if (tokeny[i] === ')') {
        i++;
        return elementy;
      } else return null;
    }
  };
  const wynik = lista();
  return wynik && i === tokeny.length ? wynik : null;
}

/** Pierścień: lista współrzędnych 2D. */
function pierscien(w: Wezel): number[][] | null {
  if (!Array.isArray(w)) return null;
  const punkty: number[][] = [];
  for (const p of w) {
    if (Array.isArray(p) || p.wsp.length !== 2) return null;
    punkty.push(p.wsp);
  }
  return punkty;
}

function wielokat(w: Wezel): number[][][] | null {
  if (!Array.isArray(w)) return null;
  const pierscienie: number[][][] = [];
  for (const r of w) {
    const p = pierscien(r);
    if (!p) return null;
    pierscienie.push(p);
  }
  return pierscienie;
}

/**
 * WKT `POLYGON` albo `MULTIPOLYGON` (opcjonalnie z przedrostkiem `SRID=2180;`) → lista
 * wielokątów, każdy jako lista pierścieni (pierwszy zewnętrzny). Tylko współrzędne 2D.
 */
export function parsujWktWielokatow(wkt: string): Wynik<number[][][][]> {
  const naglowek = /^\s*(?:SRID=(\d+)\s*;)?\s*(MULTIPOLYGON|POLYGON)\s*/i.exec(wkt);
  if (!naglowek) return porazka('Geometria działki nie jest wielokątem WKT (POLYGON)');
  if (naglowek[1] !== undefined && naglowek[1] !== '2180') {
    return porazka(`Geometria w układzie EPSG:${naglowek[1]} — oczekiwano EPSG:2180`);
  }
  const drzewo = parsujNawiasy(wkt.slice(naglowek[0].length));
  if (!drzewo) return porazka('Niepoprawny zapis WKT geometrii działki');
  const czesci = (naglowek[2] as string).toUpperCase() === 'POLYGON' ? [drzewo] : drzewo;
  const wynik: number[][][][] = [];
  for (const c of czesci) {
    const w = wielokat(c);
    if (!w) return porazka('Niepoprawny zapis WKT geometrii działki (oczekiwano x y)');
    wynik.push(w);
  }
  return sukces(wynik);
}

const rowne = (a: Punkt, b: Punkt) => a[0] === b[0] && a[1] === b[1];

/** Indeksy wierzchołków po usunięciu współliniowych (zachłannie od narożnika `start`). */
function uproscPierscien(p: readonly Punkt[], start: number, tol: number): number[] {
  const n = p.length;
  const pkt = (i: number) => p[i % n] as Punkt;
  const miesciSie = (a: number, b: number) => {
    for (let k = a + 1; k < b; k++) {
      if (odlegloscPunktOdcinek(pkt(k), pkt(a), pkt(b)) >= tol) return false;
    }
    return true;
  };
  const zachowane = [start];
  let a = start;
  while (a < start + n) {
    let b = a + 1;
    while (b + 1 <= start + n && miesciSie(a, b + 1)) b++;
    if (b < start + n) zachowane.push(b % n);
    a = b;
  }
  return zachowane;
}

/**
 * Granica działki z WKT ULDK → operacja `setParcel`:
 * - jeden wielokąt (MULTIPOLYGON z kilkoma częściami — błąd); otwory pomijamy z ostrzeżeniem;
 * - współrzędne w mm całkowitych (`Math.round`), lokalne x = wschód, y = północ siatki;
 * - bez powtórzonego punktu zamykającego i kolejnych duplikatów, bez punktów współliniowych;
 * - pierwszy narożnik pierścienia (pierwszy wierzchołek WKT, który nie jest współliniowy) to
 *   (0, 0) i `origin2180`; obieg przeciwny do ruchu wskazówek zegara;
 * - `north` = −zbieżność południków w pierwszym narożniku (setne stopnia, ADR-002).
 * Wynik musi być wielokątem prostym; resztę sprawdza walidacja w `zastosuj`.
 */
export function importujGraniceUldk(
  wkt: string,
  parcelId: string,
  kolejnosc: KolejnoscOsi = 'wschod-polnoc',
): Wynik<ImportUldk> {
  if (parcelId.trim() === '') return porazka('Brak identyfikatora działki');
  const parsowanie = parsujWktWielokatow(wkt);
  if (!parsowanie.ok) return parsowanie;
  const czesci = parsowanie.wartosc;
  if (czesci.length !== 1) {
    return porazka(
      `Działka składa się z ${czesci.length} oddzielnych części — narysuj granicę ręcznie`,
    );
  }
  const [zewnetrzny = [], ...otwory] = czesci[0] as number[][][];
  if (zewnetrzny.length > MAKS_WIERZCHOLKOW_WKT + 1) {
    return porazka(`Granica ma ponad ${MAKS_WIERZCHOLKOW_WKT} wierzchołków`);
  }

  // Metry → mm całkowite w EPSG:2180, kolejność [wschód, północ].
  const bezwzgledne: Punkt[] = [];
  for (const [u = NaN, v = NaN] of zewnetrzny) {
    const [e, n] = kolejnosc === 'wschod-polnoc' ? [u, v] : [v, u];
    // `+ 0` zamienia −0 (zaokrąglenie małej wartości ujemnej) na 0 — dane projektu bez −0.
    const p: Punkt = [Math.round(e * 1000) + 0, Math.round(n * 1000) + 0];
    if (!Number.isSafeInteger(p[0]) || !Number.isSafeInteger(p[1])) {
      return porazka('Współrzędna granicy poza zakresem');
    }
    if (!rowne(p, bezwzgledne.at(-1) ?? [NaN, NaN])) bezwzgledne.push(p);
  }
  while (bezwzgledne.length > 1 && rowne(bezwzgledne[0] as Punkt, bezwzgledne.at(-1) as Punkt)) {
    bezwzgledne.pop();
  }
  // Dalej współrzędne względem pierwszego punktu WKT — małe liczby, dokładna arytmetyka.
  const [e0, n0] = bezwzgledne[0] ?? [0, 0];
  const zaDuza = porazka(`Działka większa niż ${MAKS_WSPOLRZEDNA / 1_000_000} km`);
  let wzgledne = bezwzgledne.map(([x, y]): Punkt => [x - e0, y - n0]);
  if (wzgledne.some((p) => p.some((w) => Math.abs(w) > MAKS_WSPOLRZEDNA))) return zaDuza;
  // Najpierw obieg przeciwny do zegara (pierwszy punkt zostaje), żeby upraszczanie i wybór
  // narożnika nie zależały od obiegu w WKT.
  if (poleZeZnakiem(wzgledne) < 0) wzgledne = [[0, 0], ...wzgledne.slice(1).reverse()];

  const n = wzgledne.length;
  const pkt = (i: number) => wzgledne[(i + n) % n] as Punkt;
  const tol = TOLERANCJA_WSPOLLINIOWOSCI;
  const start = wzgledne.findIndex(
    (p, i) => odlegloscPunktOdcinek(p, pkt(i - 1), pkt(i + 1)) >= tol,
  );
  if (n < 3 || start < 0) return porazka('Granica działki ma zerowe pole');

  const zachowane = uproscPierscien(wzgledne, start, tol).map((i) => wzgledne[i] as Punkt);
  const [ox, oy] = zachowane[0] as Punkt;
  // `+ 0`: odejmowanie może dać −0 (np. 0 − 0 po odbiciu obiegu) — dane projektu bez −0.
  const boundary = zachowane.map(([x, y]): [Mm, Mm] => [x - ox + 0, y - oy + 0]);
  if (boundary.some((p) => p.some((w) => Math.abs(w) > MAKS_WSPOLRZEDNA))) return zaDuza;
  if (boundary.length < 3 || !czyProsty(boundary)) {
    return porazka('Granica działki przecina się sama ze sobą albo ma zerowe pole');
  }
  const origin: [Mm, Mm] = [e0 + ox, n0 + oy];

  const gamma = zbieznoscPoludnikow1992(origin[0] / 1000, origin[1] / 1000);
  const ostrzezenia =
    otwory.length > 0
      ? [
          `Pominięto otwory w granicy działki (liczba: ${otwory.length}) — ` +
            'pole w ewidencji jest mniejsze niż pole granicy zewnętrznej',
        ]
      : [];
  return sukces({
    operacja: {
      type: 'setParcel',
      boundary,
      parcelId,
      origin2180: origin,
      north: normalizujKat(Math.round(-gamma * 100)),
    },
    poleMm2: pole(boundary),
    ostrzezenia,
  });
}
