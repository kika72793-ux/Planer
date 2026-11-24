import type { Mm } from '@/wspolne/jednostki';
import { gruboscScian, type ScianaModelu, type OtworSciany } from './budynki';
import { indeksRodzaju } from './grafika/powierzchnie';
import { KOLORY_LINIOWE } from './materialy';
import type { BudowniczySiatki, V3 } from './siatka';
import { prostopadloscian } from './szczegolyBryly';
import type { Budynek } from '@/projekt/obiekty';

/**
 * Okna i drzwi (E9-10): rama z grubością (profil w płaszczyźnie szyby, w połowie grubości ściany —
 * szyba jest więc cofnięta w głąb ościeża), parapet zewnętrzny z blachy (wysunięty o 40 mm, ze spadkiem)
 * oraz ościeżnica drzwi z progiem; nocą lampa przy drzwiach wejściowych. Wszystko w części `szczegoly`.
 * Czysty: bez Reacta i Three.js.
 */

/** Szerokość profilu ramy w płaszczyźnie ściany (mm). */
export const SZEROKOSC_RAMY: Mm = 60;
/** Głębokość profilu ramy okna i ościeżnicy drzwi, w poprzek ściany (mm). */
export const GLEBOKOSC_RAMY: Mm = 70;
export const GLEBOKOSC_OSCIEZNICY: Mm = 90;
/** Próg drzwi: wysokość nad podłogą otworu (mm). */
export const WYSOKOSC_PROGU: Mm = 25;
/** Parapet zewnętrzny: wysunięcie przed lico, zwis po bokach, spadek na wysunięciu, grubość (mm). */
export const WYSUNIECIE_PARAPETU: Mm = 40;
export const ZWIS_PARAPETU: Mm = 30;
export const SPADEK_PARAPETU: Mm = 8;
export const GRUBOSC_PARAPETU: Mm = 14;
/** Okno z dolną krawędzią niżej (np. balkonowe) nie ma parapetu zewnętrznego (mm). */
export const PROG_PARAPETU: Mm = 300;

const RAMA = KOLORY_LINIOWE.rama;
const PARAPET = KOLORY_LINIOWE.parapet;
const LAMPA = KOLORY_LINIOWE.lampa;

export interface LiczbyOkien {
  okna: number;
  drzwi: number;
  parapety: number;
  lampy: number;
}

/** Układ ściany: punkt (s wzdłuż ściany, `odLica` na zewnątrz od lica, wysokość h) i wektory. */
function uklad(s: ScianaModelu) {
  const punkt = (t: number, odLica: number, h: number): V3 => [
    s.p[0] + s.u[0] * t + s.n[0] * odLica,
    s.p[1] + s.u[1] * t + s.n[1] * odLica,
    h,
  ];
  const wzdluz = (d: number): V3 => [s.u[0] * d, s.u[1] * d, 0];
  const nazewnatrz = (d: number): V3 => [s.n[0] * d, s.n[1] * d, 0];
  return { punkt, wzdluz, nazewnatrz };
}

/**
 * Rama okna: cztery pręty w płaszczyźnie szyby — dolny i górny na całą szerokość, boczne między nimi.
 * Rysowane: przód, tył i krawędź od strony szyby (reszta leży w ościeżu).
 */
function ramaOkna(bld: BudowniczySiatki, s: ScianaModelu, o: OtworSciany, grubosc: Mm): void {
  const { punkt, wzdluz, nazewnatrz } = uklad(s);
  const lewo = (o.a + o.ai) / 2;
  const prawo = (o.b + o.bi) / 2;
  const w = Math.min(SZEROKOSC_RAMY, (prawo - lewo) / 4, (o.gora - o.dol) / 4);
  const odLica = -grubosc / 2 - GLEBOKOSC_RAMY / 2;
  const glebokosc = nazewnatrz(GLEBOKOSC_RAMY);
  const pret = (t0: number, t1: number, h0: number, h1: number, pomin: readonly number[]) =>
    prostopadloscian(
      bld,
      RAMA,
      punkt(t0, odLica, h0),
      wzdluz(t1 - t0),
      glebokosc,
      [0, 0, h1 - h0],
      { pomin },
    );
  // Pomijane: boki przylegające do ościeża albo do sąsiedniego pręta (patrz `OpcjePudelka.pomin`).
  pret(lewo, prawo, o.dol, o.dol + w, [0, 1, 4]);
  pret(lewo, prawo, o.gora - w, o.gora, [0, 1, 5]);
  pret(lewo, lewo + w, o.dol + w, o.gora - w, [0, 4, 5]);
  pret(prawo - w, prawo, o.dol + w, o.gora - w, [1, 4, 5]);
}

