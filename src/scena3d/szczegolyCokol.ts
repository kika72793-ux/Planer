import type { Punkt } from '@/geometria/odcinki';
import { czyProsty, odsunWielokat } from '@/geometria/wielokat';
import type { Budynek } from '@/projekt/obiekty';
import { obrysLokalny } from '@/projekt/obrys';
import type { Mm } from '@/wspolne/jednostki';
import { otworyPrzelotowe } from './budynki';
import { KOLORY_LINIOWE } from './materialy';
import type { BudowniczySiatki, V3 } from './siatka';

/** Wysokość cokołu (mm) i jego wysunięcie przed lico ściany (mm). */
export const WYSOKOSC_COKOLU: Mm = 300;
export const WYSUNIECIE_COKOLU: Mm = 20;

/** Najkrótszy kawałek cokołu między przerwami (mm): krótszych nie rysujemy. */
const MIN_KAWALEK = 1e-6;

/**
 * Cokół (E9-10): pas u dołu ścian, 30 cm wysokości, wysunięty o 2 cm przed lico (obrys odsunięty na
 * zewnątrz z ostrymi narożami), z półką na górze. Przerwany w drzwiach (otwór sięgający poniżej
 * `WYSOKOSC_COKOLU`), w miejscu przerwy z czołami. Część `szczegoly`; leży poza rzutem budynku, więc nie
 * należy do obwiedni. Zwraca liczbę odcinków (po jednym na ścianę i przerwę); 0, gdy odsunięcie jest
 * niepoprawne (wąskie wcięcia).
 */
export function dodajCokol(bld: BudowniczySiatki, b: Budynek): number {
  const obrys = obrysLokalny(b);
  const zewn = odsunWielokat(obrys, WYSUNIECIE_COKOLU);
  if (!czyProsty(zewn)) return 0;
  const otwory = otworyPrzelotowe(b);
  const kolor = KOLORY_LINIOWE.cokol;
  let odcinki = 0;
  obrys.forEach((p, bok) => {
    const q = obrys[(bok + 1) % obrys.length] as Punkt;
    const dl = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const u: Punkt = [(q[0] - p[0]) / dl, (q[1] - p[1]) / dl];
    const n: Punkt = [u[1], -u[0]];
    const z0 = zewn[bok] as Punkt;
    const z1 = zewn[(bok + 1) % zewn.length] as Punkt;
    // Zakres s odsuniętej linii (ostre naroża przesuwają jej końce wzdłuż ściany).
    const sa = (z0[0] - p[0]) * u[0] + (z0[1] - p[1]) * u[1];
    const sb = (z1[0] - p[0]) * u[0] + (z1[1] - p[1]) * u[1];
    const przerwy = otwory
      .filter((o) => o.bok === bok && o.dol < WYSOKOSC_COKOLU)
      .map((o): [number, number] => [o.a, o.b])
      .sort((x, y) => x[0] - y[0]);
    // Kawałki [s0, s1] bez przerw.
    const kawalki: [number, number][] = [];
    let od = sa;
    for (const [a, c] of przerwy) {
      if (Math.min(a, sb) - od > MIN_KAWALEK) kawalki.push([od, Math.min(a, sb)]);
      od = Math.max(od, c);
    }
    if (sb - od > MIN_KAWALEK) kawalki.push([od, sb]);
    for (const [s0, s1] of kawalki) {
      const naLinii = (s: number, ostatni: boolean, pierwszy: boolean): Punkt =>
        pierwszy && s === sa ? p : ostatni && s === sb ? q : [p[0] + u[0] * s, p[1] + u[1] * s];
      const wew0 = naLinii(s0, false, true);
      const wew1 = naLinii(s1, true, false);
      const zew = (s: number): Punkt => [
        p[0] + u[0] * s + n[0] * WYSUNIECIE_COKOLU,
        p[1] + u[1] * s + n[1] * WYSUNIECIE_COKOLU,
      ];
      const zewnetrzny0: Punkt = s0 === sa ? z0 : zew(s0);
      const zewnetrzny1: Punkt = s1 === sb ? z1 : zew(s1);
      const naWys = (x: Punkt, h: number): V3 => [x[0], x[1], h];
      // Przód i półka.
      bld.czworokat(
        'szczegoly',
        naWys(zewnetrzny0, 0),
        naWys(zewnetrzny1, 0),
        naWys(zewnetrzny1, WYSOKOSC_COKOLU),
        naWys(zewnetrzny0, WYSOKOSC_COKOLU),
        kolor,
        [n[0], n[1], 0],
      );
      bld.czworokat(
        'szczegoly',
        naWys(wew0, WYSOKOSC_COKOLU),
        naWys(wew1, WYSOKOSC_COKOLU),
        naWys(zewnetrzny1, WYSOKOSC_COKOLU),
        naWys(zewnetrzny0, WYSOKOSC_COKOLU),
        kolor,
        [0, 0, 1],
      );
      // Czoła w przerwach (nie na narożach, gdzie sąsiedni odcinek dochodzi do tego samego narożnika).
      if (s0 !== sa) {
        bld.czworokat(
          'szczegoly',
          naWys(wew0, 0),
          naWys(zewnetrzny0, 0),
          naWys(zewnetrzny0, WYSOKOSC_COKOLU),
          naWys(wew0, WYSOKOSC_COKOLU),
          kolor,
          [-u[0], -u[1], 0],
        );
      }
      if (s1 !== sb) {
        bld.czworokat(
          'szczegoly',
          naWys(wew1, 0),
          naWys(zewnetrzny1, 0),
          naWys(zewnetrzny1, WYSOKOSC_COKOLU),
          naWys(wew1, WYSOKOSC_COKOLU),
          kolor,
          [u[0], u[1], 0],
        );
      }
      odcinki++;
    }
  });
  return odcinki;
}
