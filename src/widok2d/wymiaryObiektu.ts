import {
  najblizszePunktyOdcinkow,
  odlegloscPunktow,
  punktPrzeciecia,
  type Punkt,
} from '@/geometria/odcinki';
import { boki, cosSin, polozeniePunktu, type Wielokat } from '@/geometria/wielokat';
import { liniaOgrodzenia, maPolozenie, rzutObiektu, srodekObiektu } from '@/projekt/obiekty';
import { normalnaDoWnetrza, odlegloscOdBoku } from '@/projekt/odleglosci';
import type { Obiekt } from '@/projekt/schemat';

/**
 * Wymiary zaznaczonego obiektu (E2-07, ADR-017), w mm świata:
 * - do najbliższej granicy w każdym z 4 kierunków osi obiektu (E/N/W/S w jego układzie);
 * - do najbliższego innego obiektu w każdym z 4 kierunków;
 * - łańcuch wymiarów: wzdłuż osi obiektu przez jego środek — kolejne odcinki między granicą,
 *   obiektami i granicą.
 * Liczone z położenia z podglądu, więc aktualizują się na żywo podczas przeciągania.
 */

export type Kierunek = 'E' | 'N' | 'W' | 'S';

export interface WymiarObiektu {
  od: Punkt;
  do: Punkt;
  /** Długość (mm, rzeczywista). */
  dlugosc: number;
  kierunek: Kierunek;
  cel: { rodzaj: 'granica'; bok: number } | { rodzaj: 'obiekt'; id: string };
}

export interface OdcinekLancucha {
  od: Punkt;
  do: Punkt;
  dlugosc: number;
}

/** Odcinki obiektu: boki rzutu (zamknięte) albo odcinki ogrodzenia (otwarte). */
function odcinki(o: Obiekt): [Punkt, Punkt][] {
  if (maPolozenie(o)) return boki(rzutObiektu(o));
  const l = liniaOgrodzenia(o);
  return l.slice(1).map((p, i) => [l[i] as Punkt, p]);
}

/** Osie obiektu w układzie działki: x i y lokalne (ogrodzenie — osie działki). */
function osie(o: Obiekt): [Punkt, Punkt] {
  const [c, s] = maPolozenie(o) ? cosSin(o.rot) : [1, 0];
  return [
    [c, s],
    [-s, c],
  ];
}

function srodek(o: Obiekt): Punkt {
  if (maPolozenie(o)) return srodekObiektu(o);
  const l = liniaOgrodzenia(o);
  return [l.reduce((x, p) => x + p[0], 0) / l.length, l.reduce((y, p) => y + p[1], 0) / l.length];
}

/** Kierunek wektora względem osi obiektu (największy rzut). */
function kierunekWektora(v: Punkt, [ux, uy]: [Punkt, Punkt]): Kierunek {
  const x = v[0] * ux[0] + v[1] * ux[1];
  const y = v[0] * uy[0] + v[1] * uy[1];
  if (Math.abs(x) >= Math.abs(y)) return x >= 0 ? 'E' : 'W';
  return y >= 0 ? 'N' : 'S';
}

/** Najbliższe punkty dwóch obiektów (po ich odcinkach). */
function najblizszeMiedzy(a: Obiekt, b: Obiekt): [Punkt, Punkt] | null {
  let najlepszy: [Punkt, Punkt] | null = null;
  let dMin = Infinity;
  const ob = odcinki(b);
  for (const [p, q] of odcinki(a)) {
    for (const [r, s] of ob) {
      const para = najblizszePunktyOdcinkow(p, q, r, s);
      const d = odlegloscPunktow(...para);
      if (d < dMin) {
        dMin = d;
        najlepszy = para;
      }
    }
  }
  return najlepszy;
}

