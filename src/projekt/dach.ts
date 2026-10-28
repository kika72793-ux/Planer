import type { Punkt } from '@/geometria/odcinki';
import { polozeniePunktu } from '@/geometria/wielokat';
import type { Dom, StronaSciany } from './schemat';
import { NORMALNA_LOKALNA, ukladDomu } from './sciany';

/** Obiekt z dachem: dom, garaż, budynek gospodarczy, wiata, altana. */
export type ObiektZDachem = Pick<Dom, 'id' | 'pos' | 'rot' | 'size' | 'roof'>;

/**
 * Dach w rzucie (E2-02, ADR-013): obrys okapu i połacie jako wielokąty. Wszystko liczymy
 * w układzie lokalnym domu (jak ściany), a do układu działki przechodzimy przez `ukladDomu`.
 *
 * Obrys okapu to prostokąt ścian powiększony o `overhang` z każdej strony:
 * [−o, w + o] × [−o, d + o]. Połacie (wypukłe, obieg przeciwny do ruchu wskazówek zegara):
 * - płaski, jednospadowy — jedna połać = cały obrys okapu;
 * - dwuspadowy — dwie połacie rozdzielone kalenicą w połowie obrysu (`ridge`: oś kalenicy);
 * - czterospadowy — cztery połacie o jednakowym spadku: kalenica wzdłuż dłuższego boku
 *   obrysu okapu, naroża pod 45° w rzucie; przy kwadracie dach namiotowy (4 trójkąty).
 */

export interface PolacDachu {
  /** Identyfikator: „<dom>/dach-<strona spadku>”, dla dachu płaskiego „<dom>/dach”. */
  id: string;
  /** Ściana, w stronę której połać opada; null — dach płaski. */
  spadek: StronaSciany | null;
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

function okapLokalnie(dom: ObiektZDachem): Okap {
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

/** Krawędź obrysu okapu po stronie danej ściany (lokalnie). */
function krawedzOkapu({ x0, y0, x1, y1 }: Okap, strona: StronaSciany): [Punkt, Punkt] {
  switch (strona) {
    case 'S':
      return [
        [x0, y0],
        [x1, y0],
      ];
    case 'E':
      return [
        [x1, y0],
        [x1, y1],
      ];
    case 'N':
      return [
        [x0, y1],
        [x1, y1],
      ];
    case 'W':
      return [
        [x0, y0],
        [x0, y1],
      ];
  }
}

/** Usuwa kolejne powtórzone wierzchołki (trójkąt dachu namiotowego zamiast trapezu). */
function bezPowtorzen(w: Punkt[]): Punkt[] {
  return w.filter((p, i) => {
    const q = w[(i + 1) % w.length] as Punkt;
    return p[0] !== q[0] || p[1] !== q[1];
  });
}

/** Połacie w układzie lokalnym: strona spadku (null — płaski) i wielokąt. */
function polacieLokalnie(dom: ObiektZDachem): [StronaSciany | null, Punkt[]][] {
  const k = okapLokalnie(dom);
  const { x0, y0, x1, y1 } = k;
  const roof = dom.roof;
  switch (roof.type) {
    case 'flat':
      return [[null, prostokatOkapu(k)]];
    case 'shed':
      return [[roof.fall, prostokatOkapu(k)]];
    case 'gable': {
      if (roof.ridge === 'x') {
        const ym = (y0 + y1) / 2;
        return [
          [
            'S',
            [
              [x0, y0],
              [x1, y0],
              [x1, ym],
              [x0, ym],
            ],
          ],
          [
            'N',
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
          'W',
          [
            [x0, y0],
            [xm, y0],
            [xm, y1],
            [x0, y1],
          ],
        ],
        [
          'E',
          [
            [xm, y0],
            [x1, y0],
            [x1, y1],
            [xm, y1],
          ],
        ],
      ];
    }
    case 'hip': {
      const szer = x1 - x0;
      const gl = y1 - y0;
      if (szer >= gl) {
        // Kalenica wzdłuż x na y = środek, od x0 + h do x1 − h.
        const h = gl / 2;
        const ym = y0 + h;
        const a: Punkt = [x0 + h, ym];
        const b: Punkt = [x1 - h, ym];
        return [
          ['S', bezPowtorzen([[x0, y0], [x1, y0], b, a])],
          ['E', [[x1, y0], [x1, y1], b]],
          ['N', bezPowtorzen([[x1, y1], [x0, y1], a, b])],
          ['W', [[x0, y1], [x0, y0], a]],
        ];
      }
      // Kalenica wzdłuż y na x = środek, od y0 + h do y1 − h.
      const h = szer / 2;
      const xm = x0 + h;
      const a: Punkt = [xm, y0 + h];
      const b: Punkt = [xm, y1 - h];
      return [
        ['S', [[x0, y0], [x1, y0], a]],
        ['E', [[x1, y0], [x1, y1], b, a]],
        ['N', [[x1, y1], [x0, y1], b]],
        ['W', [[x0, y0], a, b, [x0, y1]]],
      ];
    }
  }
}

/** Obrys okapu w układzie działki (prostokąt, obieg przeciwny do ruchu wskazówek zegara). */
export function obrysOkapu(dom: ObiektZDachem): Punkt[] {
  const { naDzialke } = ukladDomu(dom);
  return prostokatOkapu(okapLokalnie(dom)).map(naDzialke);
}

/** Połacie dachu z geometrią w układzie lokalnym i działki. */
export function polacieDachu(dom: ObiektZDachem): PolacDachu[] {
  const { obroc, naDzialke } = ukladDomu(dom);
  const k = okapLokalnie(dom);
  return polacieLokalnie(dom).map(([spadek, lokalnie]) => {
    const okap = spadek ? krawedzOkapu(k, spadek) : null;
    return {
      id: spadek ? `${dom.id}/dach-${spadek}` : `${dom.id}/dach`,
      spadek,
      lokalnie,
      naDzialce: lokalnie.map(naDzialke),
      kierunekSpadku: spadek ? obroc(NORMALNA_LOKALNA[spadek]) : null,
      okap: okap ? [naDzialke(okap[0]), naDzialke(okap[1])] : null,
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

/** Indeks połaci, na której okno leży w całości (połacie są wypukłe), albo −1. */
function indeksPolaciOkna(polacie: [StronaSciany | null, Punkt[]][], narozniki: Punkt[]): number {
  return polacie.findIndex(([, w]) =>
    narozniki.every((p) => polozeniePunktu(p, w) !== 'na-zewnatrz'),
  );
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
  const okap = prostokatOkapu(okapLokalnie(dom));
  return dom.roof.windows.flatMap((okno, indeks) => {
    const narozniki = naroznikiOkna(okno);
    if (indeksPolaciOkna(polacie, narozniki) >= 0) return [];
    const komunikat = narozniki.every((p) => polozeniePunktu(p, okap) !== 'na-zewnatrz')
      ? `Okno dachowe „${okno.id}” leży na dwóch połaciach (przecina kalenicę albo naroże)`
      : `Okno dachowe „${okno.id}” wychodzi poza dach`;
    return [{ indeks, komunikat }];
  });
}
