import type { Punkt } from '@/geometria/odcinki';
import { roznicaWielokatow } from '@/geometria/obszary';
import { poleObszaru } from '@/geometria/strefy';
import { naUkladDzialki, naUkladLokalny } from '@/geometria/ukladLokalny';
import {
  czyWielokatWWielokacie,
  liniaWewnetrzna,
  pole,
  poleZeZnakiem,
  type Wielokat,
} from '@/geometria/wielokat';
import { kondygnacjaSciany } from '@/projekt/kondygnacje';
import { obrysLokalny } from '@/projekt/obrys';
import type { Dom, Projekt, Schody } from '@/projekt/schemat';
import { ocenaErgonomii } from './ergonomiaSchodow';
import { pasyLamanej } from './pomieszczenia';

/**
 * Geometria schodów (ADR-039) w układzie lokalnym domu, mm całkowite (punkty zaokrąglone do mm).
 *
 * Układ schodów: oś x — kierunek biegu, y ∈ [0, szerokość]; `pos` = narożnik startu biegu
 * (pierwsze podniesienie), obrót `rot` wokół `pos`. Podniesienie k wynosi z poziomu k−1 na k;
 * stopień k (k = 1…n−1) leży na poziomie k za podniesieniem k, a podniesienie n wchodzi na
 * kondygnację wyżej. Stopni w rzucie jest więc n − 1.
 *  - proste: stopnie k po `going`;
 *  - `l`: bieg 1 = stopnie 1…split−1, spocznik kwadratowy `width`×`width` = stopień `split`,
 *    bieg 2 = stopnie split+1…n−1 w kierunku zakrętu (`turn`);
 *  - `winder`: jak `l`, ale w narożu zamiast spocznika w = min(3, n − split) stopni zabiegowych
 *    (kliny o równych kątach od wewnętrznego narożnika), liczonych w `risers`.
 * Otwór w stropie = rzut schodów (obrys sumy stopni).
 */

export type RodzajStopnia = 'prosty' | 'spocznik' | 'zabiegowy';

export interface Stopien {
  /** Numer stopnia od dołu (1…n−1). */
  nr: number;
  rodzaj: RodzajStopnia;
  /** Obrys, obieg przeciwny do ruchu wskazówek zegara. */
  wielokat: Wielokat;
}

export interface GeometriaSchodow {
  stopnie: Stopien[];
  /** Linia ruchu od startu biegu do ostatniego podniesienia (strzałka „góra” na końcu). */
  linia: Punkt[];
  /** Otwór w stropie kondygnacji wyżej (obrys rzutu schodów). */
  otwor: Wielokat;
  /** Wysokości podniesień (suma = wysokość kondygnacji ze stropem, różnią się najwyżej o 1 mm). */
  podniesieniaMm: number[];
  /** Wysokość podniesienia h (mm, zaokrąglona) i szerokość stopnia s (mm). */
  hMm: number;
  sMm: number;
}

const calk = (x: number) => Math.round(x) + 0;

function przygotuj(w: readonly Punkt[]): Wielokat {
  const bezPowtorzen = w.filter((p, i) => {
    const q = w[(i + 1) % w.length] as Punkt;
    return p[0] !== q[0] || p[1] !== q[1];
  });
  return poleZeZnakiem(bezPowtorzen) < 0 ? [...bezPowtorzen].reverse() : bezPowtorzen;
}

/** Podział wysokości na n podniesień o sumie dokładnie równej wysokości. */
export function podzielWysokosc(wysokoscMm: number, n: number): number[] {
  const baza = Math.floor(wysokoscMm / n);
  const reszta = wysokoscMm - baza * n;
  return Array.from({ length: n }, (_, i) => baza + (i < reszta ? 1 : 0));
}

