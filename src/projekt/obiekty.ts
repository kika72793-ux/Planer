import type { Punkt } from '@/geometria/odcinki';
import type { Mm } from '@/wspolne/jednostki';
import { pole, prostokat } from '@/geometria/wielokat';
import { obrysLokalny } from './obrys';
import type { Obiekt, Projekt } from './schemat';
import { ukladDomu } from './sciany';

/**
 * Rodzaje obiektów (E2-03, ADR-014): co obiekt ma (położenie, wysokość, dach, ściany), jego
 * kategoria i rzut na teren. Widoki, operacje i reguły pytają tutaj, zamiast sprawdzać `type`.
 */

export type TypObiektu = Obiekt['type'];
export type ObiektTypu<T extends TypObiektu> = Extract<Obiekt, { type: T }>;

/**
 * Kategoria obiektu:
 * - `budynek` — dom, garaż, budynek gospodarczy (ściany i dach);
 * - `zadaszenie` — wiata, altana (dach bez ścian);
 * - `nawierzchnia` — taras, podjazd, miejsce postojowe;
 * - `instalacja` — szambo / oczyszczalnia, studnia;
 * - `zielen` — drzewo, krzew (ADR-023);
 * - `ogrodzenie`;
 * - `wnetrze` — ściana działowa (E8-01): planowanie środka domu, nie liczy się do zabudowy
 *   ani do reguł.
 */
export type Kategoria =
  'budynek' | 'zadaszenie' | 'nawierzchnia' | 'instalacja' | 'zielen' | 'ogrodzenie' | 'wnetrze';

export const KATEGORIA: Readonly<Record<TypObiektu, Kategoria>> = {
  house: 'budynek',
  garage: 'budynek',
  outbuilding: 'budynek',
  carport: 'zadaszenie',
  gazebo: 'zadaszenie',
  terrace: 'nawierzchnia',
  driveway: 'nawierzchnia',
  parking: 'nawierzchnia',
  septic: 'instalacja',
  well: 'instalacja',
  tree: 'zielen',
  shrub: 'zielen',
  fence: 'ogrodzenie',
  partition: 'wnetrze',
};

/** Nazwy w interfejsie. */
export const NAZWA_TYPU: Readonly<Record<TypObiektu, string>> = {
  house: 'dom',
  garage: 'garaż',
  outbuilding: 'budynek gospodarczy',
  carport: 'wiata',
  gazebo: 'altana',
  terrace: 'taras',
  driveway: 'podjazd',
  parking: 'miejsce postojowe',
  septic: 'szambo / oczyszczalnia',
  well: 'studnia',
  tree: 'drzewo',
  shrub: 'krzew',
  fence: 'ogrodzenie',
  partition: 'ściana działowa',
};

/** Obiekt opisany łamaną `points` (bez `pos`/`rot`): ogrodzenie, ściana działowa. */
export type ObiektLiniowy = Extract<Obiekt, { points: unknown }>;
export type ObiektProstokatny = Exclude<Obiekt, ObiektLiniowy>;
export type ObiektZWysokoscia = Extract<Obiekt, { height: number }>;
export type ObiektZDachemTypu = Extract<Obiekt, { roof: unknown }>;
export type Budynek = Extract<Obiekt, { walls: unknown }>;

export const maPolozenie = (o: Obiekt): o is ObiektProstokatny => !('points' in o);
export const jestLiniowy = (o: Obiekt): o is ObiektLiniowy => 'points' in o;
export const maWysokosc = (o: Obiekt): o is ObiektZWysokoscia => 'height' in o;
export const maDach = (o: Obiekt): o is ObiektZDachemTypu => 'roof' in o;
export const jestBudynkiem = (o: Obiekt): o is Budynek => 'walls' in o;

/** Atrybuty operacji `setAttributes`, które ma dany typ (ADR-014). */
export const ATRYBUTY_TYPU: Readonly<Partial<Record<TypObiektu, readonly string[]>>> = {
  carport: ['parking'],
  septic: ['kind', 'capacity', 'shape'],
  well: ['kind'],
  tree: ['kind'],
  terrace: ['elevation'],
  partition: ['thickness'],
  house: ['wallThickness'],
};

/** Czy rzut obiektu jest kołem wpisanym w `size` (studnia, okrągłe szambo, korona zieleni). */
export const czyOkragly = (o: Obiekt): boolean =>
  o.type === 'well' ||
  o.type === 'tree' ||
  o.type === 'shrub' ||
  (o.type === 'septic' && o.shape === 'circle');

/** Liczba boków wielokąta przybliżającego koło przy rysowaniu i odległościach (ADR-014). */
export const BOKI_KOLA = 64;

