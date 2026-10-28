import { katyWewnetrzne, orientacja } from '@/geometria/wielokat';
import type { Punkt } from '@/geometria/odcinki';
import type { Mm, SetneStopnia } from '@/wspolne/jednostki';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import type { Dzialka, Operacja } from './schemat';

/**
 * Operacje edycji granicy z panelu (ADR-011). Każda zmienia jeden wierzchołek, więc
 * cofnięcie przywraca dokładnie poprzedni kształt:
 * - długość boku i → przesuwa wierzchołek i+1 wzdłuż kierunku boku;
 * - kąt wewnętrzny w wierzchołku i → obraca bok i (do wierzchołka i+1) wokół wierzchołka i,
 *   z zachowaniem jego długości;
 * - wstawienie wierzchołka w środku boku, usunięcie wierzchołka.
 * Nowe współrzędne zaokrąglamy do 1 mm — dla boków ukośnych długość może więc różnić się od
 * wpisanej o ułamek milimetra. Poprawność kształtu (np. brak samoprzecięć) sprawdza operacja.
 */

const nastepny = (n: number, i: number) => (i + 1) % n;
/** Zaokrąglenie do całkowitych mm (bez ujemnego zera). */
const doMm = ([x, y]: Punkt): [number, number] => [Math.round(x) + 0, Math.round(y) + 0];

export function operacjaDlugosciBoku(dzialka: Dzialka, bok: number, dlugosc: Mm): Wynik<Operacja> {
  const g = dzialka.boundary;
  const a = g[bok];
  const b = g[nastepny(g.length, bok)];
  if (!a || !b) return porazka(`Działka nie ma boku ${bok + 1}`);
  if (dlugosc <= 0) return porazka('Długość boku musi być dodatnia');
  const obecna = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const skala = dlugosc / obecna;
  return sukces({
    type: 'setVertex',
    index: nastepny(g.length, bok),
    point: doMm([a[0] + (b[0] - a[0]) * skala, a[1] + (b[1] - a[1]) * skala]),
  });
}

export function operacjaKataWierzcholka(
  dzialka: Dzialka,
  wierzcholek: number,
  kat: SetneStopnia,
): Wynik<Operacja> {
  const g = dzialka.boundary;
  const n = g.length;
  const v = g[wierzcholek];
  const nast = g[nastepny(n, wierzcholek)];
  if (!v || !nast) return porazka(`Działka nie ma wierzchołka ${wierzcholek + 1}`);
  if (kat <= 0 || kat >= 36_000) return porazka('Kąt musi być większy od 0° i mniejszy od 360°');
  const obecny = katyWewnetrzne(g)[wierzcholek] ?? 0;
  // Kąt wewnętrzny mierzymy od boku „do następnego” do boku „do poprzedniego” po stronie
  // wnętrza; zwiększenie kąta obraca bok do następnego od wnętrza — w kierunku zgodnym
  // z ruchem wskazówek zegara dla obiegu przeciwnego (i odwrotnie).
  const znak = orientacja(g) === 'zgodnie' ? 1 : -1;
  const obrot = (znak * (kat / 100 - obecny) * Math.PI) / 180;
  const dx = nast[0] - v[0];
  const dy = nast[1] - v[1];
  const cos = Math.cos(obrot);
  const sin = Math.sin(obrot);
  return sukces({
    type: 'setVertex',
    index: nastepny(n, wierzcholek),
    point: doMm([v[0] + dx * cos - dy * sin, v[1] + dx * sin + dy * cos]),
  });
}

/** Wstawia wierzchołek w środku boku (zaokrąglony do 1 mm). */
export function operacjaWstawWierzcholek(dzialka: Dzialka, bok: number): Wynik<Operacja> {
  const g = dzialka.boundary;
  const a = g[bok];
  const b = g[nastepny(g.length, bok)];
  if (!a || !b) return porazka(`Działka nie ma boku ${bok + 1}`);
  return sukces({
    type: 'insertVertex',
    index: bok + 1,
    point: [Math.round((a[0] + b[0]) / 2), Math.round((a[1] + b[1]) / 2)],
  });
}

export function operacjaUsunWierzcholek(dzialka: Dzialka, wierzcholek: number): Wynik<Operacja> {
  if (dzialka.boundary.length <= 3) return porazka('Granica musi mieć co najmniej 3 wierzchołki');
  if (!dzialka.boundary[wierzcholek])
    return porazka(`Działka nie ma wierzchołka ${wierzcholek + 1}`);
  return sukces({ type: 'removeVertex', index: wierzcholek });
}
