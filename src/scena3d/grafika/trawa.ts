import { odlegloscPunktOdcinek, type Punkt } from '@/geometria/odcinki';
import { odlegloscOdBrzegu, odsunWielokat, polozeniePunktu } from '@/geometria/wielokat';
import {
  czyOkragly,
  jestLiniowy,
  liniaOgrodzenia,
  maPolozenie,
  pienDrzewa,
  rzutObiektu,
  srodekObiektu,
} from '@/projekt/obiekty';
import type { Obiekt } from '@/projekt/schemat';
import { kolorLiniowy, type Rgb } from '@/scena3d/materialy';
import { generator } from './roslinnosc';

/**
 * Trawa blisko pieszego (E9-04). Czysty: bez Reacta, Three.js i WebGL.
 *
 * Kępki leżą w siatce komórek o boku `komorkaM` zakotwiczonej w układzie działki (mm): komórka
 * (i, j) ma co najwyżej jedną kępkę w położeniu losowanym z numeru komórki — ruch pieszego nie
 * zmienia istniejących kępek, tylko dokłada nowe z przodu. Kępki nie powstają poza działką
 * (z marginesem na obrzeże), w rzutach obiektów (budynki, nawierzchnie, zieleń, instalacje) ani
 * przy ogrodzeniach i ścianach działowych — to te same wielokąty, których używa rzut 2D
 * (`rzutObiektu`), więc trawa nie wchodzi w obrys domu.
 */

/** Odstęp kępki od brzegu działki (mm): pas obrzeża ma 150 mm. */
export const MARGINES_GRANICY = 220;
/** Odstęp od rzutu obiektu (mm): źdźbła nie wchodzą w ściany ani płyty. */
export const MARGINES_OBIEKTU = 150;
/** Odstęp od linii ogrodzenia i ściany działowej (mm). */
export const MARGINES_LINII = 150;

export interface Kepka {
  /** Środek kępki, mm w układzie działki. */
  x: number;
  y: number;
  /** Obrót wokół pionu (radiany). */
  obrot: number;
  /** Skala wysokości i szerokości (1 = wysokość geometrii kępki). */
  wysokosc: number;
  szerokosc: number;
}

interface Pole {
  min: Punkt;
  max: Punkt;
}

type Strefa =
  | { rodzaj: 'wielokat'; punkty: readonly Punkt[]; pole: Pole }
  | { rodzaj: 'kolo'; srodek: Punkt; promien: number; pole: Pole }
  | { rodzaj: 'linia'; a: Punkt; b: Punkt; pole: Pole };

function poleKola(srodek: Punkt, r: number): Pole {
  return { min: [srodek[0] - r, srodek[1] - r], max: [srodek[0] + r, srodek[1] + r] };
}

function poleWielokata(punkty: readonly Punkt[]): Pole {
  const xs = punkty.map((p) => p[0]);
  const ys = punkty.map((p) => p[1]);
  return {
    min: [Math.min(...xs), Math.min(...ys)],
    max: [Math.max(...xs), Math.max(...ys)],
  };
}

/** Strefy bez trawy dla obiektu: koło (okrągłe), wielokąt rzutu (reszta) albo odcinki linii. */
function strefyObiektu(o: Obiekt): Strefa[] {
  if (jestLiniowy(o)) {
    const linia = liniaOgrodzenia(o);
    return linia.slice(1).map((b, k): Strefa => {
      const a = linia[k] as Punkt;
      const pole = poleWielokata([a, b]);
      return {
        rodzaj: 'linia',
        a,
        b,
        pole: {
          min: [pole.min[0] - MARGINES_LINII, pole.min[1] - MARGINES_LINII],
          max: [pole.max[0] + MARGINES_LINII, pole.max[1] + MARGINES_LINII],
        },
      };
    });
  }
  if (!maPolozenie(o)) return [];
  if (o.type === 'tree') {
    // Pod koroną trawa rośnie; wykluczamy pień.
    const pien = pienDrzewa(o);
    const r = pien.srednica / 2 + MARGINES_OBIEKTU;
    return [{ rodzaj: 'kolo', srodek: pien.srodek, promien: r, pole: poleKola(pien.srodek, r) }];
  }
  if (czyOkragly(o)) {
    const srodek = srodekObiektu(o);
    const r = o.size[0] / 2 + MARGINES_OBIEKTU;
    return [{ rodzaj: 'kolo', srodek, promien: r, pole: poleKola(srodek, r) }];
  }
  const punkty = odsunWielokat(rzutObiektu(o), MARGINES_OBIEKTU);
  return [{ rodzaj: 'wielokat', punkty, pole: poleWielokata(punkty) }];
}

function wStrefie(p: Punkt, s: Strefa): boolean {
  if (p[0] < s.pole.min[0] || p[0] > s.pole.max[0] || p[1] < s.pole.min[1] || p[1] > s.pole.max[1])
    return false;
  switch (s.rodzaj) {
    case 'kolo':
      return Math.hypot(p[0] - s.srodek[0], p[1] - s.srodek[1]) <= s.promien;
    case 'linia':
      return odlegloscPunktOdcinek(p, s.a, s.b) <= MARGINES_LINII;
    case 'wielokat':
      return polozeniePunktu(p, s.punkty) !== 'na-zewnatrz';
  }
}

/** Rozmieszczenie kępek w jednym projekcie: strefy wykluczone i pamięć komórek. */
export class RozmieszczenieTrawy {
  private readonly strefy: Strefa[];
  private readonly pamiec = new Map<string, Kepka | null>();

