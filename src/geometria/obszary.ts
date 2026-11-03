import ClipperLib from 'clipper-lib';
import type { Punkt } from './odcinki';
import type { Obszar } from './strefy';
import { poleZeZnakiem, type Wielokat } from './wielokat';

/**
 * Operacje na obszarach w pełnych mm (ADR-039): różnica i przecięcie wielokątów, odsunięcie do wnętrza
 * z ostrymi narożami. Clipper liczy na liczbach całkowitych, więc współrzędne wejściowe
 * zaokrąglamy do mm (błąd ≤ 0,5 mm na współrzędną), a wynik jest całkowity. Dla boków
 * równoległych do osi wynik jest dokładny; dla boków ukośnych narożniki wyniku są zaokrąglone
 * do mm.
 */

/** Przecinające się boki pod kątem ostrzejszym niż ten są ścinane (limit ostrego narożnika Clippera). */
const LIMIT_OSTREGO_NAROZA = 20;

/** Ścieżka Clippera o obiegu przeciwnym do ruchu wskazówek zegara (spójny obieg dla reguły niezerowej). */
function doClippera(w: Wielokat): ClipperLib.Path {
  const sciezka = w.map(([x, y]) => ({ X: Math.round(x), Y: Math.round(y) }));
  return poleZeZnakiem(sciezka.map(({ X, Y }): Punkt => [X, Y])) < 0 ? sciezka.reverse() : sciezka;
}

const zClippera = (sciezka: ClipperLib.Path): Wielokat =>
  sciezka.map(({ X, Y }): Punkt => [X + 0, Y + 0]);

function zDrzewa(drzewo: ClipperLib.PolyTree): Obszar {
  return ClipperLib.JS.PolyTreeToExPolygons(drzewo).map(({ outer, holes }) => [
    zClippera(outer),
    ...holes.map(zClippera),
  ]);
}

/**
 * Wielokąt `w` bez sumy wielokątów `odejmowane` (np. dom bez pasów ścian działowych). Wynik:
 * rozłączne obszary, każdy jako [obrys, ...otwory]; pole wyniku ≤ pole `w`.
 */
export function roznicaWielokatow(w: Wielokat, odejmowane: readonly Wielokat[]): Obszar {
  const clipper = new ClipperLib.Clipper();
  clipper.AddPath(doClippera(w), ClipperLib.PolyType.ptSubject, true);
  clipper.AddPaths(odejmowane.map(doClippera), ClipperLib.PolyType.ptClip, true);
  const drzewo = new ClipperLib.PolyTree();
  clipper.Execute(
    ClipperLib.ClipType.ctDifference,
    drzewo,
    ClipperLib.PolyFillType.pftNonZero,
    ClipperLib.PolyFillType.pftNonZero,
  );
  return zDrzewa(drzewo);
}

/**
 * Wielokąt odsunięty do wnętrza o `d` mm (d ≥ 0) z ostrymi narożami. Wąskie skrzydła
 * (węższe niż 2d) znikają albo rozpadają się na osobne obszary — stąd wynik jako `Obszar`.
 */
export function odsunDoWnetrza(w: Wielokat, d: number): Obszar {
  if (!Number.isFinite(d) || d < 0) throw new RangeError(`Niepoprawne odsunięcie: ${d}`);
  const offset = new ClipperLib.ClipperOffset(LIMIT_OSTREGO_NAROZA, 0.25);
  offset.AddPath(doClippera(w), ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
  const drzewo = new ClipperLib.PolyTree();
  offset.Execute(drzewo, -Math.round(d));
  return zDrzewa(drzewo);
}

/**
 * Przecięcie dwóch wielokątów prostych (współrzędne zaokrąglane do mm, wynik w mm całkowitych):
 * obrysy zewnętrzne części wspólnej, każda część osobno, bez otworów (część wspólna dwóch wielokątów
 * prostych ich nie ma). Wynik jest „czysty” (bez nacięć i podwójnych krawędzi); styk po krawędzi
 * albo w punkcie nie daje części.
 */
export function przecieciaWielokatow(a: Wielokat, b: Wielokat): Wielokat[] {
  const clipper = new ClipperLib.Clipper();
  clipper.AddPath(doClippera(a), ClipperLib.PolyType.ptSubject, true);
  clipper.AddPath(doClippera(b), ClipperLib.PolyType.ptClip, true);
  const drzewo = new ClipperLib.PolyTree();
  clipper.Execute(
    ClipperLib.ClipType.ctIntersection,
    drzewo,
    ClipperLib.PolyFillType.pftNonZero,
    ClipperLib.PolyFillType.pftNonZero,
  );
  return ClipperLib.JS.PolyTreeToExPolygons(drzewo).map(({ outer }) => zClippera(outer));
}
