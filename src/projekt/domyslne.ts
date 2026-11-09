import type { Punkt } from '@/geometria/odcinki';
import type { ObiektTypu, TypObiektu } from './obiekty';
import type { Dach, Kondygnacja } from './schemat';

/**
 * Wartości domyślne obiektów (E2-03): typowe wymiary z PLAN.md (E2-09 — paleta) i praktyki.
 * Obiekt domyślny przechodzi walidację schematu; użytkownik zmienia go operacjami.
 */

/** Ściana działowa (E8-01): typowa grubość 12 cm i wysokość kondygnacji 2,7 m. */
export const GRUBOSC_SCIANY_DZIALOWEJ = 120;
export const WYSOKOSC_SCIANY_DZIALOWEJ = 2700;
/** Domyślna szerokość drzwi w ścianie działowej (mm). */
export const SZEROKOSC_DRZWI_WEWNETRZNYCH = 900;

/** Grubość ścian zewnętrznych domu (ADR-022, od schematu 13 w danych — ADR-039). */
export const GRUBOSC_SCIANY_DOMU = 400;

/** Identyfikator parteru domu, gdy nie koliduje z innym (ADR-039: „<id domu>-parter”). */
export const idParteru = (idDomu: string) => `${idDomu}-parter`;

/** Parter domu o wysokości w świetle równej wysokości ścian (dom parterowy, ADR-039). */
export function parterDomu(idDomu: string, wysokosc: number, id = idParteru(idDomu)): Kondygnacja {
  return {
    id,
    name: 'Parter',
    kind: 'ground',
    height: wysokosc,
    slab: 0,
    rooms: [],
    stairs: [],
    furniture: [],
  };
}

const bezOkien = <T extends Omit<Dach, 'windows'>>(d: T) => ({ ...d, windows: [] });

const plaski = bezOkien({ type: 'flat', pitch: 0, overhang: 0 } as const);

type Domyslne = { [T in TypObiektu]: (id: string, pos: Punkt) => ObiektTypu<T> };

const DOMYSLNE: Domyslne = {
  house: (id, [x, y]) => ({
    id,
    type: 'house',
    pos: [x, y],
    rot: 0,
    size: [10_000, 10_000],
    height: 3000,
    roof: bezOkien({ type: 'gable', ridge: 'x', pitch: 3500, overhang: 500 }),
    walls: [],
    wallThickness: GRUBOSC_SCIANY_DOMU,
    floors: [parterDomu(id, 3000)],
  }),
  garage: (id, [x, y]) => ({
    id,
    type: 'garage',
    pos: [x, y],
    rot: 0,
    size: [3000, 6000],
    height: 2500,
    roof: plaski,
    walls: [],
  }),
  outbuilding: (id, [x, y]) => ({
    id,
    type: 'outbuilding',
    pos: [x, y],
    rot: 0,
    size: [3000, 4000],
    height: 2500,
    roof: bezOkien({ type: 'shed', fall: 2, pitch: 1000, overhang: 200 }),
    walls: [],
  }),
  carport: (id, [x, y]) => ({
    id,
    type: 'carport',
    pos: [x, y],
    rot: 0,
    size: [3000, 5000],
    height: 2500,
    roof: plaski,
    parking: true,
  }),
  gazebo: (id, [x, y]) => ({
    id,
    type: 'gazebo',
    pos: [x, y],
    rot: 0,
    size: [3000, 3000],
    height: 2500,
    roof: bezOkien({ type: 'hip', pitch: 3000, overhang: 200 }),
  }),
  terrace: (id, [x, y]) => ({
    id,
    type: 'terrace',
    pos: [x, y],
    rot: 0,
    size: [4000, 3000],
    elevation: 0,
  }),
  driveway: (id, [x, y]) => ({ id, type: 'driveway', pos: [x, y], rot: 0, size: [3000, 6000] }),
  parking: (id, [x, y]) => ({ id, type: 'parking', pos: [x, y], rot: 0, size: [2500, 5000] }),
  septic: (id, [x, y]) => ({
    id,
    type: 'septic',
    pos: [x, y],
    rot: 0,
    size: [2000, 3000],
    kind: 'tank',
    capacity: 10_000,
    shape: 'rect',
  }),
  well: (id, [x, y]) => ({
    id,
    type: 'well',
    pos: [x, y],
    rot: 0,
    size: [1000, 1000],
    kind: 'drilled',
  }),
  tree: (id, [x, y]) => ({
    id,
    type: 'tree',
    pos: [x, y],
    rot: 0,
    size: [4000, 4000],
    kind: 'deciduous',
    height: 6000,
  }),
  shrub: (id, [x, y]) => ({
    id,
    type: 'shrub',
    pos: [x, y],
    rot: 0,
    size: [1500, 1500],
    height: 1500,
  }),
  fence: (id, [x, y]) => ({
    id,
    type: 'fence',
    points: [
      [x, y],
      [x + 10_000, y],
    ],
    height: 1500,
    gates: [],
  }),
  partition: (id, [x, y]) => ({
    id,
    type: 'partition',
    points: [
      [x, y],
      [x + 4000, y],
    ],
    thickness: GRUBOSC_SCIANY_DZIALOWEJ,
    height: WYSOKOSC_SCIANY_DZIALOWEJ,
    doors: [],
  }),
};

/** Nowy obiekt danego typu z wartościami domyślnymi; `pos` — narożnik (ogrodzenie, ściana działowa: początek). */
export function obiektDomyslny<T extends TypObiektu>(
  typ: T,
  id: string,
  pos: Punkt = [0, 0],
): ObiektTypu<T> {
  return DOMYSLNE[typ](id, pos) as ObiektTypu<T>;
}

/** Wszystkie typy obiektów w kolejności palety. */
export const TYPY_OBIEKTOW = Object.keys(DOMYSLNE) as TypObiektu[];