const prostokat = (x0: number, y0: number, x1: number, y1: number): Punkt[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

/** Kliny zabiegowe w kwadracie [x0, x0+W] × [0, W] wokół narożnika wewnętrznego (x0, W). */
function kliny(x0: number, W: number, w: number): Punkt[][] {
  const pivot: Punkt = [x0, W];
  const trafienie = (stopnie: number): Punkt => {
    const rad = (stopnie * Math.PI) / 180;
    const [sin, cos] = [Math.sin(rad), Math.cos(rad)];
    const t = Math.min(sin > 1e-12 ? W / sin : Infinity, cos > 1e-12 ? W / cos : Infinity);
    return [x0 + t * sin, W - t * cos];
  };
  return Array.from({ length: w }, (_, k) => {
    const a = (90 * k) / w;
    const b = (90 * (k + 1)) / w;
    const rog: Punkt[] = a < 45 && b > 45 ? [[x0 + W, 0]] : [];
    return [pivot, trafienie(a), ...rog, trafienie(b)];
  });
}

/** Geometria schodów w układzie lokalnym domu; `wysokoscMm` = wysokość kondygnacji + strop. */
export function geometriaSchodow(s: Schody, wysokoscMm: number): GeometriaSchodow {
  const { width: W, going: g, risers: n } = s;
  const split = s.split ?? n;
  const zakret = s.kind !== 'straight';
  const surowe: { rodzaj: RodzajStopnia; nr: number; w: Punkt[] }[] = [];
  let linia: Punkt[];
  let otwor: Punkt[];

  if (!zakret) {
    for (let k = 1; k < n; k++) {
      surowe.push({ nr: k, rodzaj: 'prosty', w: prostokat((k - 1) * g, 0, k * g, W) });
    }
    linia = [
      [0, W / 2],
      [(n - 1) * g, W / 2],
    ];
    otwor = prostokat(0, 0, (n - 1) * g, W);
  } else {
    const x0 = (split - 1) * g;
    for (let k = 1; k < split; k++) {
      surowe.push({ nr: k, rodzaj: 'prosty', w: prostokat((k - 1) * g, 0, k * g, W) });
    }
    let pierwszyBiegu2: number;
    if (s.kind === 'l') {
      surowe.push({ nr: split, rodzaj: 'spocznik', w: prostokat(x0, 0, x0 + W, W) });
      pierwszyBiegu2 = split + 1;
    } else {
      const w = Math.min(3, n - split);
      kliny(x0, W, w).forEach((k, i) => surowe.push({ nr: split + i, rodzaj: 'zabiegowy', w: k }));
      pierwszyBiegu2 = split + w;
    }
    for (let k = pierwszyBiegu2; k < n; k++) {
      const j = k - pierwszyBiegu2;
      surowe.push({
        nr: k,
        rodzaj: 'prosty',
        w: prostokat(x0, W + j * g, x0 + W, W + (j + 1) * g),
      });
    }
    const dlugosc2 = (n - pierwszyBiegu2) * g;
    linia = [
      [0, W / 2],
      [x0 + W / 2, W / 2],
      [x0 + W / 2, W + dlugosc2],
    ];
    otwor = [
      [0, 0],
      [x0 + W, 0],
      [x0 + W, W + dlugosc2],
      [x0, W + dlugosc2],
      [x0, W],
      [0, W],
    ];
  }

  // Zakręt w prawo: odbicie względem osi biegu (y → W − y).
  const odbij = s.turn === 'right';
  const na = (p: Punkt): Punkt =>
    naUkladDzialki([calk(p[0]), calk(odbij ? W - p[1] : p[1])], s.pos, s.rot);
  const naLokalne = (p: Punkt): Punkt => {
    const q = na(p);
    return [q[0], q[1]];
  };
  const wynik: GeometriaSchodow = {
    stopnie: surowe
      .map((x) => ({ nr: x.nr, rodzaj: x.rodzaj, wielokat: przygotuj(x.w.map(naLokalne)) }))
      .sort((a, b) => a.nr - b.nr),
    linia: linia.map((p) => naLokalne(p)),
    otwor: przygotuj(otwor.map(naLokalne)),
    podniesieniaMm: podzielWysokosc(wysokoscMm, n),
    hMm: Math.round(wysokoscMm / n),
    sMm: g,
  };
  return wynik;
}

export interface OstrzezenieSchodow {
  rodzaj: 'ergonomia' | 'poza-wnetrzem' | 'kolizja-sciany';
  komunikat: string;
}

/** Najmniejsze pole nakładania się otworu ze ścianą, od którego zgłaszamy kolizję (mm²) — stała techniczna. */
const MIN_POLE_KOLIZJI = 1000;

const dm = (mm: number) => (mm / 1_000_000).toFixed(2).replace('.', ',');

/**
 * Ostrzeżenia dla schodów kondygnacji `floorId` domu: 2h + s poza zakresem (wskazówka
 * ergonomiczna, nie przepis), schody poza wnętrzem domu, otwór w stropie nachodzący na ścianę
 * działową kondygnacji wyżej. Pusta lista, gdy nie ma domu, kondygnacji albo schodów.
 */
export function ostrzezeniaSchodow(
  projekt: Projekt,
  domId: string,
  floorId: string,
  schodyId: string,
): OstrzezenieSchodow[] {
  const dom = projekt.objects.find((o) => o.id === domId);
  if (dom?.type !== 'house') return [];
  const i = dom.floors.findIndex((f) => f.id === floorId);
  const kondygnacja = dom.floors[i];
  const s = kondygnacja?.stairs.find((x) => x.id === schodyId);
  if (!kondygnacja || !s) return [];
  const H = kondygnacja.height + kondygnacja.slab;
  const g = geometriaSchodow(s, H);
  const wynik: OstrzezenieSchodow[] = [];

  const o = ocenaErgonomii(H, s.risers, s.going);
  if (!o.zgodna) {
    wynik.push({
      rodzaj: 'ergonomia',
      komunikat: `2h + s = ${o.dwaHPlusSMm} mm — ${o.kierunek === 'ponizej' ? 'poniżej' : 'powyżej'} zakresu wygodnych schodów (wskazówka ergonomiczna, nie przepis)`,
    });
  }

  const wnetrze = liniaWewnetrzna(obrysLokalny(dom as Dom), dom.wallThickness);
  if (!wnetrze || !czyWielokatWWielokacie(g.otwor, wnetrze)) {
    wynik.push({
      rodzaj: 'poza-wnetrzem',
      komunikat:
        'Schody wychodzą poza wnętrze domu (zachodzą na ścianę zewnętrzną albo poza obrys)',
    });
  }

  const wyzej = dom.floors[i + 1];
  if (wyzej) {
    const pasy = projekt.objects.flatMap((p) =>
      p.type === 'partition' && kondygnacjaSciany(p, projekt.objects) === wyzej.id
        ? pasyLamanej(
            p.points.map((q) => naUkladLokalny(q, dom.pos, dom.rot)),
            p.thickness,
          )
        : [],
    );
    const zostaje = poleObszaru(roznicaWielokatow(g.otwor, pasy));
    if (pole(g.otwor) - zostaje >= MIN_POLE_KOLIZJI) {
      wynik.push({
        rodzaj: 'kolizja-sciany',
        komunikat: `Otwór w stropie (${dm(pole(g.otwor))} m²) koliduje ze ścianą działową kondygnacji „${wyzej.name}”`,
      });
    }
  }
  return wynik;
}
