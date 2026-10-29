import type { Punkt } from '@/geometria/odcinki';
import { czyProsty, czyWielokatWWielokacie, odsunWielokat } from '@/geometria/wielokat';
import type { Mm, SetneStopnia } from '@/wspolne/jednostki';
import { czyBokSkrajny, czyObrysProstokatny, obrysLokalny } from './obrys';
import type { Dom } from './schemat';
import { normalnaBoku, ukladDomu } from './sciany';

/** Obiekt z dachem: dom, garaż, budynek gospodarczy (z obrysem), wiata, altana. */
export type ObiektZDachem = Pick<Dom, 'id' | 'pos' | 'rot' | 'size' | 'roof' | 'outline'>;

/**
 * Dach w rzucie (E2-02, ADR-013, ADR-020): obrys okapu i połacie jako wielokąty. Wszystko
 * liczymy w układzie lokalnym budynku (jak ściany), a do układu działki przechodzimy przez
 * `ukladDomu`.
 *
 * Obrys okapu to obrys budynku odsunięty o `overhang` na zewnątrz z ostrymi narożami — bok k
 * okapu odpowiada ścianie k; dla prostokąta [−o, w + o] × [−o, d + o]. Połacie (obieg
 * przeciwny do ruchu wskazówek zegara), numer spadku = numer boku rzutu (prostokąt:
 * 0 = S, 1 = E, 2 = N, 3 = W):
 * - płaski, jednospadowy — jedna połać = cały obrys okapu (dla obrysu wielokątnego może być
 *   wklęsła);
 * - dwuspadowy — dwie połacie rozdzielone kalenicą w połowie obrysu (`ridge`: oś kalenicy);
 * - czterospadowy — cztery połacie o jednakowym spadku: kalenica wzdłuż dłuższego boku
 *   obrysu okapu, naroża pod 45° w rzucie; przy kwadracie dach namiotowy (4 trójkąty).
 * Dwuspadowy i czterospadowy — tylko dla obrysu prostokątnego (walidacja, `bledyDachu`).
 */

export interface PolacDachu {
  /** Identyfikator: „<dom>/dach-<numer boku spadku>”, dla dachu płaskiego „<dom>/dach”. */
  id: string;
  /** Numer boku rzutu (ściany), w stronę którego połać opada; null — dach płaski. */
  spadek: number | null;
  /** Wielokąt połaci w rzucie, w układzie lokalnym domu (mm). */
  lokalnie: Punkt[];
  /** Wielokąt połaci w rzucie, w układzie działki (mm). */
  naDzialce: Punkt[];
  /** Poziomy kierunek spadku (jednostkowy) w układzie działki; null — dach płaski. */
  kierunekSpadku: Punkt | null;
  /** Dolna krawędź połaci (okap) w układzie działki; null — dach płaski. */
  okap: [Punkt, Punkt] | null;
}

