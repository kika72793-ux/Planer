import type { Punkt } from '@/geometria/odcinki';
import { naUkladLokalny } from '@/geometria/ukladLokalny';
import { boki, cosSin, liniaWewnetrzna, orientacja, type Wielokat } from '@/geometria/wielokat';
import { kondygnacjaSciany } from '@/projekt/kondygnacje';
import { normalizujKat, obrysMebla, srodekMebla } from '@/projekt/meble';
import { obrysLokalny } from '@/projekt/obrys';
import type { Mebel, Projekt } from '@/projekt/schemat';
import { pasyLamanej } from './pomieszczenia';

/**
 * Przyciąganie mebla do ścian i sąsiednich mebli (E15-02b, ADR-040). Czyste, bez stanu: widok
 * wywołuje je przy przeciąganiu (wyłączane klawiszem, jak przyciąganie 2D) i zapisuje wynik
 * jedną operacją `setFurniture`. Wynik zaokrąglony do mm i setnych stopnia — styk ±1 mm.
 *
 * 1. Tył do lica ściany zewnętrznej (lico wewnętrzne) albo działowej, gdy środek mebla jest
 *    w odległości `tył − lico` ≤ tolerancja; mebel obraca się tyłem do ściany (`rot` = kierunek
 *    ściany), a położenie wzdłuż ściany zostaje.
 * 2. Bok do ściany prostopadłej (narożnik) albo do boku sąsiedniego mebla (ciąg kuchenny):
 *    przesunięcie wzdłuż szerokości mebla, tylko dla boków równoległych (≤ 0,5°) i nachodzących
 *    na siebie wzdłuż głębokości. Drugi etap nie obraca mebla.
 * Ściany innej kondygnacji i meble innej kondygnacji nie biorą udziału. Drzwi i okna nie
 * przerywają ściany (plan tego nie wymaga).
 */

/** Dokładność uznawania mebla za już przyciągniętego (mm) — nie ruszamy go ponownie (idempotencja). */
const STYK_MM = 1;
/** Boki uznajemy za równoległe, gdy sinus kąta ≤ tej wartości (≈ 0,5°). */
const SIN_ROWNOLEGLOSCI = 0.0087;
/** Najmniejsze nakładanie się zakresów, by ściana/bok liczyły się jako sąsiad (mm). */
const MIN_ZAKRES_MM = 1;

export interface KontekstPrzyciagania {
  projekt: Projekt;
  domId: string;
  floorId: string;
}

export type CelPrzyciagania =
  { rodzaj: 'sciana' } | { rodzaj: 'dzialowa'; id: string } | { rodzaj: 'mebel'; id: string };

export interface WynikPrzyciagania {
  pos: [number, number];
  rot: number;
  /** Cele, do których mebel jest przyciągnięty (pusta lista — bez zmian). */
  do: CelPrzyciagania[];
}

type Kandydat = Pick<Mebel, 'id' | 'pos' | 'rot' | 'size'>;

interface Odcinek {
  p: Punkt;
  q: Punkt;
  /** Jednostkowa normalna skierowana tam, gdzie wolno stawiać meble. */
  n: Punkt;
  cel: CelPrzyciagania;
}

const dot = (a: Punkt, b: Punkt) => a[0] * b[0] + a[1] * b[1];
const cross = (a: Punkt, b: Punkt) => a[0] * b[1] - a[1] * b[0];

/** Odcinki wielokąta z normalną na zewnątrz (`naZewnatrz`) albo do wnętrza wielokąta. */
function odcinkiWielokata(w: Wielokat, naZewnatrz: boolean, cel: CelPrzyciagania): Odcinek[] {
  const ccw = orientacja(w) !== 'zgodnie';
  const wynik: Odcinek[] = [];
  for (const [p, q] of boki(w)) {
    const dl = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (dl === 0) continue;
    // Dla obiegu przeciwnego do zegara wnętrze jest po lewej: normalna „do wnętrza” = (−dy, dx).
    const wewn: Punkt = [-(q[1] - p[1]) / dl, (q[0] - p[0]) / dl];
    const znak = naZewnatrz === ccw ? -1 : 1;
    wynik.push({ p, q, n: [wewn[0] * znak + 0, wewn[1] * znak + 0], cel });
  }
  return wynik;
}

/** Zakres rzutu odcinka na oś (jednostkową) `os` względem punktu `o`: [min, max]. */
function zakres(s: Odcinek, o: Punkt, os: Punkt): [number, number] {
  const a = dot([s.p[0] - o[0], s.p[1] - o[1]], os);
  const b = dot([s.q[0] - o[0], s.q[1] - o[1]], os);
  return [Math.min(a, b), Math.max(a, b)];
}

/** Długość nakładania się zakresu odcinka (na osi) na przedział [-pol, pol] wokół środka. */
function nakladanie(s: Odcinek, srodek: Punkt, os: Punkt, pol: number): number {
  const [a, b] = zakres(s, srodek, os);
  return Math.min(b, pol) - Math.max(a, -pol);
}

/**
 * Przyciąga `kandydat` (np. mebel w trakcie przeciągania) w obrębie `tolerancjaMm`. Brak domu,
 * kondygnacji albo celu w zasięgu → `pos`/`rot` bez zmian i pusta lista `do`.
 */
