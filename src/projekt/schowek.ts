import type { Punkt } from '@/geometria/odcinki';
import { obiektDomyslny } from './domyslne';
import { maPolozenie, type TypObiektu } from './obiekty';
import type { Obiekt, Operacja } from './schemat';

/**
 * Paleta, kopiowanie, wklejanie i zaznaczanie wielu (E2-09, ADR-019): nowe identyfikatory,
 * obiekt z palety w danym miejscu, wklejenie i usunięcie wielu obiektów jako jedna operacja.
 */

/** Przedrostek identyfikatora dla typu: „dom-1”, „garaz-2”. */
export const PRZEDROSTEK: Readonly<Record<TypObiektu, string>> = {
  house: 'dom',
  garage: 'garaz',
  outbuilding: 'gospodarczy',
  carport: 'wiata',
  gazebo: 'altana',
  terrace: 'taras',
  driveway: 'podjazd',
  parking: 'postoj',
  septic: 'szambo',
  well: 'studnia',
  tree: 'drzewo',
  shrub: 'krzew',
  fence: 'ogrodzenie',
  partition: 'sciana',
};

/** Pierwszy wolny identyfikator dla typu (z pominięciem `zajete`). */
export function noweIdObiektu(zajete: ReadonlySet<string>, typ: TypObiektu): string {
  let n = 1;
  while (zajete.has(`${PRZEDROSTEK[typ]}-${n}`)) n++;
  return `${PRZEDROSTEK[typ]}-${n}`;
}

/** Przesunięcie obiektu o (dx, dy) mm (położenie albo punkty ogrodzenia). */
export function przesunietyObiekt(o: Obiekt, [dx, dy]: [number, number]): Obiekt {
  if (maPolozenie(o)) return { ...o, pos: [o.pos[0] + dx, o.pos[1] + dy] };
  return { ...o, points: o.points.map(([x, y]): [number, number] => [x + dx, y + dy]) };
}

/**
 * Obiekt domyślny danego typu wyśrodkowany na punkcie (mm; zaokrąglenie do 10 cm — jak siatka
 * przeciągania). Ogrodzenie: odcinek domyślny ze środkiem w punkcie.
 */
export function obiektWPunkcie(typ: TypObiektu, id: string, srodek: Punkt): Obiekt {
  const o = obiektDomyslny(typ, id, [0, 0]);
  const wymiar: [number, number] = maPolozenie(o)
    ? [o.size[0], o.size[1]]
    : [(o.points.at(-1)?.[0] ?? 0) - (o.points[0]?.[0] ?? 0), 0];
  const doSiatki = (v: number) => Math.round(v / 100) * 100 + 0;
  return przesunietyObiekt(o, [
    doSiatki(srodek[0] - wymiar[0] / 2),
    doSiatki(srodek[1] - wymiar[1] / 2),
  ]);
}

/** Dodanie obiektu z palety wyśrodkowanego na punkcie; zwraca też jego id (do zaznaczenia). */
export function operacjaZPalety(
  obiekty: readonly Obiekt[],
  typ: TypObiektu,
  srodek: Punkt,
): { op: Operacja; id: string } {
  const id = noweIdObiektu(new Set(obiekty.map((o) => o.id)), typ);
  return { op: { type: 'addObject', object: obiektWPunkcie(typ, id, srodek) }, id };
}

/** Domyślne przesunięcie wklejonej kopii: 1 m w prawo i 1 m w dół (widać, że to kopia). */
export const PRZESUNIECIE_WKLEJENIA: [number, number] = [1000, -1000];

/**
 * Wklejenie kopii obiektów jako jedna operacja (`batch` z `addObject`): nowe identyfikatory
 * według typu, przesunięcie o `przesuniecie`. Zwraca id kopii (do zaznaczenia).
 */
export function operacjaWklej(
  kopiowane: readonly Obiekt[],
  istniejace: readonly Obiekt[],
  przesuniecie: [number, number] = PRZESUNIECIE_WKLEJENIA,
): { op: Operacja; ids: string[] } | null {
  if (kopiowane.length === 0) return null;
  const zajete = new Set(istniejace.map((o) => o.id));
  const ids: string[] = [];
  const ops = kopiowane.map((o): Operacja & { type: 'addObject' } => {
    const id = noweIdObiektu(zajete, o.type);
    zajete.add(id);
    ids.push(id);
    return {
      type: 'addObject',
      object: { ...przesunietyObiekt(structuredClone(o), przesuniecie), id },
    };
  });
  return { op: ops.length === 1 && ops[0] ? ops[0] : { type: 'batch', ops }, ids };
}

/** Usunięcie kilku obiektów jako jedna operacja. */
export function operacjaUsunWiele(ids: readonly string[]): Operacja | null {
  if (ids.length === 0) return null;
  if (ids.length === 1) return { type: 'removeObject', id: ids[0] as string };
  return { type: 'batch', ops: ids.map((id) => ({ type: 'removeObject', id })) };
}
