import type { Punkt } from '@/geometria/odcinki';
import { cosSin, prostokat } from '@/geometria/wielokat';
import { PELNY_KAT } from '@/wspolne/jednostki';
import { kondygnacjaSciany } from './kondygnacje';
import { jestLiniowy, maPolozenie } from './obiekty';
import { obrysLokalny } from './obrys';
import type { Dach, Dom, Kondygnacja, Mebel, Obiekt, Operacja, Sciana, Schody } from './schemat';
import { operacjaWklej } from './schowek';

/**
 * Przekształcenia grupy obiektów i operacja wstawienia układu (E14-02a, ADR-043).
 *
 * Kolejność: odbicie (oś pionowa x = s / 2, s = suma skrajnych x obwiedni grupy — całkowita, więc
 * odbicie jest dokładne, a dwa odbicia to tożsamość) → obrót o `obrot` wokół środka obwiedni →
 * przesunięcie. Punkty są przekształcane jednym złożeniem i zaokrąglane do mm raz, na końcu.
 *
 * Obrót o wielokrotność 9000 jest dokładny (ADR-043). Gdy środek obwiedni ma połówkowe
 * współrzędne, obrót o ćwierć obrotu nie może zachować środka; środek przeskakuje o ±1 mm wg
 * stałej reguły zależnej tylko od parzystości (patrz `ukladObrotu`), więc cztery kolejne obroty
 * o 9000 wracają do wejścia (`toEqual`). Obrót o inny kąt — najbliższy mm, dryf ≤ 1 mm między
 * domem a jego ścianami działowymi (świadomie).
 *
 * Moduł jest w kawałku leniwym — nie importować go statycznie z modułów startowych
 * (`tests/jednostkowe/architektura/start.test.ts`).
 */

export interface Przeksztalcenie {
  /** Odbicie względem osi pionowej przez środek obwiedni grupy (przed obrotem). */
  odbicie: boolean;
  /** Obrót przeciwnie do ruchu wskazówek zegara, setne stopnia (dowolna liczba całkowita). */
  obrot: number;
  /** Przesunięcie po obrocie, mm. */
  przesuniecie: [number, number];
}

export const BEZ_PRZEKSZTALCENIA: Przeksztalcenie = {
  odbicie: false,
  obrot: 0,
  przesuniecie: [0, 0],
};

/** Zaokrąglenie do mm bez ujemnego zera. */
const zaokr = (x: number): number => Math.round(x) + 0;
const kat = (k: number): number => (((zaokr(k) % PELNY_KAT) + PELNY_KAT) % PELNY_KAT) + 0;

// ---------------------------------------------------------------------------------------------
// Obwiednia grupy i złożenie odbicia z obrotem
// ---------------------------------------------------------------------------------------------

/** Narożniki (mm, zaokrąglone) rzutu obiektu w układzie działki. */
function naroznikiObiektu(o: Obiekt): Punkt[] {
  const p = maPolozenie(o)
    ? prostokat(o.pos, [o.size[0], o.size[1]], o.rot)
    : o.points.map((q): Punkt => q);
  return p.map(([x, y]): Punkt => [zaokr(x), zaokr(y)]);
}