/**
 * Rzut obiektu na teren w układzie działki (mm) — wielokąt zamknięty, obieg przeciwny do
 * ruchu wskazówek zegara: prostokąt `size` w `pos` z obrotem `rot`; budynek z obrysem
 * wielokątnym — obrys (ADR-020; wierzchołek k — początek ściany k); koło — wielokąt foremny
 * o BOKI_KOLA bokach opisany na kole (rzut z zapasem, nigdy mniejszy). Ogrodzenie nie ma
 * rzutu-wielokąta — jego linię daje `liniaOgrodzenia`.
 */
export function rzutObiektu(o: ObiektProstokatny): Punkt[] {
  if ('outline' in o && o.outline) return obrysLokalny(o).map(ukladDomu(o).naDzialke);
  const naroza = prostokat(o.pos, o.size, o.rot);
  if (!czyOkragly(o)) return naroza;
  const srodek = srodekObiektu(o);
  // Wielokąt opisany: promień do wierzchołka r / cos(π/n).
  const r = o.size[0] / 2 / Math.cos(Math.PI / BOKI_KOLA);
  return Array.from({ length: BOKI_KOLA }, (_, i): Punkt => {
    const t = (2 * Math.PI * i) / BOKI_KOLA;
    return [srodek[0] + r * Math.cos(t), srodek[1] + r * Math.sin(t)];
  });
}

/**
 * Środek prostokąta `size` obiektu (dla koła — środek koła, dla obrysu wielokątnego — środek
 * obwiedni) w układzie działki.
 */
export function srodekObiektu(o: ObiektProstokatny): Punkt {
  const [a, , c] = prostokat(o.pos, o.size, o.rot) as [Punkt, Punkt, Punkt, Punkt];
  return [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
}

/**
 * Średnica pnia drzewa (mm, ADR-023): 1/10 średnicy korony, nie mniej niż 100 mm i nie więcej
 * niż 400 mm, ale nigdy więcej niż połowa korony. Założenie modelu, nie pole schematu —
 * jedno źródło dla rysunku 2D, sceny 3D i kolizji. Wartość pochodna (nie zapisywana): przy
 * koronie < 200 mm o nieparzystej średnicy bywa ułamkowa (połowa korony).
 */
export function srednicaPnia(o: ObiektTypu<'tree'>): Mm {
  const korona = o.size[0];
  return Math.min(Math.max(Math.round(korona / 10), 100), 400, korona / 2);
}

/** Pień drzewa: środek (środek korony, układ działki) i średnica (mm). */
export function pienDrzewa(o: ObiektTypu<'tree'>): { srodek: Punkt; srednica: Mm } {
  return { srodek: srodekObiektu(o), srednica: srednicaPnia(o) };
}

/** Linia ogrodzenia / ściany działowej — łamana otwarta (nie wielokąt: nie liczyć z niej pola). */
export function liniaOgrodzenia(o: ObiektLiniowy): Punkt[] {
  return o.points.map(([x, y]) => [x, y]);
}

/** Pole rzutu obiektu (mm²): prostokąt i obrys wielokątny dokładnie, koło jako π r², ogrodzenie 0. */
export function poleRzutu(o: Obiekt): number {
  if (!maPolozenie(o)) return 0;
  if ('outline' in o && o.outline) return pole(obrysLokalny(o));
  if (czyOkragly(o)) return (Math.PI * o.size[0] * o.size[0]) / 4;
  return o.size[0] * o.size[1];
}

/**
 * Czy obiekt wlicza się do powierzchni zabudowy: budynki i zadaszenia (rzut po zewnętrznym
 * obrysie ścian / słupów). Nawierzchnie, instalacje podziemne i ogrodzenia — nie.
 * Założenie do sprawdzenia z PN-ISO 9836 i § 3 WT w etapie 4 (ADR-014).
 */
export const wliczaSieDoZabudowy = (o: Obiekt): boolean =>
  KATEGORIA[o.type] === 'budynek' || KATEGORIA[o.type] === 'zadaszenie';

/** Powierzchnia zabudowy obiektu (mm²); 0, gdy obiekt się nie wlicza. */
export const powierzchniaZabudowyObiektu = (o: Obiekt): number =>
  wliczaSieDoZabudowy(o) ? poleRzutu(o) : 0;

/** Powierzchnia zabudowy projektu (mm²) — suma rzutów obiektów, które się wliczają. */
export function powierzchniaZabudowy(projekt: Projekt): number {
  return projekt.objects.reduce((s, o) => s + powierzchniaZabudowyObiektu(o), 0);
}

/** Długość ogrodzenia / ściany działowej (mm) wzdłuż linii łamanej. */
export function dlugoscOgrodzenia(o: ObiektLiniowy): number {
  let d = 0;
  for (let i = 1; i < o.points.length; i++) {
    const a = o.points[i - 1] as Punkt;
    const b = o.points[i] as Punkt;
    d += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return d;
}
