import type { Punkt } from '@/geometria/odcinki';
import { prostokat } from '@/geometria/wielokat';
import type { Obiekt, Projekt } from './schemat';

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
 * - `ogrodzenie`.
 */
export type Kategoria = 'budynek' | 'zadaszenie' | 'nawierzchnia' | 'instalacja' | 'ogrodzenie';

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
  fence: 'ogrodzenie',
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
  fence: 'ogrodzenie',
};

export type ObiektProstokatny = Exclude<Obiekt, { type: 'fence' }>;
export type ObiektZWysokoscia = Extract<Obiekt, { height: number }>;
export type ObiektZDachemTypu = Extract<Obiekt, { roof: unknown }>;
export type Budynek = Extract<Obiekt, { walls: unknown }>;

export const maPolozenie = (o: Obiekt): o is ObiektProstokatny => o.type !== 'fence';
export const maWysokosc = (o: Obiekt): o is ObiektZWysokoscia => 'height' in o;
export const maDach = (o: Obiekt): o is ObiektZDachemTypu => 'roof' in o;
export const jestBudynkiem = (o: Obiekt): o is Budynek => 'walls' in o;

/** Czy rzut obiektu jest kołem wpisanym w `size` (studnia, okrągłe szambo). */
export const czyOkragly = (o: Obiekt): boolean =>
  o.type === 'well' || (o.type === 'septic' && o.shape === 'circle');

/** Liczba boków wielokąta przybliżającego koło przy rysowaniu i odległościach (ADR-014). */
export const BOKI_KOLA = 64;

/**
 * Rzut obiektu na teren w układzie działki (mm), obieg przeciwny do ruchu wskazówek zegara.
 * Prostokąt `size` w `pos` z obrotem `rot`; koło — wielokąt foremny o BOKI_KOLA bokach
 * opisany na kole (rzut z zapasem, nigdy mniejszy); ogrodzenie — linia (pole 0).
 */
export function rzutObiektu(o: Obiekt): Punkt[] {
  if (!maPolozenie(o)) return o.points.map(([x, y]) => [x, y]);
  const naroza = prostokat(o.pos, o.size, o.rot);
  if (!czyOkragly(o)) return naroza;
  const [a, , c] = naroza as [Punkt, Punkt, Punkt, Punkt];
  const srodek: Punkt = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
  // Wielokąt opisany: promień do wierzchołka r / cos(π/n).
  const r = o.size[0] / 2 / Math.cos(Math.PI / BOKI_KOLA);
  return Array.from({ length: BOKI_KOLA }, (_, i): Punkt => {
    const t = (2 * Math.PI * i) / BOKI_KOLA;
    return [srodek[0] + r * Math.cos(t), srodek[1] + r * Math.sin(t)];
  });
}

/** Pole rzutu obiektu (mm²): prostokąt dokładnie, koło jako π r², ogrodzenie 0. */
export function poleRzutu(o: Obiekt): number {
  if (!maPolozenie(o)) return 0;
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

/** Długość ogrodzenia (mm) wzdłuż linii łamanej. */
export function dlugoscOgrodzenia(o: ObiektTypu<'fence'>): number {
  let d = 0;
  for (let i = 1; i < o.points.length; i++) {
    const a = o.points[i - 1] as Punkt;
    const b = o.points[i] as Punkt;
    d += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return d;
}
