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
  const o = obiektWPunkcie(typ, id, srodek);
  const zajete = new Set(idKondygnacji(obiekty));
  // Parter nowego domu nie może powtórzyć id kondygnacji innego domu (ADR-039).
  const object: Obiekt =
    o.type === 'house' && o.floors.some((f) => zajete.has(f.id))
      ? kopiaDomu(o, id, zajete, new Map())
      : o;
  return { op: { type: 'addObject', object }, id };
}

/** Domyślne przesunięcie wklejonej kopii: 1 m w prawo i 1 m w dół (widać, że to kopia). */
export const PRZESUNIECIE_WKLEJENIA: [number, number] = [1000, -1000];

/** Identyfikatory kondygnacji wszystkich domów (unikalne w projekcie, ADR-039). */
const idKondygnacji = (obiekty: readonly Obiekt[]) =>
  obiekty.flatMap((o) => (o.type === 'house' ? o.floors.map((f) => f.id) : []));

/** Pierwszy wolny identyfikator `baza`, `baza-2`, `baza-3`… (z pominięciem `zajete`). */
function wolneId(zajete: ReadonlySet<string>, baza: string): string {
  let id = baza;
  for (let n = 2; zajete.has(id); n++) id = `${baza}-${n}`;
  return id;
}

/**
 * Kopia domu z nowymi id kondygnacji (ADR-039: id kondygnacji unikalne w projekcie):
 * „<stare id domu>-x” → „<nowe id>-x”, inne → „<nowe id>-<stare>”; otwory dostają nowe id
 * kondygnacji. `mapa` zbiera zamiany (dla wklejanych razem ścian działowych).
 */
function kopiaDomu(
  dom: Obiekt & { type: 'house' },
  noweId: string,
  zajete: Set<string>,
  mapa: Map<string, string>,
): Obiekt {
  const floors = dom.floors.map((f) => {
    const baza = f.id.startsWith(`${dom.id}-`)
      ? `${noweId}${f.id.slice(dom.id.length)}`
      : `${noweId}-${f.id}`;
    const id = wolneId(zajete, baza.slice(0, 60).replace(/-+$/, ''));
    zajete.add(id);
    mapa.set(f.id, id);
    return { ...f, id };
  });
  const walls = dom.walls.map((s) => ({
    ...s,
    openings: s.openings.map((o) =>
      o.floor === undefined ? o : { ...o, floor: mapa.get(o.floor) ?? o.floor },
    ),
  }));
  return { ...dom, id: noweId, floors, walls };
}

/**
 * Wklejenie kopii obiektów jako jedna operacja (`batch` z `addObject`): nowe identyfikatory
 * według typu, przesunięcie o `przesuniecie`. Zwraca id kopii (do zaznaczenia). Dom dostaje
 * nowe id kondygnacji; ściana działowa wklejona z domem — kondygnację kopii, a wskazująca
 * kondygnację, której w projekcie nie ma — regułę domyślną (bez `floor`, ADR-039).
 */
export function operacjaWklej(
  kopiowane: readonly Obiekt[],
  istniejace: readonly Obiekt[],
  przesuniecie: [number, number] = PRZESUNIECIE_WKLEJENIA,
): { op: Operacja; ids: string[] } | null {
  if (kopiowane.length === 0) return null;
  const zajete = new Set(istniejace.map((o) => o.id));
  const kondygnacje = new Set(idKondygnacji(istniejace));
  const istniejaceKondygnacje = new Set(kondygnacje);
  const mapa = new Map<string, string>();
  const ids: string[] = [];
  const nowe = kopiowane.map((o): Obiekt => {
    const id = noweIdObiektu(zajete, o.type);
    zajete.add(id);
    ids.push(id);
    const kopia = przesunietyObiekt(structuredClone(o), przesuniecie);
    return kopia.type === 'house' ? kopiaDomu(kopia, id, kondygnacje, mapa) : { ...kopia, id };
  });
  const ops = nowe.map((o): Operacja & { type: 'addObject' } => {
    if (o.type !== 'partition' || o.floor === undefined) return { type: 'addObject', object: o };
    const floor = mapa.get(o.floor) ?? (istniejaceKondygnacje.has(o.floor) ? o.floor : undefined);
    const { floor: _stara, ...bez } = o;
    return { type: 'addObject', object: floor === undefined ? bez : { ...bez, floor } };
  });
  return { op: ops.length === 1 && ops[0] ? ops[0] : { type: 'batch', ops }, ids };
}

/** Usunięcie kilku obiektów jako jedna operacja. */
export function operacjaUsunWiele(ids: readonly string[]): Operacja | null {
  if (ids.length === 0) return null;
  if (ids.length === 1) return { type: 'removeObject', id: ids[0] as string };
  return { type: 'batch', ops: ids.map((id) => ({ type: 'removeObject', id })) };
}
