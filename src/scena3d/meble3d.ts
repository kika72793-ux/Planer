import type { Punkt } from '@/geometria/odcinki';
import { cosSin } from '@/geometria/wielokat';
import { poziomyKondygnacji } from '@/projekt/kondygnacje';
import type { ObiektTypu } from '@/projekt/obiekty';
import type { Mebel, Obiekt } from '@/projekt/schemat';
import { ukladDomu } from '@/projekt/sciany';
import type { ElementBryly, KatalogMebli, PozycjaMebla } from '@/wnetrza/katalogMebli';
import { kolorMebla as kolorMeblaStylu } from '@/wnetrza/style';
import { indeksRodzaju, type NazwaRodzaju } from './grafika/powierzchnie';
import { indeksPrzyciecia } from './kondygnacje3d';
import { kolorLiniowy, type Rgb } from './materialy';
import type { SiatkaObiektu } from './siatka';
import { mmNaScene } from './uklad';

/**
 * Meble w 3D (E15-01e, ADR-040). Czysty moduł (bez Reacta i WebGL): jedna scalona siatka `meble` na dom
 * z zakresami trójkątów per mebel. Szablon bryły (w mm, w układzie mebla) powstaje raz per
 * (`catalogId`, `size`, `mirror`) z danych katalogu; wstawienie to obrót, przesunięcie i zamiana mm → m
 * (`mmNaScene` z `uklad.ts`). Nieznany `catalogId` (albo brak katalogu) to prostopadłościan `size`
 * w rodzaju neutralnym. Siatka domu o meblach nic nie wie — przesunięcie mebla jej nie przebudowuje.
 */

/** Wyłącznik bez wdrożenia: `false` — scena nie rysuje mebli (niezależnie od poziomu jakości). */
export const MEBLE_WLACZONE = true;

type Dom = ObiektTypu<'house'>;

/** Kolor mebla bez katalogu i bez `color` (neutralny jasnoszary). */
export const KOLOR_NIEZNANEGO_MEBLA = '#b8b8b8';

/** Zakres trójkątów jednego mebla w siatce domu (`od` — indeks pierwszego trójkąta). */
export interface ZakresMebla {
  id: string;
  catalogId: string;
  kondygnacja: string;
  od: number;
  liczba: number;
}

export interface SiatkaMebli {
  /** Jedna część `meble` obejmująca wszystkie trójkąty. */
  siatka: SiatkaObiektu;
  /** Rosnąco po `od`, rozłączne, bez przerw. */
  zakresy: ZakresMebla[];
}

/** Szablon bryły: wierzchołki w mm w układzie mebla (po skali i odbiciu), obieg przeciwny do zegara. */
interface Szablon {
  trojkaty: number;
  pozycje: Float32Array;
  /** Liniowe RGB stałe; dla trójkątów `kolorowane` ignorowane. */
  kolory: Float32Array;
  /** Indeksy trójkątów w kolorze mebla (`kolorowana`), rosnąco. */
  kolorowane: Uint32Array;
  /** Rodzaj powierzchni na wierzchołek (po trzy na trójkąt) — kopiowany hurtem. */
  rodzaje: Float32Array;
}

const NEUTRALNY = 'neutralny';

/** Indeks rodzaju po nazwie z katalogu; nieznana nazwa → 0 (neutralny). */
const rodzajPoNazwie = (nazwa: string): number => {
  if (nazwa === NEUTRALNY) return 0;
  const i = indeksRodzaju(nazwa as NazwaRodzaju);
  return i < 0 ? 0 : i;
};

class Zbieracz {
  pozycje: number[] = [];
  kolory: number[] = [];
  kolorowane: number[] = [];
  rodzaje: number[] = [];

  constructor(private readonly skala: readonly [number, number, number]) {}

  trojkat(
    a: readonly number[],
    b: readonly number[],
    c: readonly number[],
    kolor: Rgb,
    kolorowany: boolean,
    rodzaj: number,
  ): void {
    for (const p of [a, b, c]) {
      this.pozycje.push(
        (p[0] as number) * this.skala[0],
        (p[1] as number) * this.skala[1],
        (p[2] as number) * this.skala[2],
      );
      this.kolory.push(kolor[0], kolor[1], kolor[2]);
    }
    this.kolorowane.push(kolorowany ? 1 : 0);
    this.rodzaje.push(rodzaj);
  }

