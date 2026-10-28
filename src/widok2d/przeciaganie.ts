import { najblizszyPunktNaOdcinku, odlegloscPunktow, type Punkt } from '@/geometria/odcinki';
import { boki } from '@/geometria/wielokat';
import {
  czyOkragly,
  liniaOgrodzenia,
  maPolozenie,
  rzutObiektu,
  srodekObiektu,
} from '@/projekt/obiekty';
import type { Obiekt, Operacja } from '@/projekt/schemat';
import type { Mm, SetneStopnia } from '@/wspolne/jednostki';

/**
 * Przeciąganie i obracanie obiektów (E2-05, ADR-015). Podczas gestu widok pokazuje podgląd;
 * po puszczeniu powstaje **jedna** operacja (`move`, `rotate` albo `setFencePath`).
 *
 * Przesunięcie:
 * 1. narożnik obiektu blisko narożnika innego obiektu lub granicy → dokładnie do niego;
 * 2. narożnik blisko krawędzi (albo narożnik celu blisko krawędzi obiektu) → do krawędzi;
 * 3. inaczej przesunięcie jest wielokrotnością kroku siatki (5 cm, z Shiftem 1 cm) — obiekt
 *    zmienia położenie dokładnie o krok, zachowując położenie względem siatki.
 * Wynik zaokrąglamy do 1 mm (dane projektu są całkowite, ADR-001).
 */

export const KROK_PRZESUNIECIA: Mm = 50;
export const KROK_PRZESUNIECIA_DOKLADNY: Mm = 10;
/** Krok obrotu: 1°. */
export const KROK_OBROTU: SetneStopnia = 100;
/** Kierunek boku granicy przyciąga obrót w promieniu 3°. */
export const TOLERANCJA_KIERUNKU: SetneStopnia = 300;

export type RodzajPrzyciagniecia = 'naroznik' | 'krawedz' | 'siatka';

export interface Przyciagniecie {
  rodzaj: RodzajPrzyciagniecia;
  /** Punkt, do którego przyciągnięto (dla narożnika i krawędzi). */
  punkt: Punkt | null;
}

export interface WynikPrzesuniecia {
  /** Przesunięcie w całkowitych mm. */
  przesuniecie: [number, number];
  przyciagniecie: Przyciagniecie;
}

/**
 * Punkty charakterystyczne obiektu: narożniki rzutu, punkty ogrodzenia; koło — środek i 4
 * punkty skrajne (nie wierzchołki 64-kąta, które nie są niczym dla użytkownika).
 */
export function punktyObiektu(o: Obiekt): Punkt[] {
  if (!maPolozenie(o)) return liniaOgrodzenia(o);
  if (!czyOkragly(o)) return rzutObiektu(o);
  const [x, y] = srodekObiektu(o);
  const r = o.size[0] / 2;
  return [
    [x, y],
    [x + r, y],
    [x, y + r],
    [x - r, y],
    [x, y - r],
  ];
}

/** Odcinki obiektu: boki rzutu (zamknięte) albo odcinki ogrodzenia (otwarte). */
export function odcinkiObiektu(o: Obiekt): [Punkt, Punkt][] {
  if (maPolozenie(o)) return boki(rzutObiektu(o));
  const l = liniaOgrodzenia(o);
  return l.slice(1).map((p, i) => [l[i] as Punkt, p]);
}

/** Cele przyciągania: punkty i odcinki innych obiektów oraz granicy działki. */
export interface CelePrzyciagania {
  punkty: Punkt[];
  odcinki: [Punkt, Punkt][];
}

export function celePrzyciagania(
  obiekty: readonly Obiekt[],
  pomin: string,
  granica: readonly Punkt[],
): CelePrzyciagania {
  const inne = obiekty.filter((o) => o.id !== pomin);
  return {
    punkty: [...granica.map(([x, y]): Punkt => [x, y]), ...inne.flatMap(punktyObiektu)],
    odcinki: [...boki([...granica]), ...inne.flatMap(odcinkiObiektu)],
  };
}

const przesun = ([x, y]: Punkt, [dx, dy]: Punkt): Punkt => [x + dx, y + dy];
const doMm = ([x, y]: Punkt): [number, number] => [Math.round(x) + 0, Math.round(y) + 0];

/**
 * Odległość (mm), poniżej której cel uznajemy za dotykany już na początku gestu — taki cel nie
 * przyciąga (inaczej obiektu przy granicy czy ścianie nie dałoby się odsunąć o mały krok).
 */
const STYK = 0.5;

