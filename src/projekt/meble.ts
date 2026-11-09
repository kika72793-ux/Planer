import type { Punkt } from '@/geometria/odcinki';
import { cosSin, prostokat } from '@/geometria/wielokat';
import { PELNY_KAT } from '@/wspolne/jednostki';
import type { Dom, Mebel } from './schemat';
import { ukladDomu } from './sciany';

/**
 * Geometria mebla (ADR-040). Mebel leży w układzie lokalnym domu: `pos` — narożnik lokalny
 * (0, 0) mebla, oś x wzdłuż szerokości `size[0]`, oś y w głąb `size[1]` (przód = bok y =
 * głębokość), obrót `rot` wokół `pos` przeciwnie do ruchu wskazówek zegara (ADR-004).
 * `mirror` odbija bryłę względem osi x = szerokość / 2 — obrys prostokąta się nie zmienia,
 * zmienia się położenie punktów bryły (`punktMebla`).
 *
 * Rzuty są w mm bez zaokrąglania (obrót daje ułamki); zapisywane dane (`pos` po obrocie wokół
 * środka) — w całkowitych mm.
 */

type MebelDoGeometrii = Pick<Mebel, 'pos' | 'rot' | 'size'> & { mirror?: boolean | undefined };

/**
 * Punkt `[u, v]` układu mebla (u wzdłuż szerokości, v w głąb, przed odbiciem) w układzie
 * lokalnym domu; przy `mirror` u → szerokość − u.
 */
export function punktMebla(m: MebelDoGeometrii, [u, v]: Punkt): Punkt {
  const x = m.mirror ? m.size[0] - u : u;
  const [cos, sin] = cosSin(m.rot);
  return [m.pos[0] + x * cos - v * sin + 0, m.pos[1] + x * sin + v * cos + 0];
}

/**
 * Obrys (rzut) mebla w układzie lokalnym domu: narożniki (0,0), (w,0), (w,d), (0,d) mebla —
 * obieg przeciwny do ruchu wskazówek zegara. Odbicie nie zmienia obrysu.
 */
export function obrysMebla(m: MebelDoGeometrii): Punkt[] {
  return prostokat(m.pos, [m.size[0], m.size[1]], m.rot);
}

/** Środek rzutu mebla w układzie lokalnym domu (mm, bez zaokrąglenia). */
export function srodekMebla(m: MebelDoGeometrii): Punkt {
  return punktMebla({ ...m, mirror: false }, [m.size[0] / 2, m.size[1] / 2]);
}

/** Obrys mebla w układzie działki (dom przesunięty o `pos` i obrócony o `rot`). */
export function obrysMeblaNaDzialce(dom: Pick<Dom, 'pos' | 'rot'>, m: MebelDoGeometrii): Punkt[] {
  return obrysMebla(m).map(ukladDomu(dom).naDzialke);
}

/** Kąt w setnych stopnia sprowadzony do 0…35 999. */
export const normalizujKat = (kat: number): number =>
  (((Math.round(kat) % PELNY_KAT) + PELNY_KAT) % PELNY_KAT) + 0;

const polowkowa = (x: number): boolean => x - Math.floor(x) === 0.5;

/**
 * Mebel obrócony do kąta `rot` (setne stopnia, dowolna liczba całkowita — normalizowana) wokół
 * środka rzutu: nowe `pos` tak, żeby środek został na miejscu, zaokrąglone do mm.
 *
 * Dryf (ADR-040): przy obrotach o wielokrotność 90° z wymiarami obu parzystymi albo obu
 * nieparzystymi środek zostaje dokładnie. Gdy dokładnie jeden wymiar jest nieparzysty, środek
 * przeskakuje między siatką „x połówkowe” a „y połówkowe” o 0,5 mm na współrzędną (≤ 0,71 mm na
 * krok); remis rozstrzygamy stałą regułą (współrzędna połówkowa → w górę do całkowitej,
 * całkowita → o 0,5 w dół), więc położenie zależy tylko od kąta — 4 × 90° (i dowolny ciąg
 * obrotów o 90°/180° wracający do kąta startowego) wraca dokładnie do startu. Dla innych kątów
 * — najbliższy mm, dryf ≤ 0,71 mm na krok — świadomie.
 */
export function obrocWokolSrodka<T extends MebelDoGeometrii>(m: T, rot: number): T {
  const nowy = normalizujKat(rot);
  const srodek = srodekMebla(m);
  const [cos, sin] = cosSin(nowy);
  const [hw, hd] = [m.size[0] / 2, m.size[1] / 2];
  const odsuniecie: Punkt = [hw * cos - hd * sin, hw * sin + hd * cos];
  const wspolrzedna = (i: 0 | 1): number => {
    const c = srodek[i];
    const p = c - odsuniecie[i];
    if (!polowkowa(p)) return Math.round(p) + 0;
    const nowySrodek = polowkowa(c) ? c + 0.5 : c - 0.5;
    return Math.round(nowySrodek - odsuniecie[i]) + 0;
  };
  return { ...m, pos: [wspolrzedna(0), wspolrzedna(1)], rot: nowy };
}

/**
 * Wszystkie identyfikatory elementów domu — wspólna przestrzeń nazw (ADR-039, ADR-040):
 * otwory w ścianach, okna dachowe, schody, nadpisania pomieszczeń i meble.
 */
export function idElementowDomu(dom: Pick<Dom, 'walls' | 'roof' | 'floors'>): Set<string> {
  const id = new Set<string>();
  for (const s of dom.walls) for (const o of s.openings) id.add(o.id);
  for (const o of dom.roof.windows) id.add(o.id);
  for (const f of dom.floors) {
    for (const x of f.stairs) id.add(x.id);
    for (const x of f.rooms) id.add(x.id);
    for (const x of f.furniture) id.add(x.id);
  }
  return id;
}

/** Pierwsze wolne id mebla w domu: `mebel-1`, `mebel-2`… (omija wszystkie id elementów domu). */
export function noweIdMebla(dom: Pick<Dom, 'walls' | 'roof' | 'floors'>): string {
  const zajete = idElementowDomu(dom);
  let n = 1;
  while (zajete.has(`mebel-${n}`)) n++;
  return `mebel-${n}`;
}

/** Kondygnacja, na której stoi mebel o danym id, albo undefined. */
export function kondygnacjaMebla(
  dom: Pick<Dom, 'floors'>,
  mebelId: string,
): Dom['floors'][number] | undefined {
  return dom.floors.find((f) => f.furniture.some((m) => m.id === mebelId));
}
