import ClipperLib from 'clipper-lib';
import type { Punkt } from './odcinki';
import { pole, polozeniePunktu, type Wielokat } from './wielokat';

/**
 * Strefy odległości (ADR-010): „pas X m przy granicy”, „obszar co najmniej X m od granicy”,
 * „otoczenie obiektu”. Matematycznie to erozja i dylatacja wielokąta kołem o promieniu X —
 * liczone biblioteką Clipper (algorytm na liczbach całkowitych, ClipperOffset z zaokrąglonymi
 * narożnikami). Współrzędne skalujemy z mm do µm.
 *
 * Odcinki proste są dokładne (do 1 µm); łuki przybliżamy z tolerancją TOLERANCJA_LUKU.
 * Strefy służą do rysowania i podpowiedzi; o zgodności z przepisami decydują reguły na
 * dokładnych odległościach (ADR-009).
 */

/** Obszar: lista wielokątów, każdy jako [obrys, ...otwory]. */
export type Obszar = Wielokat[][];

/** Największe odchylenie łuku strefy od prawdziwego okręgu, w mm. */
export const TOLERANCJA_LUKU = 0.05;

const SKALA = 1000; // mm → µm

/**
 * Clipper zaokrągla liczbę kroków łuku, więc ostatnia cięciwa może objąć do 1,5 kroku,
 * a ugięcie rośnie z kwadratem kąta — odchylenie sięga 1,5² = 2,25 × zadanej tolerancji.
 * Przekazujemy więc tolerancję podzieloną przez 2,25, żeby dotrzymać TOLERANCJA_LUKU.
 */
const TOLERANCJA_DLA_CLIPPERA = (TOLERANCJA_LUKU / 2.25) * SKALA;

const doClippera = (w: Wielokat): ClipperLib.Path =>
  w.map(([x, y]) => ({ X: Math.round(x * SKALA), Y: Math.round(y * SKALA) }));

const zClippera = (sciezka: ClipperLib.Path): Wielokat =>
  sciezka.map(({ X, Y }): Punkt => [X / SKALA, Y / SKALA]);

function zDrzewa(drzewo: ClipperLib.PolyTree): Obszar {
  return ClipperLib.JS.PolyTreeToExPolygons(drzewo).map(({ outer, holes }) => [
    zClippera(outer),
    ...holes.map(zClippera),
  ]);
}

function przesuniecie(w: Wielokat): ClipperLib.ClipperOffset {
  const offset = new ClipperLib.ClipperOffset(2, TOLERANCJA_DLA_CLIPPERA);
  offset.AddPath(doClippera(w), ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
  return offset;
}

/** Odległość strefy musi być liczbą skończoną — NaN dałby po cichu „cała działka w strefie”. */
function sprawdzOdleglosc(d: number): void {
  if (!Number.isFinite(d)) throw new RangeError(`Niepoprawna odległość strefy: ${d}`);
}

/** Przesunięcie brzegu o `delta` mm: dodatnie — na zewnątrz, ujemne — do środka. */
function odsun(w: Wielokat, delta: number): Obszar {
  const drzewo = new ClipperLib.PolyTree();
  przesuniecie(w).Execute(drzewo, delta * SKALA);
  return zDrzewa(drzewo);
}

/** Część wielokąta w odległości ≥ d od brzegu (np. obszar, gdzie wolno stawiać ścianę z oknami). */
export function obszarOdsuniety(w: Wielokat, d: number): Obszar {
  sprawdzOdleglosc(d);
  return d <= 0 ? [[[...w]]] : odsun(w, -d);
}

/** Wielokąt wraz z otoczeniem do odległości d (np. strefa 15 m wokół szamba). */
export function otoczenie(w: Wielokat, d: number): Obszar {
  sprawdzOdleglosc(d);
  return d <= 0 ? [[[...w]]] : odsun(w, d);
}

/** Pas wewnątrz wielokąta w odległości ≤ d od jego brzegu (np. strefa 4 m przy granicy). */
export function pasPrzyBrzegu(w: Wielokat, d: number): Obszar {
  sprawdzOdleglosc(d);
  if (d <= 0) return [];
  const wnetrze: ClipperLib.Paths = [];
  przesuniecie(w).Execute(wnetrze, -d * SKALA);
  const clipper = new ClipperLib.Clipper();
  clipper.AddPath(doClippera(w), ClipperLib.PolyType.ptSubject, true);
  clipper.AddPaths(wnetrze, ClipperLib.PolyType.ptClip, true);
  const drzewo = new ClipperLib.PolyTree();
  clipper.Execute(
    ClipperLib.ClipType.ctDifference,
    drzewo,
    ClipperLib.PolyFillType.pftNonZero,
    ClipperLib.PolyFillType.pftNonZero,
  );
  return zDrzewa(drzewo);
}

export function poleObszaru(o: Obszar): number {
  return o.reduce(
    (suma, [obrys, ...otwory]) =>
      suma + (obrys ? pole(obrys) : 0) - otwory.reduce((s, otwor) => s + pole(otwor), 0),
    0,
  );
}

/** Czy punkt należy do obszaru (brzeg też się liczy) — wewnątrz obrysu i poza otworami. */
export function czyWObszarze(p: Punkt, o: Obszar): boolean {
  return o.some(
    ([obrys, ...otwory]) =>
      obrys !== undefined &&
      polozeniePunktu(p, obrys) !== 'na-zewnatrz' &&
      otwory.every((otwor) => polozeniePunktu(p, otwor) !== 'wewnatrz'),
  );
}