  czworokat(
    [a, b, c, d]: readonly [number[], number[], number[], number[]],
    kolor: Rgb,
    kolorowany: boolean,
    rodzaj: number,
  ): void {
    this.trojkat(a, b, c, kolor, kolorowany, rodzaj);
    this.trojkat(a, c, d, kolor, kolorowany, rodzaj);
  }
}

const CZARNY: Rgb = [0, 0, 0];

function dodajProstopadloscian(
  z: Zbieracz,
  [x0, y0, z0]: readonly number[],
  [x1, y1, z1]: readonly number[],
  kolor: Rgb,
  kolorowany: boolean,
  rodzaj: number,
): void {
  const q = (a: [number[], number[], number[], number[]]) =>
    z.czworokat(a, kolor, kolorowany, rodzaj);
  const [a, b, c, d, e, f, g, h] = [
    [x0, y0, z0],
    [x1, y0, z0],
    [x1, y1, z0],
    [x0, y1, z0],
    [x0, y0, z1],
    [x1, y0, z1],
    [x1, y1, z1],
    [x0, y1, z1],
  ] as [number[], number[], number[], number[], number[], number[], number[], number[]];
  q([a, d, c, b]); // dół (−z)
  q([e, f, g, h]); // góra (+z)
  q([a, b, f, e]); // −y
  q([c, d, h, g]); // +y
  q([b, c, g, f]); // +x
  q([d, a, e, h]); // −x
}

function dodajWalec(
  z: Zbieracz,
  e: Extract<ElementBryly, { ksztalt: 'walec' }>,
  kolor: Rgb,
  kolorowany: boolean,
  rodzaj: number,
): void {
  // `srodek` to współrzędne w płaszczyźnie prostopadłej do osi: (x, y) dla z, (y, z) dla x, (x, z) dla y.
  // (p, q, t) dla z i x to cykliczne permutacje (x, y, z) — obieg zostaje; dla y mamy (x, z, y), czyli
  // lustro, więc obieg trójkątów odwracamy.
  const xyz = (p: number, q: number, t: number): number[] =>
    e.os === 'z' ? [p, q, t] : e.os === 'x' ? [t, p, q] : [p, t, q];
  const odwroc = e.os === 'y';
  const tr = (a: number[], b: number[], c: number[]) =>
    odwroc
      ? z.trojkat(a, c, b, kolor, kolorowany, rodzaj)
      : z.trojkat(a, b, c, kolor, kolorowany, rodzaj);
  const [a, b] = e.srodek;
  const n = e.segmenty;
  const pierscien = Array.from({ length: n }, (_, i) => {
    const kat = (2 * Math.PI * i) / n;
    return [a + e.promien * Math.cos(kat), b + e.promien * Math.sin(kat)] as const;
  });
  const dol = xyz(a, b, e.od);
  const gora = xyz(a, b, e.do);
  for (let i = 0; i < n; i++) {
    const p = pierscien[i] as readonly [number, number];
    const r = pierscien[(i + 1) % n] as readonly [number, number];
    const [d0, d1, g1, g0] = [
      xyz(p[0], p[1], e.od),
      xyz(r[0], r[1], e.od),
      xyz(r[0], r[1], e.do),
      xyz(p[0], p[1], e.do),
    ];
    tr(d0, d1, g1);
    tr(d0, g1, g0);
    tr(gora, g0, g1);
    tr(dol, d1, d0);
  }
}

function szablonZBryly(
  bryla: readonly ElementBryly[],
  wymiary: readonly [number, number, number],
  size: readonly [number, number, number],
  mirror: boolean,
): Szablon {
  const z = new Zbieracz([size[0] / wymiary[0], size[1] / wymiary[1], size[2] / wymiary[2]]);
  for (const e of bryla) {
    const kolorowany = e.kolorowana === true;
    const kolor = kolorowany || e.kolor === undefined ? CZARNY : kolorLiniowy(e.kolor);
    const rodzaj = rodzajPoNazwie(e.rodzaj);
    if (e.ksztalt === 'prostopadloscian') {
      dodajProstopadloscian(z, e.od, e.do, kolor, kolorowany, rodzaj);
    } else {
      dodajWalec(z, e, kolor, kolorowany, rodzaj);
    }
  }
  return zbudujSzablon(z, size[0], mirror);
}

