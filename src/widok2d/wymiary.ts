import type { Punkt } from '@/geometria/odcinki';
import {
  boki,
  katyWewnetrzne,
  orientacja,
  polozeniePunktu,
  type Wielokat,
} from '@/geometria/wielokat';
import { formatujKat, formatujM, stopnieNaSetne } from '@/wspolne/jednostki';
import { ekranNaSwiat, swiatNaEkran, type Kamera, type Rozmiar } from './kamera';

/** Odsunięcie linii wymiarowej od boku (px) — na zewnątrz działki. */
export const ODSUNIECIE_WYMIARU = 22;
/** Odsunięcie środka etykiety od linii wymiarowej (px) — tekst stoi „nad” linią, nie na niej. */
export const ODSUNIECIE_ETYKIETY = 9;
/** Odsunięcie opisu kąta od wierzchołka (px) — do wnętrza działki. */
export const ODSUNIECIE_KATA = 26;
/** Przybliżona szerokość znaku etykiety (px) przy czcionce 11 px — do decyzji, czy etykieta się mieści. */
export const SZEROKOSC_ZNAKU = 6.5;

export interface WymiarBoku {
  indeks: number;
  /** Długość boku w mm (dokładna) i etykieta („20,80 m”). */
  dlugosc: number;
  etykieta: string;
  /** Linia wymiarowa na ekranie (px). */
  od: Punkt;
  do: Punkt;
  /** Środek etykiety (nad linią wymiarową) i kąt obrotu (stopnie, zawsze w (−90°, 90°]). */
  srodek: Punkt;
  obrot: number;
  /** Czy etykieta mieści się wzdłuż boku (inaczej jest ukrywana, żeby nie nachodziła na inne). */
  widoczna: boolean;
}

export interface KatNaroznika {
  indeks: number;
  stopnie: number;
  etykieta: string;
  pozycja: Punkt;
  /** Czy oba sąsiednie boki są na ekranie dość długie, żeby opis nie nachodził na inne. */
  widoczna: boolean;
}

/** Najkrótszy bok (px) przy narożniku, przy którym jeszcze pokazujemy opis kąta. */
export const MIN_BOK_DLA_KATA = 3 * ODSUNIECIE_KATA;

const dlugoscEkranowa = (a: Punkt, b: Punkt) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Wymiary boków wielokąta w pikselach ekranu dla danej kamery. */
export function wymiaryBokow(w: Wielokat, k: Kamera, r: Rozmiar): WymiarBoku[] {
  // Normalna zewnętrzna w świecie: w prawo od kierunku boku przy obiegu przeciwnym do zegara.
  const znak = orientacja(w) === 'zgodnie' ? -1 : 1;
  return boki(w).map(([a, b], indeks) => {
    const dlugosc = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ea = swiatNaEkran(k, r, a);
    const eb = swiatNaEkran(k, r, b);
    const px = dlugoscEkranowa(ea, eb);
    // Na ekranie oś y jest odwrócona, więc normalna (nx, ny) świata to (nx, −ny).
    const nxSwiat = znak * (b[1] - a[1]);
    const nySwiat = -znak * (b[0] - a[0]);
    const n = Math.hypot(nxSwiat, nySwiat) || 1;
    const ux = nxSwiat / n;
    const uy = -nySwiat / n;
    const nx = ux * ODSUNIECIE_WYMIARU;
    const ny = uy * ODSUNIECIE_WYMIARU;
    const od: Punkt = [ea[0] + nx, ea[1] + ny];
    const doP: Punkt = [eb[0] + nx, eb[1] + ny];
    let obrot = (Math.atan2(eb[1] - ea[1], eb[0] - ea[0]) * 180) / Math.PI;
    if (obrot > 90) obrot -= 180;
    if (obrot <= -90) obrot += 180;
    const etykieta = formatujM(Math.round(dlugosc));
    return {
      indeks,
      dlugosc,
      etykieta,
      od,
      do: doP,
      srodek: [
        (od[0] + doP[0]) / 2 + ux * ODSUNIECIE_ETYKIETY,
        (od[1] + doP[1]) / 2 + uy * ODSUNIECIE_ETYKIETY,
      ],
      obrot,
      widoczna: px >= etykieta.length * SZEROKOSC_ZNAKU + 16,
    };
  });
}

/** Kąty wewnętrzne w narożnikach z pozycją opisu (wzdłuż dwusiecznej, do wnętrza). */
export function katyNaroznikow(w: Wielokat, k: Kamera, r: Rozmiar): KatNaroznika[] {
  const katy = katyWewnetrzne(w);
  return w.map((p, indeks) => {
    const ep = swiatNaEkran(k, r, p);
    const poprzedni = swiatNaEkran(k, r, w[(indeks - 1 + w.length) % w.length] as Punkt);
    const nastepny = swiatNaEkran(k, r, w[(indeks + 1) % w.length] as Punkt);
    const u1 = jednostkowy([poprzedni[0] - ep[0], poprzedni[1] - ep[1]]);
    const u2 = jednostkowy([nastepny[0] - ep[0], nastepny[1] - ep[1]]);
    let kierunek: Punkt = jednostkowy([u1[0] + u2[0], u1[1] + u2[1]]);
    // Kąt półpełny (wierzchołek współliniowy): wektory się znoszą — prostopadle do boku.
    if (kierunek[0] === 0 && kierunek[1] === 0) kierunek = [-u2[1], u2[0]];
    // Opis ma leżeć wewnątrz działki (przy kącie wklęsłym dwusieczna wskazuje na zewnątrz).
    const wewnatrz = (d: Punkt) =>
      polozeniePunktu(
        ekranNaSwiat(k, r, [ep[0] + d[0] * ODSUNIECIE_KATA, ep[1] + d[1] * ODSUNIECIE_KATA]),
        w,
      ) === 'wewnatrz';
    if (!wewnatrz(kierunek)) kierunek = [-kierunek[0], -kierunek[1]];
    const stopnie = katy[indeks] ?? 0;
    return {
      indeks,
      stopnie,
      etykieta: formatujKat(stopnieNaSetne(stopnie)),
      pozycja: [ep[0] + kierunek[0] * ODSUNIECIE_KATA, ep[1] + kierunek[1] * ODSUNIECIE_KATA],
      widoczna:
        dlugoscEkranowa(ep, poprzedni) >= MIN_BOK_DLA_KATA &&
        dlugoscEkranowa(ep, nastepny) >= MIN_BOK_DLA_KATA,
    };
  });
}

function jednostkowy([x, y]: Punkt): Punkt {
  const d = Math.hypot(x, y);
  return d === 0 ? [0, 0] : [x / d, y / d];
}