interface Okap {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Prostokąt obwiedni okapu (dla dachów dwu- i czterospadowych na prostokącie). */
function okapProstokata(dom: ObiektZDachem): Okap {
  const o = dom.roof.overhang;
  // „0 − o” zamiast „−o”: bez okapu nie powstaje ujemne zero.
  return { x0: 0 - o, y0: 0 - o, x1: dom.size[0] + o, y1: dom.size[1] + o };
}

const prostokatOkapu = ({ x0, y0, x1, y1 }: Okap): Punkt[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

/** Obrys okapu w układzie lokalnym: bok k odpowiada ścianie k. */
function okapLokalnie(dom: ObiektZDachem): Punkt[] {
  if (czyObrysProstokatny(dom)) return prostokatOkapu(okapProstokata(dom));
  const obrys = obrysLokalny(dom);
  return dom.roof.overhang === 0 ? obrys : odsunWielokat(obrys, dom.roof.overhang);
}

/** Usuwa kolejne powtórzone wierzchołki (trójkąt dachu namiotowego zamiast trapezu). */
function bezPowtorzen(w: Punkt[]): Punkt[] {
  return w.filter((p, i) => {
    const q = w[(i + 1) % w.length] as Punkt;
    return p[0] !== q[0] || p[1] !== q[1];
  });
}

/** Połacie w układzie lokalnym: numer boku spadku (null — płaski) i wielokąt. */
function polacieLokalnie(dom: ObiektZDachem): [number | null, Punkt[]][] {
  const roof = dom.roof;
  if (roof.type === 'flat') return [[null, okapLokalnie(dom)]];
  if (roof.type === 'shed') return [[roof.fall, okapLokalnie(dom)]];
  // Dwu- i czterospadowy: tylko dla prostokąta (bledyDachu) — liczymy na obwiedni okapu.
  const { x0, y0, x1, y1 } = okapProstokata(dom);
  if (roof.type === 'gable') {
    if (roof.ridge === 'x') {
      const ym = (y0 + y1) / 2;
      return [
        [
          0,
          [
            [x0, y0],
            [x1, y0],
            [x1, ym],
            [x0, ym],
          ],
        ],
        [
          2,
          [
            [x0, ym],
            [x1, ym],
            [x1, y1],
            [x0, y1],
          ],
        ],
      ];
    }
    const xm = (x0 + x1) / 2;
    return [
      [
        3,
        [
          [x0, y0],
          [xm, y0],
          [xm, y1],
          [x0, y1],
        ],
      ],
      [
        1,
        [
          [xm, y0],
          [x1, y0],
          [x1, y1],
          [xm, y1],
        ],
      ],
    ];
  }
  const szer = x1 - x0;
  const gl = y1 - y0;
  if (szer >= gl) {
    // Kalenica wzdłuż x na y = środek, od x0 + h do x1 − h.
    const h = gl / 2;
    const ym = y0 + h;
    const a: Punkt = [x0 + h, ym];
    const b: Punkt = [x1 - h, ym];
    return [
      [0, bezPowtorzen([[x0, y0], [x1, y0], b, a])],
      [1, [[x1, y0], [x1, y1], b]],
      [2, bezPowtorzen([[x1, y1], [x0, y1], a, b])],
      [3, [[x0, y1], [x0, y0], a]],
    ];
  }
  // Kalenica wzdłuż y na x = środek, od y0 + h do y1 − h.
  const h = szer / 2;
  const xm = x0 + h;
  const a: Punkt = [xm, y0 + h];
  const b: Punkt = [xm, y1 - h];
  return [
    [0, [[x0, y0], [x1, y0], a]],
    [1, [[x1, y0], [x1, y1], b, a]],
    [2, [[x1, y1], [x0, y1], b]],
    [3, [[x0, y0], a, b, [x0, y1]]],
  ];
}

/** Obrys okapu w układzie działki (obieg przeciwny do ruchu wskazówek zegara, bok k — ściana k). */
export function obrysOkapu(dom: ObiektZDachem): Punkt[] {
  const { naDzialke } = ukladDomu(dom);
  return okapLokalnie(dom).map(naDzialke);
}

/** Połacie dachu z geometrią w układzie lokalnym i działki. */
export function polacieDachu(dom: ObiektZDachem): PolacDachu[] {
  const { obroc, naDzialke } = ukladDomu(dom);
  const okap = okapLokalnie(dom);
  const obrys = obrysLokalny(dom);
  return polacieLokalnie(dom).map(([spadek, lokalnie]) => {
    const a = spadek === null ? undefined : okap[spadek];
    const b = spadek === null ? undefined : okap[(spadek + 1) % okap.length];
    return {
      id: spadek === null ? `${dom.id}/dach` : `${dom.id}/dach-${spadek}`,
      spadek,
      lokalnie,
      naDzialce: lokalnie.map(naDzialke),
      kierunekSpadku: spadek === null ? null : obroc(normalnaBoku(obrys, spadek)),
      okap: a && b ? [naDzialke(a), naDzialke(b)] : null,
    };
  });
}

/** Narożniki rzutu okna dachowego (lokalnie). */
function naroznikiOkna({ pos, size }: { pos: Punkt; size: readonly [number, number] }): Punkt[] {
  const [x, y] = pos;
  return [
    [x, y],
    [x + size[0], y],
    [x + size[0], y + size[1]],
    [x, y + size[1]],
  ];
}

/** Indeks połaci, w której okno leży w całości (połać może być wklęsła), albo −1. */
function indeksPolaciOkna(polacie: [number | null, Punkt[]][], narozniki: Punkt[]): number {
  return polacie.findIndex(([, w]) => czyWielokatWWielokacie(narozniki, w));
}

/**
 * Połać, na której leży okno dachowe o danym identyfikatorze (do reguły 4 m: kierunek spadku
 * i okap połaci z oknem); null — nie ma takiego okna albo nie leży na jednej połaci.
 */
export function polacOkna(dom: ObiektZDachem, idOkna: string): PolacDachu | null {
  const okno = dom.roof.windows.find((o) => o.id === idOkna);
  if (!okno) return null;
  const i = indeksPolaciOkna(polacieLokalnie(dom), naroznikiOkna(okno));
  return i < 0 ? null : (polacieDachu(dom)[i] ?? null);
}

/** Błędy położenia okien dachowych (dla walidacji schematu). */
export function bledyOkienDachowych(dom: ObiektZDachem): { indeks: number; komunikat: string }[] {
  const polacie = polacieLokalnie(dom);
  const okap = okapLokalnie(dom);
  return dom.roof.windows.flatMap((okno, indeks) => {
    const narozniki = naroznikiOkna(okno);
    if (indeksPolaciOkna(polacie, narozniki) >= 0) return [];
    const komunikat = czyWielokatWWielokacie(narozniki, okap)
      ? `Okno dachowe „${okno.id}” leży na dwóch połaciach (przecina kalenicę albo naroże)`
      : `Okno dachowe „${okno.id}” wychodzi poza dach`;
    return [{ indeks, komunikat }];
  });
}

export interface BladDachu {
  /** Ścieżka pola względem obiektu, np. ['roof', 'fall']. */
  sciezka: (string | number)[];
  komunikat: string;
}

/**
 * Błędy dachu względem obrysu (ADR-020): dwu- i czterospadowy tylko dla prostokąta, spadek
 * jednospadowego w stronę istniejącej ściany skrajnej, okap będący wielokątem prostym; gdy
 * te są w porządku — położenie okien dachowych.
 */
export function bledyDachu(dom: ObiektZDachem): BladDachu[] {
  const roof = dom.roof;
  const obrys = obrysLokalny(dom);
  const bledy: BladDachu[] = [];
  if ((roof.type === 'gable' || roof.type === 'hip') && !czyObrysProstokatny(dom)) {
    bledy.push({
      sciezka: ['roof', 'type'],
      komunikat:
        'Dach dwuspadowy i czterospadowy — tylko dla obrysu prostokątnego; wybierz płaski albo jednospadowy',
    });
  }
  if (roof.type === 'shed') {
    if (roof.fall >= obrys.length) {
      bledy.push({
        sciezka: ['roof', 'fall'],
        komunikat: `Nie ma ściany ${roof.fall} (liczba ścian budynku: ${obrys.length})`,
      });
    } else if (!czyBokSkrajny(obrys, roof.fall)) {
      bledy.push({
        sciezka: ['roof', 'fall'],
        komunikat: 'Dach jednospadowy musi opadać w stronę ściany zewnętrznej',
      });
    }
  }
  if (!czyObrysProstokatny(dom) && roof.overhang > 0 && !czyProsty(okapLokalnie(dom))) {
    bledy.push({ sciezka: ['roof', 'overhang'], komunikat: 'Okap za duży dla kształtu budynku' });
  }
  if (bledy.length > 0) return bledy;
  return bledyOkienDachowych(dom).map(({ indeks, komunikat }) => ({
    sciezka: ['roof', 'windows', indeks],
    komunikat,
  }));
}

/*
 * Wysokości dachu (E3-02, ADR-022). Wartości pochodne w mm (liczby rzeczywiste, nie
 * zapisywane, ADR-009). `height` obiektu to wysokość ścian (wiata, altana — słupów): spód
 * dachu na zewnętrznej linii ściany. Płaszczyzna połaci o spadku k to **spód** pokrycia
 * zakotwiczony na prostej ściany k obrysu (nie na okapie) na wysokości `height`:
 * h(p) = height + tan(pitch) · d(p), d — odległość od prostej boku k mierzona do wnętrza
 * budynku (ujemna na okapie). Wszystko w układzie lokalnym obiektu, więc obrót (`rot`)
 * ani położenie (`pos`) nie zmieniają wysokości.
 */

/**
 * Grubość pokrycia dachu mierzona pionowo (mm). Założenie modelu, nie przepis (ADR-022):
 * przesunięcie pionowe zachowuje w rzucie linie kalenicy i naroży.
 */
export const GRUBOSC_DACHU: Mm = 200;

/** Obiekt z dachem i wysokością ścian (słupów): dom, garaż, budynek gospodarczy, wiata, altana. */
export type ObiektZDachemIWysokoscia = ObiektZDachem & { height: Mm };

/** Tangens nachylenia podanego w setnych stopnia. */
function tangens(pitch: SetneStopnia): number {
  return pitch === 0 ? 0 : Math.tan((pitch / 100) * (Math.PI / 180));
}

/** Wysokość płaszczyzny spodu połaci opadającej w stronę boku `spadek` w punkcie lokalnym `p`. */
function wysokoscPlaszczyzny(
  o: ObiektZDachemIWysokoscia,
  obrys: readonly Punkt[],
  spadek: number | null,
  p: Punkt,
): number {
  if (spadek === null || o.roof.type === 'flat') return o.height;
  const a = obrys[spadek];
  if (!a) return o.height;
  const [nx, ny] = normalnaBoku(obrys, spadek);
  // Normalna jest zewnętrzna — odległość do wnętrza ma znak przeciwny.
  const d = -((p[0] - a[0]) * nx + (p[1] - a[1]) * ny);
  return o.height + tangens(o.roof.pitch) * d + 0;
}

/**
 * Wysokość spodu połaci `polac` (jej płaszczyzny) nad punktem `p` w układzie lokalnym obiektu
 * (mm). Dach płaski albo połać bez spadku — `height`.
 */
export function wysokoscPolaci(
  o: ObiektZDachemIWysokoscia,
  polac: Pick<PolacDachu, 'spadek'>,
  p: Punkt,
): number {
  return wysokoscPlaszczyzny(o, obrysLokalny(o), polac.spadek, p);
}

/**
 * Spód dachu nad punktem `p` w układzie lokalnym (mm): płaski — `height`, jednospadowy —
 * jedna płaszczyzna, dwu- i czterospadowy — minimum po płaszczyznach połaci (dla prostokąta
 * to dokładnie powierzchnia dachu: kalenica i naroża leżą tam, gdzie płaszczyzny się
 * przecinają).
 */
export function wysokoscDachu(o: ObiektZDachemIWysokoscia, p: Punkt): number {
  const obrys = obrysLokalny(o);
  const spadki = polacieLokalnie(o).map(([spadek]) => spadek);
  return Math.min(...spadki.map((k) => wysokoscPlaszczyzny(o, obrys, k, p)));
}

export interface ZakresWysokosciDachu {
  /** Najniższy wierzchołek spodu połaci (mm) — okap; może być ujemny przy dużym spadku. */
  okap: number;
  /** Najwyższy wierzchołek spodu połaci (mm) — kalenica (jednospadowy: górna krawędź). */
  kalenica: number;
}

/** Najniższy i najwyższy wierzchołek spodu połaci (mm); dach płaski — oba równe `height`. */
export function zakresWysokosciDachu(o: ObiektZDachemIWysokoscia): ZakresWysokosciDachu {
  const obrys = obrysLokalny(o);
  const h = polacieLokalnie(o).flatMap(([spadek, w]) =>
    w.map((p) => wysokoscPlaszczyzny(o, obrys, spadek, p)),
  );
  return { okap: Math.min(...h), kalenica: Math.max(...h) };
}

/** Obiekt bez dachu z wysokością (np. ogrodzenie). */
export interface ObiektZWysokoscia {
  height: Mm;
}

/**
 * Wysokość całkowita obiektu nad terenem (mm): z dachem — `kalenica + GRUBOSC_DACHU` (także
 * dach płaski: `height + GRUBOSC_DACHU`, bo pokrycie leży na ścianach); bez dachu — `height`.
 */
export function wysokoscCalkowita(o: ObiektZDachemIWysokoscia | ObiektZWysokoscia): number {
  if (!('roof' in o)) return o.height;
  return zakresWysokosciDachu(o).kalenica + GRUBOSC_DACHU;
}