function zbudujSzablon(z: Zbieracz, szerokosc: number, mirror: boolean): Szablon {
  const trojkaty = z.rodzaje.length;
  const pozycje = Float32Array.from(z.pozycje);
  const kolory = Float32Array.from(z.kolory);
  if (mirror) {
    // Odbicie względem x = szerokość / 2 odwraca obieg trójkątów: zamieniamy wierzchołki 2 i 3.
    for (let t = 0; t < trojkaty; t++) {
      for (let w = 0; w < 3; w++)
        pozycje[9 * t + 3 * w] = szerokosc - (pozycje[9 * t + 3 * w] as number);
      for (let k = 0; k < 3; k++) {
        const p = 9 * t + 3 + k;
        const r = 9 * t + 6 + k;
        const tmp = pozycje[p] as number;
        pozycje[p] = pozycje[r] as number;
        pozycje[r] = tmp;
        const kp = kolory[p] as number;
        kolory[p] = kolory[r] as number;
        kolory[r] = kp;
      }
    }
  }
  return {
    trojkaty,
    pozycje,
    kolory,
    kolorowane: Uint32Array.from(z.kolorowane.flatMap((k, t) => (k === 1 ? [t] : []))),
    rodzaje: Float32Array.from(z.rodzaje.flatMap((r) => [r, r, r])),
  };
}

const szablonyKatalogow = new WeakMap<KatalogMebli, Map<string, Szablon>>();
const szablonyNieznanych = new Map<string, Szablon>();
/**
 * Górna granica wpisów pamięci szablonów i kolorów: klucz zawiera rozmiar i kolor, więc edycja (suwak
 * koloru, zmiana wymiarów) dokłada wpisy — po przekroczeniu pamięć jest czyszczona (recenzja etapu 15).
 */
const LIMIT_PAMIECI = 512;
const zapamietaj = <K, V>(pamiec: Map<K, V>, klucz: K, wartosc: V) => {
  if (pamiec.size >= LIMIT_PAMIECI) pamiec.clear();
  pamiec.set(klucz, wartosc);
};

/** Szablon mebla: z katalogu albo prostopadłościan `size` (nieznany `catalogId`, brak katalogu). */
export function szablonMebla(
  katalog: KatalogMebli | null,
  m: Pick<Mebel, 'catalogId' | 'size' | 'mirror'>,
): { szablon: Szablon; pozycja: PozycjaMebla | undefined } {
  const pozycja = katalog?.pozycje.find((p) => p.id === m.catalogId);
  const mirror = m.mirror === true;
  const klucz = `${m.catalogId}|${m.size.join(',')}|${mirror ? 1 : 0}`;
  let pamiec: Map<string, Szablon>;
  if (katalog && pozycja) {
    pamiec = szablonyKatalogow.get(katalog) ?? new Map();
    szablonyKatalogow.set(katalog, pamiec);
  } else {
    pamiec = szablonyNieznanych;
  }
  let szablon = pamiec.get(klucz);
  if (!szablon) {
    szablon = pozycja
      ? szablonZBryly(pozycja.bryla, pozycja.wymiary, m.size, mirror)
      : szablonZBryly(
          [
            {
              ksztalt: 'prostopadloscian',
              od: [0, 0, 0],
              do: [m.size[0], m.size[1], m.size[2]],
              rodzaj: NEUTRALNY,
              kolorowana: true,
            },
          ],
          m.size,
          m.size,
          mirror,
        );
    zapamietaj(pamiec, klucz, szablon);
  }
  return { szablon, pozycja };
}

const kolory = new Map<string, Rgb>();
const liniowy = (hex: string): Rgb => {
  let k = kolory.get(hex);
  if (!k) {
    k = kolorLiniowy(hex);
    zapamietaj(kolory, hex, k);
  }
  return k;
};

