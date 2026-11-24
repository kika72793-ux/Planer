import type { Budynek } from '@/projekt/obiekty';
import { otworyPrzelotowe, scianyModelu, type OpcjeSzyb } from './budynki';
import { ARCHITEKTURA_BRAK, type ArchitekturaPoziomu } from './jakosc';
import { KOLORY_LINIOWE } from './materialy';
import type { BudowniczySiatki } from './siatka';
import { dodajCokol } from './szczegolyCokol';
import { dodajKomin, dodajRynnyIObrobki, skrot } from './szczegolyDach';
import { dodajLampe, dodajOkna } from './szczegolyOkna';

/**
 * Szczegóły architektury budynku (E9-10): okna i drzwi z ramami, parapety, rynny, rury spustowe, pas
 * podokapowy, gąsiory, komin, cokół i lampa przy drzwiach. Dokładane do siatki budynku (część
 * `szczegoly`), więc bez dodatkowych wywołań rysowania. Każdy element włącza pole `ArchitekturaPoziomu`
 * (tabela poziomów jakości); `ARCHITEKTURA_BRAK` = siatka identyczna jak przed E9-10. Szczegóły
 * wynikają z istniejących danych (otwory, dach, wysokości) — nie ma ich w schemacie projektu.
 */

/** Liczby elementów (hak testowy, testy): `LiczbySzczegolow` w siatce to ich zapis w słowniku. */
export interface LiczbySzczegolow {
  okna: number;
  drzwi: number;
  parapety: number;
  rynny: number;
  rury: number;
  obrobki: number;
  gasiory: number;
  kominy: number;
  cokol: number;
  lampy: number;
  /** Okna, które nocą świecą (rodzaj powierzchni `szklo-swiatlo`). */
  oknaSwiecace: number;
}

export const BRAK_LICZB: Readonly<LiczbySzczegolow> = {
  okna: 0,
  drzwi: 0,
  parapety: 0,
  rynny: 0,
  rury: 0,
  obrobki: 0,
  gasiory: 0,
  kominy: 0,
  cokol: 0,
  lampy: 0,
  oknaSwiecace: 0,
};

/**
 * Czy okno o numerze `numer` (po kolei: ściany w kolejności boków, otwory po `at`) świeci nocą. Dwa pierwsze
 * okna budynku świecą zawsze, dalej co trzecie jest ciemne — deterministycznie z id budynku (wnętrze „żyje”,
 * a ten sam projekt wygląda zawsze tak samo).
 */
export function oknoSwieci(idBudynku: string, numer: number): boolean {
  return numer < 2 || (skrot(idBudynku) + numer) % 3 !== 0;
}

/** Dach płaski nie ma okapów z rynnami (odwodnienie wewnętrzne) ani kalenicy. Kominy i lampy — tylko dom. */
const maRynny = (b: Budynek) => b.roof.type !== 'flat';

/**
 * Szyba okien dla `dodajSciany`: ciemne, odbijające szkło (poziom z oknami) i/lub rodzaj świecący nocą
 * (poziom ze światłem nocnym). `undefined` — dawna szyba (kolor `szyba`, bez emisji).
 */
export function opcjeSzyb(b: Budynek, a: ArchitekturaPoziomu): OpcjeSzyb | undefined {
  if (!a.okna && !a.swiatloNocne) return undefined;
  return {
    kolor: a.okna ? KOLORY_LINIOWE.szybaCiemna : KOLORY_LINIOWE.szyba,
    swieci: a.swiatloNocne ? (numer) => oknoSwieci(b.id, numer) : () => false,
  };
}

/**
 * Dokłada szczegóły do siatki budynku i zwraca ich liczby. Bez linii wewnętrznej ścian (wąskie skrzydło —
 * bryła pełna) nie ma okien, drzwi, rur spustowych w otworach ani lampy; reszta (rynny, komin, cokół) działa.
 */
export function dodajSzczegoly(
  bld: BudowniczySiatki,
  b: Budynek,
  a: ArchitekturaPoziomu = ARCHITEKTURA_BRAK,
): LiczbySzczegolow {
  const wynik: LiczbySzczegolow = { ...BRAK_LICZB };
  const sciany = scianyModelu(b);
  if (a.okna && sciany) {
    const o = dodajOkna(bld, b, sciany);
    wynik.okna = o.okna;
    wynik.drzwi = o.drzwi;
    wynik.parapety = o.parapety;
  }
  if (a.swiatloNocne && sciany && b.type === 'house') wynik.lampy = dodajLampe(bld, sciany);
  if (a.swiatloNocne) {
    const okna = otworyPrzelotowe(b).filter((o) => o.rodzaj === 'window');
    wynik.oknaSwiecace = okna.filter((_, i) => oknoSwieci(b.id, i)).length;
  }
  if (a.rynny && maRynny(b)) {
    const d = dodajRynnyIObrobki(bld, b);
    wynik.rynny = d.rynny;
    wynik.rury = d.rury;
    wynik.obrobki = d.obrobki;
    wynik.gasiory = d.gasiory;
  }
  if (a.komin && b.type === 'house') wynik.kominy = dodajKomin(bld, b);
  if (a.cokol) wynik.cokol = dodajCokol(bld, b);
  return wynik;
}