const odlegloscOdOdcinka = (p: Punkt, [a, b]: [Punkt, Punkt]) =>
  odlegloscPunktow(p, najblizszyPunktNaOdcinku(p, a, b));

const jednostkowy = ([a, b]: [Punkt, Punkt]): Punkt => {
  const d = odlegloscPunktow(a, b) || 1;
  return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
};

/**
 * Przyciągnięte przesunięcie obiektu. `surowe` — przesunięcie wskaźnika w mm świata;
 * `tolerancja` — promień przyciągania w mm (kilka px ekranu podzielone przez skalę).
 */
export function przyciagnijPrzesuniecie(
  o: Obiekt,
  surowe: Punkt,
  cele: CelePrzyciagania,
  krok: Mm,
  tolerancja: number,
): WynikPrzesuniecia {
  const doKroku = (v: number) => Math.round(v / krok) * krok + 0;
  const poczatkowe = punktyObiektu(o);
  const odcinkiPoczatkowe = odcinkiObiektu(o);
  const punkty = poczatkowe.map((p) => przesun(p, surowe));
  const odcinki = odcinkiPoczatkowe.map(([a, b]): [Punkt, Punkt] => [
    przesun(a, surowe),
    przesun(b, surowe),
  ]);

  // 1. Narożnik do narożnika (z pominięciem par stykających się na początku gestu).
  let najlepszy: { korekta: Punkt; d: number; punkt: Punkt } | null = null;
  punkty.forEach((p, i) => {
    for (const c of cele.punkty) {
      if (odlegloscPunktow(poczatkowe[i] as Punkt, c) <= STYK) continue;
      const d = odlegloscPunktow(p, c);
      if (d <= tolerancja && (!najlepszy || d < najlepszy.d)) {
        najlepszy = { korekta: [c[0] - p[0], c[1] - p[1]], d, punkt: c };
      }
    }
  });
  if (najlepszy) {
    const { korekta, punkt } = najlepszy;
    return {
      przesuniecie: doMm(przesun(surowe, korekta)),
      przyciagniecie: { rodzaj: 'naroznik', punkt },
    };
  }

  // 2. Narożnik obiektu do krawędzi celu albo narożnik celu do krawędzi obiektu. Korekta jest
  //    prostopadła do krawędzi; wzdłuż krawędzi przesunięcie idzie po kroku siatki.
  let krawedz: { korekta: Punkt; d: number; punkt: Punkt; kierunek: Punkt } | null = null;
  punkty.forEach((p, i) => {
    for (const odc of cele.odcinki) {
      if (odlegloscOdOdcinka(poczatkowe[i] as Punkt, odc) <= STYK) continue;
      const q = najblizszyPunktNaOdcinku(p, odc[0], odc[1]);
      const d = odlegloscPunktow(p, q);
      if (d <= tolerancja && (!krawedz || d < krawedz.d)) {
        krawedz = { korekta: [q[0] - p[0], q[1] - p[1]], d, punkt: q, kierunek: jednostkowy(odc) };
      }
    }
  });
  for (const c of cele.punkty) {
    odcinki.forEach((odc, j) => {
      if (odlegloscOdOdcinka(c, odcinkiPoczatkowe[j] as [Punkt, Punkt]) <= STYK) return;
      const q = najblizszyPunktNaOdcinku(c, odc[0], odc[1]);
      const d = odlegloscPunktow(c, q);
      if (d <= tolerancja && (!krawedz || d < krawedz.d)) {
        krawedz = { korekta: [c[0] - q[0], c[1] - q[1]], d, punkt: c, kierunek: jednostkowy(odc) };
      }
    });
  }
  if (krawedz) {
    const { korekta, punkt, kierunek: u } = krawedz;
    const wzdluz = surowe[0] * u[0] + surowe[1] * u[1];
    const poprawka = doKroku(wzdluz) - wzdluz;
    return {
      przesuniecie: doMm([
        surowe[0] + korekta[0] + u[0] * poprawka,
        surowe[1] + korekta[1] + u[1] * poprawka,
      ]),
      przyciagniecie: { rodzaj: 'krawedz', punkt },
    };
  }

  // 3. Siatka: przesunięcie o wielokrotność kroku.
  return {
    przesuniecie: [doKroku(surowe[0]), doKroku(surowe[1])],
    przyciagniecie: { rodzaj: 'siatka', punkt: null },
  };
}