/** Meble kondygnacji widoczne w widoku „Pokaż do” (`doKondygnacji`): kondygnacje od dołu do wybranej włącznie. */
function meblePoKondygnacjach(
  dom: Dom,
  doKondygnacji: string | null | undefined,
): { mebel: Mebel; kondygnacja: string; poziom: number }[] {
  const przyciecie = indeksPrzyciecia(dom, doKondygnacji);
  const poziomy = poziomyKondygnacji(dom.floors);
  const wynik: { mebel: Mebel; kondygnacja: string; poziom: number }[] = [];
  dom.floors.forEach((f, i) => {
    if (przyciecie !== null && i > przyciecie) return;
    for (const mebel of f.furniture) {
      wynik.push({ mebel, kondygnacja: f.id, poziom: poziomy[i] ?? 0 });
    }
  });
  return wynik;
}

/** Czy dom ma jakikolwiek mebel (bez budowania siatki). */
export const domMaMeble = (dom: Dom): boolean => dom.floors.some((f) => f.furniture.length > 0);

export interface OpcjeMebli {
  /** „Pokaż do”: id kondygnacji albo null (wszystkie); wyższe kondygnacje są ukrywane. */
  doKondygnacji?: string | null;
}

/**
 * Scalona siatka mebli domu w metrach w układzie sceny względem `srodek` (mm). Mebel stoi na posadzce
 * swojej kondygnacji (`poziomyKondygnacji`), `size[2]` to jego wysokość. Kolor elementów `kolorowana`:
 * `color` mebla, inaczej kolor roli ze stylu domu (`interiorStyle`), inaczej `kolorDomyslny` pozycji. Brak mebli → `null`.
 */
export function siatkaMebli(
  dom: Dom,
  srodek: Punkt,
  katalog: KatalogMebli | null,
  opcje: OpcjeMebli = {},
): SiatkaMebli | null {
  const lista = meblePoKondygnacjach(dom, opcje.doKondygnacji).map((w) => ({
    ...w,
    ...szablonMebla(katalog, w.mebel),
  }));
  if (lista.length === 0) return null;
  const razem = lista.reduce((s, w) => s + w.szablon.trojkaty, 0);
  const pozycje = new Float32Array(razem * 9);
  const kol = new Float32Array(razem * 9);
  const powierzchnie = new Float32Array(razem * 3);
  const zakresy: ZakresMebla[] = [];
  const { naDzialke } = ukladDomu(dom);
  let t0 = 0;
  for (const { mebel, kondygnacja, poziom, szablon, pozycja } of lista) {
    const [ox, oy] = naDzialke(mebel.pos);
    const [c, s] = cosSin(dom.rot + mebel.rot);
    const [wx, wy] = [ox - srodek[0], oy - srodek[1]];
    // Kolor: własny → styl domu → katalog (E15-03b); nieznana pozycja — neutralny szary sceny.
    const kolorMebla = liniowy(
      mebel.color ??
        (pozycja
          ? kolorMeblaStylu(mebel, pozycja, dom.interiorStyle).kolor
          : KOLOR_NIEZNANEGO_MEBLA),
    );
    const sp = szablon.pozycje;
    // Wierzchołki: obrót, przesunięcie i metry. Kolory i rodzaje kopiujemy hurtem, potem barwimy kolorowane.
    for (let i = 0, j = 9 * t0; i < sp.length; i += 3, j += 3) {
      const u = sp[i] as number;
      const v = sp[i + 1] as number;
      pozycje[j] = mmNaScene(wx + u * c - v * s);
      pozycje[j + 1] = mmNaScene(poziom + (sp[i + 2] as number));
      pozycje[j + 2] = -mmNaScene(wy + u * s + v * c) + 0;
    }
    kol.set(szablon.kolory, 9 * t0);
    powierzchnie.set(szablon.rodzaje, 3 * t0);
    for (const t of szablon.kolorowane) {
      for (let j = 9 * (t0 + t), k = j + 9; j < k; j += 3) {
        kol[j] = kolorMebla[0];
        kol[j + 1] = kolorMebla[1];
        kol[j + 2] = kolorMebla[2];
      }
    }
    zakresy.push({
      id: mebel.id,
      catalogId: mebel.catalogId,
      kondygnacja,
      od: t0,
      liczba: szablon.trojkaty,
    });
    t0 += szablon.trojkaty;
  }
  return {
    siatka: {
      pozycje,
      kolory: kol,
      powierzchnie,
      czesci: [{ nazwa: 'meble', od: 0, liczba: razem }],
    },
    zakresy,
  };
}