/** Wymiary od obiektu do granic i sąsiednich obiektów — najbliższy w każdym kierunku. */
export function wymiaryOdObiektu(
  o: Obiekt,
  granica: Wielokat,
  obiekty: readonly Obiekt[],
): { doGranic: WymiarObiektu[]; doObiektow: WymiarObiektu[] } {
  const ox = osie(o);
  const c = srodek(o);
  const najblizszy = (lista: WymiarObiektu[]) => {
    const wynik = new Map<Kierunek, WymiarObiektu>();
    for (const w of lista) {
      const obecny = wynik.get(w.kierunek);
      if (!obecny || w.dlugosc < obecny.dlugosc) wynik.set(w.kierunek, w);
    }
    return [...wynik.values()];
  };
  const kierunekDo = (od: Punkt, d: Punkt): Kierunek =>
    // Przy zerowej odległości kierunek od środka obiektu do punktu styku.
    kierunekWektora(
      od[0] === d[0] && od[1] === d[1] ? [d[0] - c[0], d[1] - c[1]] : [d[0] - od[0], d[1] - od[1]],
      ox,
    );

  const doGranic: WymiarObiektu[] = [];
  const bokiGranicy = boki(granica);
  granica.forEach((_, bok) => {
    const p = odlegloscOdBoku(o, granica, bok);
    const odc = bokiGranicy[bok];
    if (!p || !odc) return;
    // Obiekt w granicy albo wystający poza nią: kierunek „na zewnątrz” boku — wektor od
    // środka obiektu do punktu styku (zwykle narożnika) byłby ukośny i zabrał inny kierunek.
    const n = normalnaDoWnetrza(granica, odc);
    const kierunek =
      p.odleglosc < 1 ? kierunekWektora([-n[0], -n[1]], ox) : kierunekDo(p.naObiekcie, p.naBoku);
    doGranic.push({
      od: p.naObiekcie,
      do: p.naBoku,
      dlugosc: p.odleglosc,
      kierunek,
      cel: { rodzaj: 'granica', bok },
    });
  });

  const doObiektow: WymiarObiektu[] = [];
  for (const inny of obiekty) {
    if (inny.id === o.id) continue;
    const para = najblizszeMiedzy(o, inny);
    if (!para) continue;
    const d = odlegloscPunktow(...para);
    // Obiekty nachodzące na siebie albo stykające się — bez wymiaru.
    if (d < 1) continue;
    doObiektow.push({
      od: para[0],
      do: para[1],
      dlugosc: d,
      kierunek: kierunekDo(para[0], para[1]),
      cel: { rodzaj: 'obiekt', id: inny.id },
    });
  }
  return { doGranic: najblizszy(doGranic), doObiektow: najblizszy(doObiektow) };
}

/**
 * Łańcuch wymiarów wzdłuż osi obiektu (`os` lokalna x lub y) przez jego środek: kolejne
 * odcinki między przecięciami tej linii z granicą i obrysami obiektów (także samego obiektu),
 * od granicy do granicy po obu stronach środka.
 */
export function lancuchWymiarow(
  o: Obiekt,
  granica: Wielokat,
  obiekty: readonly Obiekt[],
  os: 'x' | 'y',
): OdcinekLancucha[] {
  const [ux, uy] = osie(o);
  const u = os === 'x' ? ux : uy;
  const c = srodek(o);
  // Prosta przez środek: odcinek dłuższy niż działka (punkty daleko w obie strony).
  const zasieg = granica.reduce((m, p) => Math.max(m, odlegloscPunktow(p, c)), 0) * 2 + 1;
  const a: Punkt = [c[0] - u[0] * zasieg, c[1] - u[1] * zasieg];
  const b: Punkt = [c[0] + u[0] * zasieg, c[1] + u[1] * zasieg];
  const t = (p: Punkt) => (p[0] - c[0]) * u[0] + (p[1] - c[1]) * u[1];
  const przeciecia = (lista: [Punkt, Punkt][]) =>
    lista.flatMap(([p, q]) => {
      const x = punktPrzeciecia(a, b, p, q);
      return x ? [t(x)] : [];
    });
  const naGranicy = przeciecia(boki(granica));
  const lewa = Math.max(...naGranicy.filter((x) => x < 0), -Infinity);
  const prawa = Math.min(...naGranicy.filter((x) => x > 0), Infinity);
  // Środek poza działką albo linia nie trafia w granicę po obu stronach — bez łańcucha.
  if (
    !Number.isFinite(lewa) ||
    !Number.isFinite(prawa) ||
    polozeniePunktu(c, granica) === 'na-zewnatrz'
  )
    return [];
  const wszystkie = [lewa, prawa, ...obiekty.flatMap((x) => przeciecia(odcinki(x)))]
    .filter((x) => x >= lewa - 1e-6 && x <= prawa + 1e-6)
    .sort((x, y) => x - y);
  const punkt = (x: number): Punkt => [c[0] + u[0] * x, c[1] + u[1] * x];
  // Przecięcia bliżej niż 1 mm (narożniki, stykające się obiekty) łączymy z sąsiednim
  // ogniwem — łańcuch zostaje ciągły, a suma ogniw to dokładnie odcinek granica–granica.
  const wynik: OdcinekLancucha[] = [];
  let poczatek = lewa;
  for (const x of wszystkie) {
    if (x - poczatek < 1) continue;
    const koniec = prawa - x < 1 ? prawa : x;
    wynik.push({ od: punkt(poczatek), do: punkt(koniec), dlugosc: koniec - poczatek });
    poczatek = koniec;
    if (koniec === prawa) break;
  }
  return wynik;
}