export function przyciagnijMebel(
  kontekst: KontekstPrzyciagania,
  kandydat: Kandydat,
  tolerancjaMm: number,
): WynikPrzyciagania {
  const bez: WynikPrzyciagania = {
    pos: [kandydat.pos[0], kandydat.pos[1]],
    rot: kandydat.rot,
    do: [],
  };
  const { projekt, domId, floorId } = kontekst;
  const dom = projekt.objects.find((o) => o.id === domId);
  if (dom?.type !== 'house') return bez;
  const kondygnacja = dom.floors.find((f) => f.id === floorId);
  if (!kondygnacja) return bez;

  // Ściany: lico wewnętrzne obrysu i pasy ścian działowych tej kondygnacji.
  const sciany: Odcinek[] = [];
  const wnetrze = liniaWewnetrzna(obrysLokalny(dom), dom.wallThickness);
  if (wnetrze) sciany.push(...odcinkiWielokata(wnetrze, false, { rodzaj: 'sciana' }));
  for (const o of projekt.objects) {
    if (o.type !== 'partition' || kondygnacjaSciany(o, projekt.objects) !== floorId) continue;
    const pasy = pasyLamanej(
      o.points.map((q) => naUkladLokalny(q, dom.pos, dom.rot)),
      o.thickness,
    );
    for (const pas of pasy)
      sciany.push(...odcinkiWielokata(pas, true, { rodzaj: 'dzialowa', id: o.id }));
  }

  const [w, d] = [kandydat.size[0], kandydat.size[1]];
  let rot = kandydat.rot;
  let srodek = srodekMebla(kandydat);
  const cele: CelPrzyciagania[] = [];

  // Etap 1: tył do lica ściany.
  let najlepszy: { s: Odcinek; dist: number } | undefined;
  for (const s of sciany) {
    const dist = dot([srodek[0] - s.p[0], srodek[1] - s.p[1]], s.n) - d / 2;
    if (Math.abs(dist) > tolerancjaMm) continue;
    const wzdluz: Punkt = [-s.n[1], s.n[0]];
    if (nakladanie(s, srodek, wzdluz, w / 2) <= MIN_ZAKRES_MM) continue;
    if (!najlepszy || Math.abs(dist) < Math.abs(najlepszy.dist)) najlepszy = { s, dist };
  }
  if (najlepszy) {
    const { s, dist } = najlepszy;
    const cel = normalizujKat((Math.atan2(-s.n[0], s.n[1]) * 18000) / Math.PI);
    if (cel !== rot || Math.abs(dist) > STYK_MM) {
      rot = cel;
      const [, front] = osie(rot);
      srodek = [srodek[0] - front[0] * dist, srodek[1] - front[1] * dist];
    }
    cele.push(najlepszy.s.cel);
  }

  // Etap 2: bok do prostopadłej ściany albo sąsiedniego mebla.
  const [u, v] = osie(rot);
  const sasiedzi: Odcinek[] = [];
  const zasieg = tolerancjaMm + Math.max(w, d);
  for (const m of kondygnacja.furniture) {
    if (m.id === kandydat.id) continue;
    const c = srodekMebla(m);
    if (Math.hypot(c[0] - srodek[0], c[1] - srodek[1]) > zasieg + Math.max(m.size[0], m.size[1]))
      continue;
    sasiedzi.push(...odcinkiWielokata(obrysMebla(m), true, { rodzaj: 'mebel', id: m.id }));
  }
  let bok: { przesuniecie: number; cel: CelPrzyciagania } | undefined;
  for (const s of [...sciany, ...sasiedzi]) {
    if (Math.abs(cross(s.n, u)) > SIN_ROWNOLEGLOSCI) continue;
    if (nakladanie(s, srodek, v, d / 2) <= MIN_ZAKRES_MM) continue;
    // Normalna odcinka zwrócona do mebla: n = −u → odcinek po prawej, n = +u → po lewej.
    const prawa = dot(s.n, u) < 0;
    const polozenie = dot([s.p[0] - srodek[0], s.p[1] - srodek[1]], u);
    const przerwa = prawa ? polozenie - w / 2 : -(polozenie + w / 2);
    if (Math.abs(przerwa) > tolerancjaMm) continue;
    const przesuniecie = prawa ? przerwa : -przerwa;
    if (!bok || Math.abs(przesuniecie) < Math.abs(bok.przesuniecie))
      bok = { przesuniecie, cel: s.cel };
  }
  if (bok) {
    if (Math.abs(bok.przesuniecie) > STYK_MM) {
      srodek = [srodek[0] + u[0] * bok.przesuniecie, srodek[1] + u[1] * bok.przesuniecie];
    }
    cele.push(bok.cel);
  }

  if (cele.length === 0) return bez;
  // Narożnik lokalny (0, 0): środek − połowa szerokości wzdłuż u − połowa głębokości wzdłuż v.
  const x = bez.pos[0];
  const y = bez.pos[1];
  const ruszono =
    rot !== kandydat.rot ||
    srodek[0] !== srodekMebla(kandydat)[0] ||
    srodek[1] !== srodekMebla(kandydat)[1];
  const pos: [number, number] = ruszono
    ? [
        Math.round(srodek[0] - (u[0] * w) / 2 - (v[0] * d) / 2) + 0,
        Math.round(srodek[1] - (u[1] * w) / 2 - (v[1] * d) / 2) + 0,
      ]
    : [x, y];
  return { pos, rot, do: cele };
}

/** Osie mebla: [szerokość u, głębokość/przód v] w układzie lokalnym domu. */
function osie(rot: number): [Punkt, Punkt] {
  const [cos, sin] = cosSin(rot);
  return [
    [cos, sin],
    [-sin, cos],
  ];
}
