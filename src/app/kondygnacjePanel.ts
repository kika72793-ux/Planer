import { MAKS_KONDYGNACJI, type RodzajKondygnacji } from '@/projekt/kondygnacje';
import type { Kondygnacja, Obiekt, Operacja } from '@/projekt/schemat';
import type { Mm } from '@/wspolne/jednostki';

/**
 * Logika panelu kondygnacji (E13-01d, ADR-039) bez Reacta: wyłącznik, domyślne kondygnacje,
 * identyfikatory i liczba elementów usuwanych razem z kondygnacją.
 */

/** Wyłącznik bez wdrożenia: `false` — panel kondygnacji nie pojawia się w panelu domu. */
export const KONDYGNACJE_WLACZONE = true;

type Dom = Obiekt & { type: 'house' };
export const jestDomem = (o: Obiekt): o is Dom => o.type === 'house';

/** Rodzaje, które użytkownik dodaje (parter jest zawsze, dokładnie jeden). */
export type RodzajDodawany = Exclude<RodzajKondygnacji, 'ground'>;

export const NAZWA_RODZAJU: Readonly<Record<RodzajKondygnacji, string>> = {
  basement: 'Piwnica',
  ground: 'Parter',
  upper: 'Piętro',
  attic: 'Poddasze',
};

/** Etykieta przycisku dodawania. */
export const DODAJ: Readonly<Record<RodzajDodawany, string>> = {
  upper: 'Dodaj piętro',
  attic: 'Dodaj poddasze',
  basement: 'Dodaj piwnicę',
};

const DOMYSLNA: Readonly<Record<RodzajDodawany, { height: Mm; slab: Mm }>> = {
  upper: { height: 2600, slab: 250 },
  attic: { height: 2400, slab: 0 },
  basement: { height: 2400, slab: 250 },
};

/** Czy dom może dostać kondygnację tego rodzaju (limit, jedno poddasze). */
export function mozeDodac(dom: Dom, rodzaj: RodzajDodawany): boolean {
  if (dom.floors.length >= MAKS_KONDYGNACJI) return false;
  return rodzaj !== 'attic' || !dom.floors.some((f) => f.kind === 'attic');
}

const SLUG: Readonly<Record<RodzajDodawany, string>> = {
  upper: 'pietro',
  attic: 'poddasze',
  basement: 'piwnica',
};

/** Pierwszy wolny identyfikator `<dom>-<rodzaj>[-n]` wśród kondygnacji i obiektów projektu. */
export function noweIdKondygnacji(
  obiekty: readonly Obiekt[],
  dom: Dom,
  rodzaj: RodzajDodawany,
): string {
  const zajete = new Set<string>(obiekty.map((o) => o.id));
  for (const o of obiekty) if (jestDomem(o)) for (const f of o.floors) zajete.add(f.id);
  const baza = `${dom.id}-${SLUG[rodzaj]}`.slice(0, 60);
  let id = baza;
  for (let n = 2; zajete.has(id); n++) id = `${baza}-${n}`;
  return id;
}

/** Domyślna nazwa: „Piętro”, potem „Piętro 2”… */
export function nowaNazwaKondygnacji(dom: Dom, rodzaj: RodzajDodawany): string {
  const ile = dom.floors.filter((f) => f.kind === rodzaj).length;
  return ile === 0 ? NAZWA_RODZAJU[rodzaj] : `${NAZWA_RODZAJU[rodzaj]} ${ile + 1}`;
}

/**
 * Dodanie kondygnacji: `setFloor`; piętro zmienia też wysokość ścian domu (suma kondygnacji
 * nadziemnych), więc jest jednym `batch` — jedno „Cofnij”.
 */
export function operacjaDodajKondygnacje(
  obiekty: readonly Obiekt[],
  dom: Dom,
  rodzaj: RodzajDodawany,
): { op: Operacja; id: string } {
  const id = noweIdKondygnacji(obiekty, dom, rodzaj);
  const floor = {
    id,
    name: nowaNazwaKondygnacji(dom, rodzaj),
    kind: rodzaj,
    ...DOMYSLNA[rodzaj],
  };
  const setFloor: Operacja = { type: 'setFloor', objectId: dom.id, floor };
  if (rodzaj !== 'upper') return { op: setFloor, id };
  const height = dom.height + floor.height + floor.slab;
  return { op: { type: 'batch', ops: [setFloor, { type: 'setHeight', id: dom.id, height }] }, id };
}

/** Elementy znikające razem z kondygnacją (do okna potwierdzenia). */
export interface SkutkiUsuniecia {
  otwory: number;
  sciany: number;
  schody: number;
  pomieszczenia: number;
  meble: number;
}

export function skutkiUsunieciaKondygnacji(
  obiekty: readonly Obiekt[],
  dom: Dom,
  floorId: string,
): SkutkiUsuniecia {
  const i = dom.floors.findIndex((f) => f.id === floorId);
  const f: Kondygnacja | undefined = dom.floors[i];
  // Schody najwyższej pozostałej kondygnacji nie mają dokąd prowadzić — znikają z nią.
  const nizej = i === dom.floors.length - 1 ? dom.floors[i - 1] : undefined;
  return {
    otwory: dom.walls.reduce((s, w) => s + w.openings.filter((o) => o.floor === floorId).length, 0),
    sciany: obiekty.filter((o) => o.type === 'partition' && o.floor === floorId).length,
    schody: (f?.stairs.length ?? 0) + (nizej?.stairs.length ?? 0),
    pomieszczenia: f?.rooms.length ?? 0,
    meble: f?.furniture.length ?? 0,
  };
}

/** Pozycje okna potwierdzenia usunięcia kondygnacji. */
export function pozycjeUsuniecia(s: SkutkiUsuniecia): string[] {
  return [
    `Otwory (okna, drzwi): ${s.otwory}`,
    `Ściany działowe: ${s.sciany}`,
    `Schody: ${s.schody}`,
    `Pomieszczenia: ${s.pomieszczenia}`,
    `Meble: ${s.meble}`,
  ];
}