/** Ościeżnica drzwi: dwa słupki i nadproże, na dole próg. Skrzydła nie ma — drzwi są przechodnie (spacer). */
function oscieznicaDrzwi(
  bld: BudowniczySiatki,
  s: ScianaModelu,
  o: OtworSciany,
  grubosc: Mm,
): void {
  const { punkt, wzdluz, nazewnatrz } = uklad(s);
  const lewo = (o.a + o.ai) / 2;
  const prawo = (o.b + o.bi) / 2;
  const w = Math.min(SZEROKOSC_RAMY, (prawo - lewo) / 4, (o.gora - o.dol) / 4);
  const odLica = -grubosc / 2 - GLEBOKOSC_OSCIEZNICY / 2;
  const glebokosc = nazewnatrz(GLEBOKOSC_OSCIEZNICY);
  const pret = (t0: number, t1: number, h0: number, h1: number, pomin: readonly number[]) =>
    prostopadloscian(
      bld,
      RAMA,
      punkt(t0, odLica, h0),
      wzdluz(t1 - t0),
      glebokosc,
      [0, 0, h1 - h0],
      { pomin },
    );
  pret(lewo, prawo, o.gora - w, o.gora, [0, 1, 5]);
  pret(lewo, lewo + w, o.dol, o.gora - w, [0, 4, 5]);
  pret(prawo - w, prawo, o.dol, o.gora - w, [1, 4, 5]);
  pret(lewo + w, prawo - w, o.dol, o.dol + Math.min(WYSOKOSC_PROGU, w), [0, 1, 4]);
}

/**
 * Parapet zewnętrzny okna: klin z blachy przed licem, od dolnej krawędzi otworu, ze spadkiem na zewnątrz
 * i zwisem po bokach (przycięty do długości ściany). Górna ścianka, przód, spód i dwa boki.
 */
function parapetOkna(bld: BudowniczySiatki, s: ScianaModelu, o: OtworSciany): void {
  const { punkt } = uklad(s);
  const t0 = Math.max(0, o.a - ZWIS_PARAPETU);
  const t1 = Math.min(s.dlugosc, o.b + ZWIS_PARAPETU);
  const przekroj: [number, number][] = [
    [0, o.dol],
    [WYSUNIECIE_PARAPETU, o.dol - SPADEK_PARAPETU],
    [WYSUNIECIE_PARAPETU, o.dol - SPADEK_PARAPETU - GRUBOSC_PARAPETU],
    [0, o.dol - SPADEK_PARAPETU - GRUBOSC_PARAPETU],
  ];
  const w = (t: number, i: number) =>
    punkt(t, (przekroj[i] as [number, number])[0], (przekroj[i] as [number, number])[1]);
  const kierunek: V3 = [s.u[0], s.u[1], 0];
  const ujemny: V3 = [-s.u[0], -s.u[1], 0];
  const zewn: V3 = [s.n[0], s.n[1], 0];
  // Górna (spadek), przód, spód.
  bld.czworokat('szczegoly', w(t0, 0), w(t1, 0), w(t1, 1), w(t0, 1), PARAPET, [0, 0, 1]);
  bld.czworokat('szczegoly', w(t0, 1), w(t1, 1), w(t1, 2), w(t0, 2), PARAPET, zewn);
  bld.czworokat('szczegoly', w(t0, 2), w(t1, 2), w(t1, 3), w(t0, 3), PARAPET, [0, 0, -1]);
  // Boki (czoła) klina.
  bld.czworokat('szczegoly', w(t0, 0), w(t0, 1), w(t0, 2), w(t0, 3), PARAPET, ujemny);
  bld.czworokat('szczegoly', w(t1, 0), w(t1, 1), w(t1, 2), w(t1, 3), PARAPET, kierunek);
}