interface Obwiednia {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function obwiedniaGrupy(obiekty: readonly Obiekt[]): Obwiednia {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const o of obiekty) {
    for (const [x, y] of naroznikiObiektu(o)) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  return { minX, maxX, minY, maxY };
}

/** Obrót: macierz [cos −sin; sin cos] i wektor `t` (obrót wokół środka obwiedni). */
interface UkladObrotu {
  cos: number;
  sin: number;
  t: Punkt;
}

const parzysta = (n: number): boolean => ((n % 2) + 2) % 2 === 0;

/**
 * Obrót wokół środka obwiedni `c2 / 2` (podwojone współrzędne całkowite `c2`).
 *  - dowolny kąt: `p' = R p + (c − R c)`, zaokrąglenie na końcu;
 *  - wielokrotność 9000: `t` całkowite. Przy parzystej sumie `c2` środek zostaje; przy nieparzystej
 *    (obrót o ćwierć obrotu nie ma wtedy całkowitego środka) przesunięcie ±1/2 mm zależy od
 *    parzystości `c2x` — środek przechodzi (a, b) → (a ± 1, b ± 1) i wraca po dwóch krokach,
 *    a przesunięcia punktów po czterech krokach się znoszą (R³ + R = 0 na tej parze).
 */
function ukladObrotu(k: number, c2: Punkt): UkladObrotu {
  const [cos, sin] = cosSin(k);
  const [a, b] = c2;
  if (k % 9000 !== 0) {
    return {
      cos,
      sin,
      t: [a / 2 - (a / 2) * cos + (b / 2) * sin, b / 2 - (a / 2) * sin - (b / 2) * cos],
    };
  }
  const cwiartki = k / 9000;
  if (cwiartki === 0) return { cos, sin, t: [0, 0] };
  if (cwiartki === 2) return { cos, sin, t: [a, b] };
  // R c2 = (−b, a) dla +90°, (b, −a) dla −90°.
  const t2: Punkt = cwiartki === 1 ? [a + b, b - a] : [a - b, a + b];
  if (parzysta(t2[0])) return { cos, sin, t: [t2[0] / 2, t2[1] / 2] };
  const e = parzysta(a) ? 1 : -1;
  return { cos, sin, t: [(t2[0] + e) / 2, (t2[1] + e) / 2] };
}

interface Zlozenie {
  odbicie: boolean;
  /** Obrót grupy, 0…35 999. */
  obrot: number;
  /** Punkt w układzie działki po odbiciu, obrocie i przesunięciu (bez zaokrąglenia). */
  punkt: (p: Punkt) => [number, number];
}

function zloz(obiekty: readonly Obiekt[], p: Przeksztalcenie): Zlozenie {
  const { minX, maxX, minY, maxY } = obwiedniaGrupy(obiekty);
  const s = minX + maxX;
  const k = kat(p.obrot);
  const { cos, sin, t } = ukladObrotu(k, [s, minY + maxY]);
  return {
    odbicie: p.odbicie,
    obrot: k,
    punkt: ([x, y]) => {
      const qx = p.odbicie ? s - x : x;
      return [
        qx * cos - y * sin + t[0] + p.przesuniecie[0],
        qx * sin + y * cos + t[1] + p.przesuniecie[1],
      ];
    },
  };
}

const punktCalk = (z: Zlozenie, p: Punkt): [number, number] => {
  const [x, y] = z.punkt(p);
  return [zaokr(x), zaokr(y)];
};

// ---------------------------------------------------------------------------------------------
// Odbicie wnętrza budynku (układ lokalny, x → W − x)
// ---------------------------------------------------------------------------------------------

export interface OdbiciaObrysu {
  /** Obrys po odbiciu: obieg przeciwny do zegara, start w wierzchołku o najmniejszym (y, x). */
  obrys: [number, number][];
  /** `mapa[k]` = numer boku po odbiciu dla boku k przed odbiciem. */
  mapa: number[];
}

/**
 * Odbicie obrysu względem osi x = szerokość / 2 (x → szerokosc − x): punkty odbite, kolejność
 * odwrócona (obieg przeciwny do zegara, ADR-020), start w wierzchołku o najmniejszym y, a przy
 * remisie najmniejszym x (obrys znormalizowany jak szablony `obrysL`; dla takich obrysów dwa
 * odbicia dają wejście). Mapa boków: bok k przed odbiciem (od wierzchołka k do k + 1) to bok
 * `mapa[k]` po odbiciu — prostokąt: S → S, E ↔ W, N → N.
 */
export function mapaBokowOdbicia(obrys: readonly Punkt[], szerokosc: number): OdbiciaObrysu {
  const n = obrys.length;
  const odbite = obrys.map(([x, y]): [number, number] => [szerokosc - x, y]);
  const odwrocone = odbite.map((_, j) => odbite[n - 1 - j] as [number, number]);
  let start = 0;
  odwrocone.forEach((p, j) => {
    const s = odwrocone[start] as [number, number];
    if (p[1] < s[1] || (p[1] === s[1] && p[0] < s[0])) start = j;
  });
  const nowy = odwrocone.map((_, j) => odwrocone[(j + start) % n] as [number, number]);
  const mapa = obrys.map((_, k) => (((n - 2 - k - start) % n) + n) % n);
  return { obrys: nowy, mapa };
}

const lustro = (szerokosc: number, p: Punkt): [number, number] => [szerokosc - p[0], p[1]];

/** Punkt (u, v) układu obiektu prostokątnego w układzie rodzica: pos + R(rot)(u, v), bez zaokrąglenia. */
function wRodzicu(pos: Punkt, rot: number, [u, v]: Punkt): [number, number] {
  const [c, s] = cosSin(rot);
  return [pos[0] + u * c - v * s, pos[1] + u * s + v * c];
}

/** Dach po odbiciu: spadek przez mapę boków, okna dachowe odbite (`pos` = narożnik o najmniejszych x, y). */
function odbijDach(dach: Dach, szerokosc: number, mapa: readonly number[]): Dach {
  const okna = dach.windows.map((o) => ({
    ...o,
    pos: [szerokosc - o.pos[0] - o.size[0], o.pos[1]] as [number, number],
  }));
  if (dach.type === 'shed') return { ...dach, fall: mapa[dach.fall] ?? dach.fall, windows: okna };
  return { ...dach, windows: okna };
}

function odbijSciany(
  sciany: readonly Sciana[],
  stary: readonly Punkt[],
  mapa: readonly number[],
): Sciana[] {
  return sciany.map((s) => {
    const a = stary[s.side];
    const b = stary[(s.side + 1) % stary.length];
    const dlugosc = a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0;
    return {
      side: mapa[s.side] ?? s.side,
      openings: s.openings.map((o) => ({
        ...o,
        at: Math.max(0, zaokr(dlugosc - o.at - o.width)),
        ...(o.hinge !== undefined && { hinge: o.hinge === 'start' ? 'end' : 'start' }),
      })),
    };
  });
}

/**
 * Schody po odbiciu: rzut stopni = lustrzane odbicie rzutu przed odbiciem. Odbicie zmienia
 * orientację, więc nowy układ schodów ma oś v odwróconą (v' = szerokość − v): początek w obrazie
 * punktu (0, szerokość), kierunek biegu = obraz kierunku biegu (kąt 18 000 − rot), zakręt przeciwny.
 */
function odbijSchody(s: Schody, szerokosc: number): Schody {
  const [x, y] = lustro(szerokosc, wRodzicu(s.pos, s.rot, [0, s.width]));
  const { turn, ...reszta } = s;
  return {
    ...reszta,
    pos: [zaokr(x), zaokr(y)],
    rot: kat(PELNY_KAT / 2 - s.rot),
    ...(turn !== undefined && { turn: turn === 'left' ? 'right' : 'left' }),
  };
}

/**
 * Mebel po odbiciu: obiekt prostokątny jak dom (`pos' = S(pos + R(rot)(szerokość, 0))`,
 * `rot' = −rot`), więc lokalne x → szerokość − x. `punktMebla` przy `mirror` robi u → szerokość − u,
 * więc ta sama cecha mebla ma trafić w lustrzany obraz swojego położenia tylko przy przełączonym
 * `mirror` (ADR-043): S(punktMebla(m, [u, v])) = punktMebla(n, [u, v]). Konwencja aplikacji:
 * `mirror: true` albo brak pola (nie zapisujemy `false`).
 */
function odbijMebel(m: Mebel, szerokosc: number): Mebel {
  const [x, y] = lustro(szerokosc, wRodzicu(m.pos, m.rot, [m.size[0], 0]));
  const { mirror, ...reszta } = m;
  return {
    ...reszta,
    pos: [zaokr(x), zaokr(y)],
    rot: kat(-m.rot),
    ...(mirror !== true && { mirror: true }),
  };
}

function odbijKondygnacje(f: Kondygnacja, szerokosc: number): Kondygnacja {
  return {
    ...f,
    rooms: f.rooms.map((r) => ({ ...r, at: lustro(szerokosc, r.at) })),
    stairs: f.stairs.map((s) => odbijSchody(s, szerokosc)),
    furniture: f.furniture.map((m) => odbijMebel(m, szerokosc)),
  };
}

/** Wnętrze obiektu prostokątnego po odbiciu (obrys, ściany, dach, kondygnacje); inne pola bez zmian. */
function odbijWnetrze(o: Obiekt): Obiekt {
  if (!maPolozenie(o)) return o;
  const szerokosc = o.size[0];
  if ('walls' in o) {
    const stary = obrysLokalny(o);
    const { obrys, mapa } = mapaBokowOdbicia(stary, szerokosc);
    const wynik = {
      ...o,
      walls: odbijSciany(o.walls, stary, mapa),
      roof: odbijDach(o.roof, szerokosc, mapa),
      ...(o.outline && { outline: obrys }),
    };
    if (o.type !== 'house') return wynik as Obiekt;
    const dom = wynik as Dom;
    return { ...dom, floors: dom.floors.map((f) => odbijKondygnacje(f, szerokosc)) };
  }
  if ('roof' in o) {
    const { mapa } = mapaBokowOdbicia(obrysLokalny(o), szerokosc);
    return { ...o, roof: odbijDach(o.roof, szerokosc, mapa) };
  }
  return o;
}

// ---------------------------------------------------------------------------------------------
// Przekształcenie obiektów
// ---------------------------------------------------------------------------------------------

function przeksztalcObiekt(o: Obiekt, z: Zlozenie): Obiekt {
  if (jestLiniowy(o)) {
    const points = o.points.map((p) => punktCalk(z, p));
    if (o.type === 'partition' && z.odbicie) {
      // Kierunek łamanej zachowany (`at` bez zmian); strona zawiasów względem kierunku się odwraca.
      const doors = o.doors.map((d) => ({
        ...d,
        ...(d.swing !== undefined && { swing: d.swing === 'left' ? 'right' : 'left' }),
      }));
      return { ...o, points, doors } as Obiekt;
    }
    return { ...o, points };
  }
  // Odbicie: nowy narożnik lokalny (0, 0) to obraz dawnego (szerokość, 0), obrót −rot.
  const zrodlo = z.odbicie ? wRodzicu(o.pos, o.rot, [o.size[0], 0]) : o.pos;
  const przesuniety = {
    ...o,
    pos: punktCalk(z, zrodlo),
    rot: kat((z.odbicie ? -o.rot : o.rot) + z.obrot),
  } as Obiekt;
  return z.odbicie ? odbijWnetrze(przesuniety) : przesuniety;
}

/**
 * Przekształcenie grupy obiektów (odbicie → obrót → przesunięcie, ADR-043); zwraca nowe obiekty
 * w tej samej kolejności, id bez zmian. Wynik trzeba sprawdzić schematem (przy wstawieniu robi to
 * walidacja operacji). Pusta grupa — pusta lista.
 */
export function przeksztalcGrupe(obiekty: readonly Obiekt[], p: Przeksztalcenie): Obiekt[] {
  if (obiekty.length === 0) return [];
  const z = zloz(obiekty, p);
  return obiekty.map((o) => przeksztalcObiekt(o, z));
}

// ---------------------------------------------------------------------------------------------
// Operacja wstawienia
// ---------------------------------------------------------------------------------------------

/** Co znika przy „Zastąp” (do potwierdzenia — jak przy `removeFloor`). */
export interface UsuwaneZastapienia {
  /** Id usuwanych obiektów: dom, potem jego ściany działowe. */
  ids: string[];
  otwory: number;
  /** Nadpisania pomieszczeń (wszystkie) i te z nazwą. */
  pokoje: number;
  pokojeZNazwa: number;
  schody: number;
  meble: number;
  scianyDzialowe: number;
}

export interface WstawienieUkladu {
  op: Operacja;
  /** Id nowych obiektów (kolejność obiektów układu). */
  ids: string[];
  usuwane: UsuwaneZastapienia | null;
}

const BRAK_USUWANYCH = (ids: string[]): UsuwaneZastapienia => ({
  ids,
  otwory: 0,
  pokoje: 0,
  pokojeZNazwa: 0,
  schody: 0,
  meble: 0,
  scianyDzialowe: 0,
});

function usuwaneZDomu(dom: Dom, istniejace: readonly Obiekt[]): UsuwaneZastapienia {
  const kondygnacje = new Set(dom.floors.map((f) => f.id));
  const sciany = istniejace.filter(
    (o) =>
      o.type === 'partition' &&
      ((k) => k !== null && kondygnacje.has(k))(kondygnacjaSciany(o, istniejace)),
  );
  const wynik = BRAK_USUWANYCH([dom.id, ...sciany.map((s) => s.id)]);
  wynik.scianyDzialowe = sciany.length;
  wynik.otwory = dom.walls.reduce((n, s) => n + s.openings.length, 0);
  for (const f of dom.floors) {
    wynik.pokoje += f.rooms.length;
    wynik.pokojeZNazwa += f.rooms.filter((r) => r.name !== undefined).length;
    wynik.schody += f.stairs.length;
    wynik.meble += f.furniture.length;
  }
  return wynik;
}

/**
 * Wstawienie układu (obiektów z pliku gotowca) jako jedna operacja (ADR-043): obiekty po
 * przekształceniu, nowe id i kondygnacje przez `operacjaWklej`. Z `zastap` (id domu) najpierw
 * `removeObject` domu i jego ścian działowych (z `floor` tego domu oraz bez `floor`, przypisanych
 * regułą domyślną), potem `addObject`. Zwraca null, gdy nie ma obiektów albo `zastap` nie wskazuje
 * domu. Limit liczby operacji i poprawność wyniku sprawdza walidacja operacji.
 */
export function operacjaWstawUklad(
  obiekty: readonly Obiekt[],
  istniejace: readonly Obiekt[],
  przeksztalcenie: Przeksztalcenie,
  zastap?: string,
): WstawienieUkladu | null {
  let usuwane: UsuwaneZastapienia | null = null;
  let zostaja = istniejace;
  if (zastap !== undefined) {
    const dom = istniejace.find((o) => o.id === zastap);
    if (dom?.type !== 'house') return null;
    usuwane = usuwaneZDomu(dom, istniejace);
    const ids = new Set(usuwane.ids);
    zostaja = istniejace.filter((o) => !ids.has(o.id));
  }
  const wklejenie = operacjaWklej(przeksztalcGrupe(obiekty, przeksztalcenie), zostaja, [0, 0]);
  if (!wklejenie) return null;
  if (!usuwane) return { op: wklejenie.op, ids: wklejenie.ids, usuwane: null };
  const dodawane = wklejenie.op.type === 'batch' ? wklejenie.op.ops : [wklejenie.op];
  const ops: Operacja[] = [
    ...usuwane.ids.map((id): Operacja => ({ type: 'removeObject', id })),
    ...dodawane,
  ];
  return { op: { type: 'batch', ops } as Operacja, ids: wklejenie.ids, usuwane };
}

// ---------------------------------------------------------------------------------------------
// Klasyfikacja pól schematu (test kompletności)
// ---------------------------------------------------------------------------------------------

/**
 * Jak przekształcenie traktuje pole:
 *  - `bez-zmian` — kopiowane bez zmiany;
 *  - `polozenie` — punkt albo położenie przechodzi przez złożenie przekształceń (obiekty);
 *  - `odbite` — odbite w układzie lokalnym (obrys, `at`, `pos`, `rot`, kierunek);
 *  - `mapa-bokow` — numer boku przez `mapaBokowOdbicia`;
 *  - `zagniezdone` — obiekt zagnieżdżony, klasyfikowany osobno (własny wpis tabeli).
 */
export type KlasaPola = 'bez-zmian' | 'polozenie' | 'odbite' | 'mapa-bokow' | 'zagniezdone';

const POLA_PROSTOKATA: Record<string, KlasaPola> = {
  id: 'bez-zmian',
  type: 'bez-zmian',
  pos: 'polozenie',
  rot: 'polozenie',
  size: 'bez-zmian',
};

const POLA_BUDYNKU: Record<string, KlasaPola> = {
  ...POLA_PROSTOKATA,
  height: 'bez-zmian',
  roof: 'zagniezdone',
  walls: 'zagniezdone',
  outline: 'odbite',
};

/**
 * Pola każdego rodzaju obiektu i elementów zagnieżdżonych. Test porównuje klucze z kształtem
 * schematu Zod — nowe pole bez wpisu tutaj psuje test (nie można go pominąć po cichu).
 */
export const KLASYFIKACJA_POL: Readonly<Record<string, Readonly<Record<string, KlasaPola>>>> = {
  house: {
    ...POLA_BUDYNKU,
    wallThickness: 'bez-zmian',
    floors: 'zagniezdone',
    interiorStyle: 'bez-zmian',
  },
  garage: POLA_BUDYNKU,
  outbuilding: POLA_BUDYNKU,
  carport: { ...POLA_PROSTOKATA, height: 'bez-zmian', roof: 'zagniezdone', parking: 'bez-zmian' },
  gazebo: { ...POLA_PROSTOKATA, height: 'bez-zmian', roof: 'zagniezdone' },
  terrace: { ...POLA_PROSTOKATA, elevation: 'bez-zmian' },
  driveway: POLA_PROSTOKATA,
  parking: POLA_PROSTOKATA,
  septic: { ...POLA_PROSTOKATA, kind: 'bez-zmian', capacity: 'bez-zmian', shape: 'bez-zmian' },
  well: { ...POLA_PROSTOKATA, kind: 'bez-zmian' },
  tree: { ...POLA_PROSTOKATA, kind: 'bez-zmian', height: 'bez-zmian' },
  shrub: { ...POLA_PROSTOKATA, height: 'bez-zmian' },
  fence: {
    id: 'bez-zmian',
    type: 'bez-zmian',
    points: 'polozenie',
    height: 'bez-zmian',
    gates: 'zagniezdone',
  },
  partition: {
    id: 'bez-zmian',
    type: 'bez-zmian',
    points: 'polozenie',
    thickness: 'bez-zmian',
    height: 'bez-zmian',
    doors: 'zagniezdone',
    floor: 'bez-zmian',
  },
  gate: { id: 'bez-zmian', kind: 'bez-zmian', at: 'bez-zmian', width: 'bez-zmian' },
  door: {
    id: 'bez-zmian',
    at: 'bez-zmian',
    width: 'bez-zmian',
    hinge: 'bez-zmian',
    swing: 'odbite',
  },
  wall: { side: 'mapa-bokow', openings: 'zagniezdone' },
  opening: {
    id: 'bez-zmian',
    kind: 'bez-zmian',
    at: 'odbite',
    width: 'bez-zmian',
    height: 'bez-zmian',
    sill: 'bez-zmian',
    floor: 'bez-zmian',
    hinge: 'odbite',
    swing: 'bez-zmian',
  },
  roofWindow: { id: 'bez-zmian', pos: 'odbite', size: 'bez-zmian' },
  'roof:flat': {
    type: 'bez-zmian',
    pitch: 'bez-zmian',
    overhang: 'bez-zmian',
    windows: 'zagniezdone',
  },
  'roof:shed': {
    type: 'bez-zmian',
    fall: 'mapa-bokow',
    pitch: 'bez-zmian',
    overhang: 'bez-zmian',
    windows: 'zagniezdone',
  },
  'roof:gable': {
    type: 'bez-zmian',
    ridge: 'bez-zmian',
    pitch: 'bez-zmian',
    overhang: 'bez-zmian',
    windows: 'zagniezdone',
  },
  'roof:hip': {
    type: 'bez-zmian',
    pitch: 'bez-zmian',
    overhang: 'bez-zmian',
    windows: 'zagniezdone',
  },
  floor: {
    id: 'bez-zmian',
    name: 'bez-zmian',
    kind: 'bez-zmian',
    height: 'bez-zmian',
    slab: 'bez-zmian',
    rooms: 'zagniezdone',
    stairs: 'zagniezdone',
    furniture: 'zagniezdone',
  },
  room: {
    id: 'bez-zmian',
    at: 'odbite',
    name: 'bez-zmian',
    use: 'bez-zmian',
    floorFinish: 'bez-zmian',
    wallFinish: 'bez-zmian',
    ceilingFinish: 'bez-zmian',
  },
  stairs: {
    id: 'bez-zmian',
    pos: 'odbite',
    rot: 'odbite',
    kind: 'bez-zmian',
    width: 'bez-zmian',
    risers: 'bez-zmian',
    going: 'bez-zmian',
    turn: 'odbite',
    split: 'bez-zmian',
  },
  furniture: {
    id: 'bez-zmian',
    catalogId: 'bez-zmian',
    pos: 'odbite',
    rot: 'odbite',
    size: 'bez-zmian',
    color: 'bez-zmian',
    mirror: 'odbite',
  },
};