  constructor(
    private readonly granica: readonly Punkt[],
    obiekty: readonly Obiekt[],
    /** Bok komórki (mm). */
    readonly komorkaMm: number,
  ) {
    this.strefy = obiekty.flatMap(strefyObiektu);
  }

  /** Czy w punkcie (mm) może rosnąć trawa: w działce, z dala od obrzeża i od wszystkich obiektów. */
  wolny(p: Punkt): boolean {
    if (polozeniePunktu(p, this.granica) !== 'wewnatrz') return false;
    if (odlegloscOdBrzegu(p, this.granica) < MARGINES_GRANICY) return false;
    return !this.strefy.some((s) => wStrefie(p, s));
  }

  /** Kępka komórki (i, j) albo `null`, gdy jej miejsce jest zajęte. Wynik pamiętany. */
  kepka(i: number, j: number): Kepka | null {
    const klucz = `${i},${j}`;
    const zapamietana = this.pamiec.get(klucz);
    if (zapamietana !== undefined) return zapamietana;
    const los = generator(Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ 0x9e3779b9);
    const s = this.komorkaMm;
    const x = (i + 0.08 + 0.84 * los()) * s;
    const y = (j + 0.08 + 0.84 * los()) * s;
    const kepka: Kepka | null = this.wolny([x, y])
      ? {
          x,
          y,
          obrot: los() * 2 * Math.PI,
          wysokosc: 0.65 + 0.8 * los(),
          szerokosc: 0.85 + 0.35 * los(),
        }
      : null;
    this.pamiec.set(klucz, kepka);
    return kepka;
  }

  /** Kępki w promieniu `promienM` (m) od punktu `srodek` (mm), w stałej kolejności komórek. */
  wPromieniu(srodek: Punkt, promienM: number): Kepka[] {
    const r = promienM * 1000;
    const s = this.komorkaMm;
    const od = (v: number) => Math.floor((v - r) / s);
    const doo = (v: number) => Math.floor((v + r) / s);
    const wynik: Kepka[] = [];
    for (let i = od(srodek[0]); i <= doo(srodek[0]); i++) {
      for (let j = od(srodek[1]); j <= doo(srodek[1]); j++) {
        const k = this.kepka(i, j);
        if (k && Math.hypot(k.x - srodek[0], k.y - srodek[1]) <= r) wynik.push(k);
      }
    }
    return wynik;
  }
}

/** Największa możliwa liczba kępek w promieniu (górne ograniczenie pojemności bufora instancji). */
export function maksKepek(promienM: number, komorkaM: number): number {
  const r = promienM + komorkaM;
  return Math.ceil((Math.PI * r * r) / (komorkaM * komorkaM)) + 8;
}

// --- Geometria kępki -----------------------------------------------------------------------------

export interface SiatkaKepki {
  /** Trzy liczby na wierzchołek, metry; kępka stoi na y = 0, wysokość ok. 0,25 m. */
  pozycje: Float32Array;
  kolory: Float32Array;
  trojkaty: number;
}

/** Źdźbeł w kępce; źdźbło to jeden trójkąt (nasada L, nasada P, czubek) — tanio dla procesora i GPU. */
export const ZDZBLA_W_KEPCE = 6;
const KOLOR_DOLU: Rgb = kolorLiniowy('#3d6a21');
const KOLOR_CZUBKA: Rgb = kolorLiniowy('#a3cc5a');

let kepka: SiatkaKepki | null = null;

/**
 * Siatka jednej kępki (liczona raz): sześć źdźbeł (po jednym trójkącie) rozchodzących się od środka
 * i wychylonych na zewnątrz, ciemniejszych u nasady i jaśniejszych na czubku. Jeden trójkąt na
 * źdźbło trzyma liczbę wierzchołków kępki na 18: na renderowaniu programowym (SwiftShader, e2e)
 * koszt klatki rośnie głównie z liczbą wierzchołków (zmierzone: kępka z pięcioma źdźbłami po trzy
 * trójkąty dokładała ok. +25% czasu klatki spaceru).
 */
export function siatkaKepki(): SiatkaKepki {
  if (kepka) return kepka;
  const los = generator(0x7a3f1b);
  const poz: number[] = [];
  const kol: number[] = [];
  const wierzcholek = (p: readonly [number, number, number], k: Rgb) => {
    poz.push(p[0], p[1], p[2]);
    kol.push(k[0], k[1], k[2]);
  };
  for (let k = 0; k < ZDZBLA_W_KEPCE; k++) {
    const kat = ((k + 0.4 * los()) / ZDZBLA_W_KEPCE) * 2 * Math.PI;
    const wysokosc = 0.2 + 0.12 * los();
    const wygiecie = 0.5 + 0.9 * los();
    const [ux, uz] = [Math.cos(kat), Math.sin(kat)];
    const [wx, wz] = [-uz, ux];
    const nasada = 0.025;
    const szerokosc = 0.016 + 0.006 * los();
    // Obieg nieistotny: materiał jest dwustronny.
    wierzcholek([ux * nasada - wx * szerokosc, 0, uz * nasada - wz * szerokosc], KOLOR_DOLU);
    wierzcholek([ux * nasada + wx * szerokosc, 0, uz * nasada + wz * szerokosc], KOLOR_DOLU);
    wierzcholek(
      [ux * (nasada + 0.11 * wygiecie), wysokosc, uz * (nasada + 0.11 * wygiecie)],
      KOLOR_CZUBKA,
    );
  }
  kepka = {
    pozycje: new Float32Array(poz),
    kolory: new Float32Array(kol),
    trojkaty: poz.length / 9,
  };
  return kepka;
}