/** Operacja przesunięcia obiektu o (dx, dy) mm — `move` albo `setFencePath` dla ogrodzenia. */
export function operacjaPrzesuniecia(o: Obiekt, [dx, dy]: [number, number]): Operacja {
  if (maPolozenie(o)) return { type: 'move', id: o.id, to: [o.pos[0] + dx, o.pos[1] + dy] };
  return { type: 'setFencePath', id: o.id, points: o.points.map(([x, y]) => [x + dx, y + dy]) };
}

/** Obiekt przesunięty o (dx, dy) — do podglądu w trakcie przeciągania. */
export function obiektPrzesuniety(o: Obiekt, [dx, dy]: [number, number]): Obiekt {
  if (maPolozenie(o)) return { ...o, pos: [o.pos[0] + dx, o.pos[1] + dy] };
  return { ...o, points: o.points.map(([x, y]): [number, number] => [x + dx, y + dy]) };
}

const naPelnyKat = (k: number) => ((Math.round(k) % 36_000) + 36_000) % 36_000;

/** Kierunek odcinka w setnych stopnia (od osi x, przeciwnie do zegara), bez zaokrąglenia. */
const kierunek = (a: Punkt, b: Punkt) => (Math.atan2(b[1] - a[1], b[0] - a[0]) * 18_000) / Math.PI;

/** Najmniejsza różnica kątów modulo `okres` (setne stopnia). */
function roznica(a: number, b: number, okres: number): number {
  const d = (((a - b) % okres) + okres) % okres;
  return Math.min(d, okres - d);
}

export interface WynikObrotu {
  rot: SetneStopnia;
  /** Czy przyciągnięto do kierunku boku granicy (wtedy bok obiektu jest z nim równoległy). */
  doGranicy: boolean;
}

/**
 * Przyciągnięty obrót: do kierunku najbliższego boku granicy (bok obiektu równoległy lub
 * prostopadły do niego, w promieniu TOLERANCJA_KIERUNKU), inaczej do pełnych stopni.
 * `srodek` — punkt obiektu, od którego szukamy najbliższego boku.
 */
export function przyciagnijObrot(
  surowy: number,
  srodek: Punkt,
  granica: readonly Punkt[],
): WynikObrotu {
  let najblizszy: [Punkt, Punkt] | null = null;
  let dMin = Infinity;
  for (const [a, b] of boki([...granica])) {
    const d = odlegloscPunktow(srodek, najblizszyPunktNaOdcinku(srodek, a, b));
    if (d < dMin) {
      dMin = d;
      najblizszy = [a, b];
    }
  }
  if (najblizszy) {
    const k = kierunek(...najblizszy);
    if (roznica(surowy, k, 9000) <= TOLERANCJA_KIERUNKU) {
      // Najbliższa z czterech orientacji równoległych/prostopadłych do boku.
      const kandydaci = [0, 9000, 18_000, 27_000].map((d) => k + d);
      const cel = kandydaci.reduce((x, y) =>
        roznica(surowy, y, 36_000) < roznica(surowy, x, 36_000) ? y : x,
      );
      return { rot: naPelnyKat(cel), doGranicy: true };
    }
  }
  return { rot: naPelnyKat(Math.round(surowy / KROK_OBROTU) * KROK_OBROTU), doGranicy: false };
}

/** Kierunek przeciągania bliższy osi niż 5° traktujemy jak oś (wpis „1,5” → dokładnie 1500 mm). */
const PROG_OSI = (5 * Math.PI) / 180;

/**
 * Przesunięcie o długość wpisaną w trakcie przeciągania (E2-06): w kierunku dotychczasowego
 * ruchu wskaźnika, a gdy ten jest bliski osi x lub y — dokładnie wzdłuż osi. Wynik w mm;
 * null — wskaźnik jeszcze się nie ruszył (kierunek nieznany).
 */
export function przesuniecieODlugosc(surowe: Punkt, dlugosc: Mm): [number, number] | null {
  const d = Math.hypot(surowe[0], surowe[1]);
  if (d < 1e-9) return null;
  let kat = Math.atan2(surowe[1], surowe[0]);
  const najblizszaOs = Math.round(kat / (Math.PI / 2)) * (Math.PI / 2);
  if (Math.abs(kat - najblizszaOs) <= PROG_OSI) kat = najblizszaOs;
  const os = Math.round(kat / (Math.PI / 2));
  // Dokładnie wzdłuż osi (bez błędu cos/sin).
  if (kat === najblizszaOs) {
    const [x, y] = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ][((os % 4) + 4) % 4] as [number, number];
    return [x * dlugosc + 0, y * dlugosc + 0];
  }
  return [Math.round(Math.cos(kat) * dlugosc) + 0, Math.round(Math.sin(kat) * dlugosc) + 0];
}