export interface ObwiedniaMebla {
  min: [number, number, number];
  max: [number, number, number];
}

/** Prostopadłościany mebli (metry, układ sceny) wprost z pozycji wierzchołków scalonej siatki. */
export function obwiednieMebli(
  pozycje: ArrayLike<number>,
  zakresy: readonly Pick<ZakresMebla, 'id' | 'od' | 'liczba'>[],
): Record<string, ObwiedniaMebla> {
  const wynik: Record<string, ObwiedniaMebla> = {};
  for (const z of zakresy) {
    const min: [number, number, number] = [Infinity, Infinity, Infinity];
    const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (let i = z.od * 9; i < (z.od + z.liczba) * 9; i += 3) {
      for (let k = 0; k < 3; k++) {
        const v = pozycje[i + k] as number;
        if (v < (min[k] as number)) min[k] = v;
        if (v > (max[k] as number)) max[k] = v;
      }
    }
    wynik[z.id] = { min, max };
  }
  return wynik;
}

/**
 * Id mebla trafionego trójkątem `faceIndex` siatki mebli (`userData.zakresyMebli`: rosnące po `od`);
 * brak zakresów, zły indeks albo trójkąt poza meblami → `null`.
 */
export function idMeblaTrafienia(
  userData: Readonly<Record<string, unknown>>,
  faceIndex: number | undefined,
): string | null {
  const zakresy = userData['zakresyMebli'];
  if (!Array.isArray(zakresy) || faceIndex === undefined || !Number.isInteger(faceIndex)) {
    return null;
  }
  let lo = 0;
  let hi = zakresy.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const z = zakresy[mid] as Pick<ZakresMebla, 'id' | 'od' | 'liczba'>;
    if (faceIndex < z.od) hi = mid - 1;
    else if (faceIndex >= z.od + z.liczba) lo = mid + 1;
    else return z.id;
  }
  return null;
}

/**
 * Dom bez zmian poza meblami → poprzednia referencja. Siatka domu (ściany, stropy, wykończenia) nie zależy
 * od mebli, więc przesunięcie mebla nie może jej przebudowywać: `Immer` daje nowy dom, a my podajemy
 * modelowi poprzedni, jeśli różnią się wyłącznie tablicami `furniture`.
 */
export function domBezZmianMebli(poprzedni: Dom | undefined, dom: Dom): Dom {
  if (!poprzedni || poprzedni === dom) return dom;
  const klucze = Object.keys(dom) as (keyof Dom)[];
  if (klucze.length !== Object.keys(poprzedni).length) return dom;
  for (const k of klucze) {
    if (k !== 'floors' && poprzedni[k] !== dom[k]) return dom;
  }
  if (poprzedni.floors.length !== dom.floors.length) return dom;
  for (let i = 0; i < dom.floors.length; i++) {
    const a = poprzedni.floors[i] as Dom['floors'][number];
    const b = dom.floors[i] as Dom['floors'][number];
    if (a === b) continue;
    const kf = Object.keys(b) as (keyof typeof b)[];
    if (kf.length !== Object.keys(a).length) return dom;
    for (const k of kf) if (k !== 'furniture' && a[k] !== b[k]) return dom;
  }
  return poprzedni;
}

/** Obiekty z domami zastąpionymi przez `domBezZmianMebli` względem `poprzednie` (po id). */
export function obiektyBezZmianMebli(
  poprzednie: readonly Obiekt[],
  obiekty: readonly Obiekt[],
): readonly Obiekt[] {
  const wgId = new Map(poprzednie.map((o) => [o.id, o]));
  return obiekty.map((o) => {
    const stary = wgId.get(o.id);
    return o.type === 'house' && stary?.type === 'house' ? domBezZmianMebli(stary, o) : o;
  });
}