/**
 * Ramy okien, parapety i ościeżnice drzwi wszystkich otworów modelu ścian.
 * `parapety` — tylko okna z dolną krawędzią co najmniej `PROG_PARAPETU` nad ziemią.
 */
export function dodajOkna(
  bld: BudowniczySiatki,
  b: Budynek,
  sciany: readonly ScianaModelu[],
): LiczbyOkien {
  const grubosc = gruboscScian(b);
  const wynik: LiczbyOkien = { okna: 0, drzwi: 0, parapety: 0, lampy: 0 };
  for (const s of sciany) {
    for (const o of s.otwory) {
      if (o.rodzaj === 'window') {
        ramaOkna(bld, s, o, grubosc);
        wynik.okna++;
        if (o.dol >= PROG_PARAPETU) {
          parapetOkna(bld, s, o);
          wynik.parapety++;
        }
      } else {
        oscieznicaDrzwi(bld, s, o, grubosc);
        wynik.drzwi++;
      }
    }
  }
  return wynik;
}

/** Wymiary lampy przy drzwiach (mm): korpus (szerokość × wysięg × wysokość) i daszek. */
const KORPUS_LAMPY = { szerokosc: 120, wysuniecie: 100, wysokosc: 220 } as const;
const DASZEK_LAMPY = { szerokosc: 160, wysuniecie: 130, grubosc: 30 } as const;
const ODSTEP_LAMPY: Mm = 350;
const MARGINES_LAMPY: Mm = 80;

/**
 * Lampa ścienna obok pierwszych drzwi budynku (boki w kolejności numerów, drzwi po `at`): po
 * prawej stronie otworu (patrząc z zewnątrz), a gdy tam brak miejsca — po lewej. Klosz ma rodzaj
 * powierzchni `lampa` (świeci nocą), daszek jest z ramy. Zwraca 1 albo 0 (brak drzwi / miejsca).
 */
export function dodajLampe(bld: BudowniczySiatki, sciany: readonly ScianaModelu[]): number {
  for (const s of sciany) {
    // Lampa wisi przy drzwiach wejściowych (przy terenie), nie przy drzwiach balkonowych wyższych pięter.
    const drzwi = s.otwory.find((o) => o.rodzaj === 'door' && o.dol < PROG_PARAPETU);
    if (!drzwi) continue;
    const { punkt, wzdluz, nazewnatrz } = uklad(s);
    const polowa = DASZEK_LAMPY.szerokosc / 2;
    const wolne = (srodek: number) =>
      srodek - polowa >= MARGINES_LAMPY &&
      srodek + polowa <= s.dlugosc - MARGINES_LAMPY &&
      s.otwory.every(
        (o) => o.b + MARGINES_LAMPY < srodek - polowa || o.a - MARGINES_LAMPY > srodek + polowa,
      );
    const kandydaci = [drzwi.b + ODSTEP_LAMPY, drzwi.a - ODSTEP_LAMPY];
    const srodek = kandydaci.find(wolne);
    if (srodek === undefined) return 0;
    const srodekH = Math.min(drzwi.gora - 250, 1900);
    const dolKorpusu = srodekH - KORPUS_LAMPY.wysokosc / 2;
    const rodzajLampy = indeksRodzaju('lampa');
    prostopadloscian(
      bld,
      LAMPA,
      punkt(srodek - KORPUS_LAMPY.szerokosc / 2, 0, dolKorpusu),
      wzdluz(KORPUS_LAMPY.szerokosc),
      nazewnatrz(KORPUS_LAMPY.wysuniecie),
      [0, 0, KORPUS_LAMPY.wysokosc],
      { pomin: [2, 5], rodzaj: rodzajLampy },
    );
    prostopadloscian(
      bld,
      RAMA,
      punkt(srodek - polowa, 0, dolKorpusu + KORPUS_LAMPY.wysokosc),
      wzdluz(DASZEK_LAMPY.szerokosc),
      nazewnatrz(DASZEK_LAMPY.wysuniecie),
      [0, 0, DASZEK_LAMPY.grubosc],
      { pomin: [2] },
    );
    return 1;
  }
  return 0;
}
