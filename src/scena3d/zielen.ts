import type { Punkt } from '@/geometria/odcinki';
import { pienDrzewa, type ObiektTypu } from '@/projekt/obiekty';
import type { Mm } from '@/wspolne/jednostki';
import { fazaOkregu } from './instalacje';
import { KOLORY_LINIOWE, type Rgb } from './materialy';
import { graniastoslup, okrag, wieko, type BudowniczySiatki, type V3 } from './siatka';

/**
 * Zieleń (ADR-023): drzewo (pień + korona) i krzew. Korona to koło wpisane w `size`; pień
 * liczy `pienDrzewa` z `projekt/obiekty.ts` (jedno źródło dla 2D, sceny i kolizji).
 * Największy pierścień korony leży na okręgu w kątach k · 360° / N od osi +x działki
 * (N podzielne przez 4), więc obwiednia w rzucie jest dokładnie kwadratem koła.
 */

/** Boki okręgu korony (elipsoidy i stożka). */
export const BOKI_KORONY = 12;
/** Pasy elipsoidy (parzyste — równik jest pierścieniem). */
export const PASY_ELIPSOIDY = 6;
export const BOKI_PNIA = 6;

/** Wysokość elipsoidy korony liściastej (mm): średnica, ale nie więcej niż 2/3 wysokości drzewa. */
export const wysokoscKoronyLisciastej = (o: ObiektTypu<'tree'>): Mm =>
  Math.min(o.size[0], Math.round((2 * o.height) / 3));

/** Wysokość, na której zaczyna się stożek korony iglastej (mm). */
export const podstawaKoronyIglastej = (o: ObiektTypu<'tree'>): Mm => Math.round(o.height / 6);

/**
 * Wysokość (mm), do której sięga pień: do środka elipsoidy korony liściastej albo do połowy
 * między podstawą a wierzchołkiem stożka iglastego. Jedno źródło dla siatki obiektu i instancji.
 * Wartość w mm, **może być ułamkiem** (połowa różnicy) — to wielkość pośrednia sceny, nie dana projektu.
 */
export function wierzchPnia(o: ObiektTypu<'tree'>): number {
  return o.kind === 'deciduous'
    ? o.height - wysokoscKoronyLisciastej(o) / 2
    : (podstawaKoronyIglastej(o) + o.height) / 2;
}

/**
 * Elipsoida o osiach poziomych `promien` i pionowej półosi `polOs`, środek na wysokości `zc`
 * (12 × 6 pasów). Pierścienie zaczynają się w kącie `faza`; ściany zwrócone na zewnątrz.
 */
export function elipsoida(
  bld: BudowniczySiatki,
  srodek: Punkt,
  promien: number,
  polOs: number,
  zc: number,
  faza: number,
  kolor: Rgb,
): void {
  const pierscienie = Array.from({ length: PASY_ELIPSOIDY + 1 }, (_, j) => {
    const fi = -Math.PI / 2 + (Math.PI * j) / PASY_ELIPSOIDY;
    const biegun = j === 0 || j === PASY_ELIPSOIDY;
    // Bieguny są punktami: promień dokładnie 0, bez resztek z cos(±90°).
    return okrag(srodek, biegun ? 0 : promien * Math.cos(fi), BOKI_KORONY, faza).map((p): V3 => [
      p[0],
      p[1],
      zc + polOs * Math.sin(fi),
    ]);
  });
  /** Na zewnątrz: od środka bryły do środka ściany (bryła wypukła zawiera środek). */
  const na = (...w: V3[]): V3 => {
    const m = [0, 1, 2].map((k) => w.reduce((s, v) => s + (v[k] as number), 0) / w.length);
    return [(m[0] as number) - srodek[0], (m[1] as number) - srodek[1], (m[2] as number) - zc];
  };
  for (let j = 0; j < PASY_ELIPSOIDY; j++) {
    const dol = pierscienie[j] as V3[];
    const gora = pierscienie[j + 1] as V3[];
    for (let i = 0; i < BOKI_KORONY; i++) {
      const k = (i + 1) % BOKI_KORONY;
      const [a, b, c, d] = [dol[i], dol[k], gora[k], gora[i]] as [V3, V3, V3, V3];
      // Przy biegunie czworokąt zdegenerowany do trójkąta — zerowy trójkąt jest pomijany.
      bld.czworokat('korona', a, b, c, d, kolor, na(a, b, c, d));
    }
  }
}

/** Stożek 12-kątny od `z0` (z denkiem) do wierzchołka na `z1`; podstawa = okrąg o promieniu `promien`. */
export function stozek(
  bld: BudowniczySiatki,
  srodek: Punkt,
  promien: number,
  z0: number,
  z1: number,
  faza: number,
  kolor: Rgb,
): void {
  const podstawa = okrag(srodek, promien, BOKI_KORONY, faza);
  const szczyt: V3 = [srodek[0], srodek[1], z1];
  podstawa.forEach((p, i) => {
    const q = podstawa[(i + 1) % BOKI_KORONY] as Punkt;
    const sr: Punkt = [(p[0] + q[0]) / 2 - srodek[0], (p[1] + q[1]) / 2 - srodek[1]];
    bld.trojkat('korona', [p[0], p[1], z0], [q[0], q[1], z0], szczyt, kolor, [
      sr[0] * (z1 - z0),
      sr[1] * (z1 - z0),
      promien * promien,
    ]);
  });
  // Przy z0 = 0 (height 1–2 mm) denko leżałoby w płaszczyźnie terenu (ADR-023) — pomijamy je.
  if (z0 > 0) wieko(bld, 'korona', kolor, podstawa, z0, false);
}

/** Drzewo: pień (walec 6-kątny bez denek do środka korony) i korona wg `kind`. */
export function dodajDrzewo(bld: BudowniczySiatki, o: ObiektTypu<'tree'>): void {
  const [w, d] = o.size;
  const srodek: Punkt = [w / 2, d / 2];
  const faza = fazaOkregu(o.rot);
  const promien = w / 2;
  if (o.kind === 'deciduous') {
    const wysokoscKorony = wysokoscKoronyLisciastej(o);
    const zc = o.height - wysokoscKorony / 2;
    elipsoida(bld, srodek, promien, wysokoscKorony / 2, zc, faza, KOLORY_LINIOWE.lisciaste);
  } else {
    stozek(bld, srodek, promien, podstawaKoronyIglastej(o), o.height, faza, KOLORY_LINIOWE.iglaste);
  }
  graniastoslup(
    bld,
    'pien',
    KOLORY_LINIOWE.kora,
    okrag(srodek, pienDrzewa(o).srednica / 2, BOKI_PNIA, faza),
    0,
    wierzchPnia(o),
  );
}

/** Krzew: elipsoida o średnicy korony poziomo i wysokości `height` (od terenu do wierzchołka). */
export function dodajKrzew(bld: BudowniczySiatki, o: ObiektTypu<'shrub'>): void {
  const [w, d] = o.size;
  elipsoida(
    bld,
    [w / 2, d / 2],
    w / 2,
    o.height / 2,
    o.height / 2,
    fazaOkregu(o.rot),
    KOLORY_LINIOWE.krzew,
  );
}
