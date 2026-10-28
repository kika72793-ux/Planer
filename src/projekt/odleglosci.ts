import {
  najblizszePunktyOdcinkow,
  najblizszyPunktNaOdcinku,
  odlegloscPunktow,
  type Punkt,
} from '@/geometria/odcinki';
import { boki, orientacja, type Wielokat } from '@/geometria/wielokat';
import { TOLERANCJA_OBLICZEN, type Mm } from '@/wspolne/jednostki';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { czyOkragly, liniaOgrodzenia, maPolozenie, rzutObiektu, srodekObiektu } from './obiekty';
import type { Obiekt, Operacja } from './schemat';

/**
 * Odległość obiektu od boku granicy (E2-06, ADR-016): najmniejsza odległość między rzutem
 * obiektu a odcinkiem boku (koło — dokładnie: od środka minus promień). Ustawienie odległości
 * przesuwa obiekt prostopadle do boku, w głąb działki.
 */

export interface OdlegloscOdBoku {
  /** Odległość (mm, rzeczywista — ADR-009). 0, gdy obiekt dotyka boku lub go przecina. */
  odleglosc: number;
  /** Najbliższe punkty: na obiekcie i na boku (do linii wymiarowej). */
  naObiekcie: Punkt;
  naBoku: Punkt;
}

/**
 * Odległość do pokazania (całkowite mm): w dół do pełnego mm, jak wymiary odległości
 * (ADR-009) — panel i rzut pokazują to samo, nigdy więcej niż jest.
 */
export const odlegloscDoPokazania = (d: number): Mm => Math.floor(d + TOLERANCJA_OBLICZEN);

/** Odcinki obiektu (boki rzutu albo odcinki ogrodzenia). */
function odcinki(o: Obiekt): [Punkt, Punkt][] {
  if (maPolozenie(o)) return boki(rzutObiektu(o));
  const l = liniaOgrodzenia(o);
  return l.slice(1).map((p, i) => [l[i] as Punkt, p]);
}

export function odlegloscOdBoku(o: Obiekt, granica: Wielokat, bok: number): OdlegloscOdBoku | null {
  const odc = boki(granica)[bok];
  if (!odc) return null;
  const [a, b] = odc;
  if (maPolozenie(o) && czyOkragly(o)) {
    const s = srodekObiektu(o);
    const r = o.size[0] / 2;
    const q = najblizszyPunktNaOdcinku(s, a, b);
    const d = odlegloscPunktow(s, q);
    if (d <= r) return { odleglosc: 0, naObiekcie: q, naBoku: q };
    const u: Punkt = [(q[0] - s[0]) / d, (q[1] - s[1]) / d];
    return { odleglosc: d - r, naObiekcie: [s[0] + u[0] * r, s[1] + u[1] * r], naBoku: q };
  }
  let najlepszy: OdlegloscOdBoku | null = null;
  for (const [p, q] of odcinki(o)) {
    const [x, y] = najblizszePunktyOdcinkow(p, q, a, b);
    const d = odlegloscPunktow(x, y);
    if (!najlepszy || d < najlepszy.odleglosc)
      najlepszy = { odleglosc: d, naObiekcie: x, naBoku: y };
  }
  return najlepszy;
}

/** Obiekt przesunięty o (dx, dy) mm — do sprawdzenia pomiaru przed operacją. */
function przesunietyObiekt(o: Obiekt, [dx, dy]: [number, number]): Obiekt {
  if (maPolozenie(o)) return { ...o, pos: [o.pos[0] + dx, o.pos[1] + dy] };
  return { ...o, points: o.points.map(([x, y]): [number, number] => [x + dx, y + dy]) };
}

/** Jednostkowa normalna boku skierowana do wnętrza działki. */
export function normalnaDoWnetrza(granica: Wielokat, [a, b]: [Punkt, Punkt]): Punkt {
  const d = odlegloscPunktow(a, b);
  const lewa: Punkt = [-(b[1] - a[1]) / d, (b[0] - a[0]) / d];
  // Obieg przeciwny do zegara: wnętrze po lewej stronie boku.
  return orientacja(granica) === 'zgodnie' ? [-lewa[0], -lewa[1]] : lewa;
}

/** Punkty, od których mierzymy odległość od prostej boku (koło: środek, potem − r). */
function punktyRzutu(o: Obiekt): { punkty: Punkt[]; promien: number } {
  if (!maPolozenie(o)) return { punkty: liniaOgrodzenia(o), promien: 0 };
  if (czyOkragly(o)) return { punkty: [srodekObiektu(o)], promien: o.size[0] / 2 };
  return { punkty: rzutObiektu(o), promien: 0 };
}

/**
 * Operacja ustawiająca obiekt w odległości `mm` od boku `bok` granicy: przesunięcie
 * prostopadle do boku tak, by najbliższy boku punkt obiektu był od jego prostej o `mm`
 * w głąb działki. Wynik w całkowitych mm — dla boków ukośnych dokładność ±0,5 mm.
 * `null` — obiekt już jest w tej odległości (nic do zrobienia).
 */
export function operacjaOdlegloscOdBoku(
  o: Obiekt,
  granica: Wielokat,
  bok: number,
  mm: Mm,
): Wynik<Operacja | null> {
  const odc = boki(granica)[bok];
  if (!odc) return porazka(`Działka nie ma boku ${bok + 1}`);
  if (mm < 0) return porazka('Odległość nie może być ujemna');
  const n = normalnaDoWnetrza(granica, odc);
  const { punkty, promien } = punktyRzutu(o);
  const [a] = odc;
  const obecna =
    Math.min(...punkty.map((p) => (p[0] - a[0]) * n[0] + (p[1] - a[1]) * n[1])) - promien;
  const t = mm - obecna;
  const idealne: Punkt = [n[0] * t, n[1] * t];
  // Całkowite przesunięcia wokół idealnego (zaokrąglenie w dół/górę każdej składowej): wybieramy
  // to, po którym pokazana odległość to dokładnie `mm` (nigdy mniej — ADR-016), najbliższe
  // idealnemu. Brak takiego — obiekt nie leży naprzeciw boku (pomiar idzie do narożnika).
  const kandydaci: [number, number][] = [];
  for (const x of new Set([Math.floor(idealne[0]), Math.ceil(idealne[0])]))
    for (const y of new Set([Math.floor(idealne[1]), Math.ceil(idealne[1])]))
      kandydaci.push([x + 0, y + 0]);
  const pasujace = kandydaci
    .filter((d) => {
      const pomiar = odlegloscOdBoku(przesunietyObiekt(o, d), granica, bok);
      return pomiar !== null && odlegloscDoPokazania(pomiar.odleglosc) === mm;
    })
    .sort((a, b) => odlegloscPunktow(a, idealne) - odlegloscPunktow(b, idealne));
  const przesuniecie = pasujace[0];
  if (!przesuniecie) {
    return porazka(
      'Obiekt nie leży naprzeciw tego boku — odległość liczy się do narożnika działki. Przesuń obiekt albo wybierz inny bok.',
    );
  }
  if (przesuniecie[0] === 0 && przesuniecie[1] === 0) return sukces(null);
  if (maPolozenie(o)) {
    return sukces({
      type: 'move',
      id: o.id,
      to: [o.pos[0] + przesuniecie[0], o.pos[1] + przesuniecie[1]],
    });
  }
  return sukces({
    type: 'setFencePath',
    id: o.id,
    points: o.points.map(([x, y]) => [x + przesuniecie[0], y + przesuniecie[1]]),
  });
}
