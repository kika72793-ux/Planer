import ClipperLib from 'clipper-lib';
import { ShapeUtils } from 'three';
import type { Punkt } from '@/geometria/odcinki';
import { EPS } from './siatka';

/**
 * Pomocnicze operacje na wielokątach w rzucie (mm) dla modeli 3D. Z Three.js tylko
 * `ShapeUtils` (triangulacja earcut); reszta to zwykła geometria płaska.
 */

type PunktShape = Parameters<typeof ShapeUtils.triangulateShape>[0][number];

/** Punkt w postaci, jakiej wymaga `ShapeUtils` (x, y i `equals`) — bez importu klas Three.js. */
function dlaShape([x, y]: Punkt): PunktShape {
  const p = {
    x,
    y,
    equals: (q: { x: number; y: number }) => q.x === x && q.y === y,
  };
  return p as unknown as PunktShape;
}

/** Bez powtórzonego punktu końcowego (jak `ShapeUtils`, ale bez zmiany indeksów). */
function bezPowtorzonegoKonca(w: readonly Punkt[]): Punkt[] {
  const ostatni = w[w.length - 1];
  const pierwszy = w[0];
  const powtorzony =
    w.length > 2 && ostatni && pierwszy && ostatni[0] === pierwszy[0] && ostatni[1] === pierwszy[1];
  return powtorzony ? w.slice(0, -1) : [...w];
}

export interface Triangulacja {
  /** Kontur, potem kolejne dziury — do tej listy odnoszą się indeksy. */
  punkty: Punkt[];
  trojkaty: [number, number, number][];
}

/** Triangulacja wielokąta z dziurami (earcut). Dziury nie mogą dotykać konturu. */
export function triangulacja(
  kontur: readonly Punkt[],
  dziury: readonly (readonly Punkt[])[] = [],
): Triangulacja {
  const k = bezPowtorzonegoKonca(kontur);
  const d = dziury.map(bezPowtorzonegoKonca);
  const ind = ShapeUtils.triangulateShape(
    k.map(dlaShape),
    d.map((h) => h.map(dlaShape)),
  );
  return {
    punkty: [...k, ...d.flat()],
    trojkaty: ind.map(([a, b, c]) => [a as number, b as number, c as number]),
  };
}

/**
 * Sutherland–Hodgman: część wielokąta `podmiot` leżąca w wypukłym wielokącie `klip`
 * (obieg przeciwny do ruchu wskazówek zegara). Wynik może być pusty.
 */
export function przytnijDoWypuklego(podmiot: readonly Punkt[], klip: readonly Punkt[]): Punkt[] {
  let wynik: Punkt[] = [...podmiot];
  for (let i = 0; i < klip.length && wynik.length > 0; i++) {
    const a = klip[i] as Punkt;
    const b = klip[(i + 1) % klip.length] as Punkt;
    const strona = (p: Punkt) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const wejscie = wynik;
    wynik = [];
    wejscie.forEach((p, j) => {
      const q = wejscie[(j + 1) % wejscie.length] as Punkt;
      const sp = strona(p);
      const sq = strona(q);
      if (sp >= -EPS) wynik.push(p);
      if ((sp > EPS && sq < -EPS) || (sp < -EPS && sq > EPS)) {
        const t = sp / (sp - sq);
        wynik.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    });
  }
  return wynik;
}

/**
 * Odległości od `a` (mm) punktów, w których odcinek ab przecina boki wielokątów —
 * tylko wewnątrz odcinka (bez końców) i tylko przecięcia poprzeczne (boki równoległe
 * pomijamy).
 */
export function przeciecia(a: Punkt, b: Punkt, wielokaty: readonly (readonly Punkt[])[]): number[] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dlugosc = Math.hypot(dx, dy);
  const wynik: number[] = [];
  for (const w of wielokaty) {
    w.forEach((c, i) => {
      const d = w[(i + 1) % w.length] as Punkt;
      const ex = d[0] - c[0];
      const ey = d[1] - c[1];
      const mianownik = dx * ey - dy * ex;
      if (Math.abs(mianownik) < 1e-9 * dlugosc * Math.hypot(ex, ey)) return;
      const t = ((c[0] - a[0]) * ey - (c[1] - a[1]) * ex) / mianownik;
      const r = ((c[0] - a[0]) * dy - (c[1] - a[1]) * dx) / mianownik;
      const odleglosc = t * dlugosc;
      if (r < -1e-9 || r > 1 + 1e-9) return;
      if (odleglosc > EPS && odleglosc < dlugosc - EPS) wynik.push(odleglosc);
    });
  }
  return wynik.sort((p, q) => p - q);
}

/** Posortowana lista bez powtórzeń (z tolerancją `EPS`). */
export function zjednocLiczby(liczby: readonly number[]): number[] {
  const wynik: number[] = [];
  for (const x of [...liczby].sort((p, q) => p - q)) {
    const ostatni = wynik[wynik.length - 1];
    if (ostatni === undefined || x - ostatni > EPS) wynik.push(x);
  }
  return wynik;
}

/**
 * Przecięcie dwóch wielokątów prostych (mm całkowite, Clipper): obrysy zewnętrzne części wspólnej (każda
 * część osobno, bez otworów — część wspólna dwóch wielokątów prostych ich nie ma). Wynik jest „czysty”
 * (bez nacięć i podwójnych krawędzi). Brakuje tego w `src/geometria` — do przeniesienia przez
 * `inzynier-geometrii`.
 */
export function przecieciaWielokatow(a: readonly Punkt[], b: readonly Punkt[]): Punkt[][] {
  const sciezka = (w: readonly Punkt[]): ClipperLib.Path => {
    const s = w.map(([x, y]) => ({ X: Math.round(x), Y: Math.round(y) }));
    const pole = s.reduce((suma, p, i) => {
      const q = s[(i + 1) % s.length] as { X: number; Y: number };
      return suma + p.X * q.Y - q.X * p.Y;
    }, 0);
    return pole < 0 ? s.reverse() : s;
  };
  const clipper = new ClipperLib.Clipper();
  clipper.AddPath(sciezka(a), ClipperLib.PolyType.ptSubject, true);
  clipper.AddPath(sciezka(b), ClipperLib.PolyType.ptClip, true);
  const drzewo = new ClipperLib.PolyTree();
  clipper.Execute(
    ClipperLib.ClipType.ctIntersection,
    drzewo,
    ClipperLib.PolyFillType.pftNonZero,
    ClipperLib.PolyFillType.pftNonZero,
  );
  return ClipperLib.JS.PolyTreeToExPolygons(drzewo).map(({ outer }) =>
    outer.map(({ X, Y }): Punkt => [X + 0, Y + 0]),
  );
}
