import type { Punkt } from '@/geometria/odcinki';
import { poleZeZnakiem } from '@/geometria/wielokat';
import type { Budynek, ObiektTypu } from '@/projekt/obiekty';
import { WYSOKOSC_DRZWI_WEWNETRZNYCH } from '@/projekt/scianyDzialowe';
import type { Mm } from '@/wspolne/jednostki';
import { gruboscScian, scianyModelu } from './budynki';
import { KOLORY_LINIOWE } from './materialy';
import { graniastoslup, wieko, type BudowniczySiatki } from './siatka';

/**
 * Skrzydła drzwi (E13-03d, ADR-039): drzwi z `hinge` + `swing` mają skrzydło otwarte o 90° — cienka płyta
 * prostopadła do ściany, zawieszona przy zawiasach i skierowana na stronę otwierania (`in` / `out` w ścianie
 * zewnętrznej, `left` / `right` względem kierunku łamanej w ścianie działowej; konwencja jak w rzucie 2D).
 * Drzwi bez `hinge` i `swing` nie mają skrzydła (jak dotąd). Część `skrzydla`: każde skrzydło to osobna,
 * zamknięta bryła; skrzydło nie jest przeszkodą w spacerze (otwarte drzwi są przechodnie). Czyste.
 */

/** Grubość skrzydła (mm). */
export const GRUBOSC_SKRZYDLA_DRZWI: Mm = 40;
/** Odstęp skrzydła od zawiasu wzdłuż ściany (mm). */
const ODSTEP_OD_ZAWIASU: Mm = 1;

/**
 * Skrzydło: płyta o grubości `GRUBOSC_SKRZYDLA_DRZWI` od zawiasu `h` w kierunku `n` (długość `dlugosc`),
 * grubością w stronę `w` (ku otworowi), od `z0` do `z1`. Wszystko w układzie lokalnym obiektu.
 */
function skrzydlo(
  bld: BudowniczySiatki,
  h: Punkt,
  n: Punkt,
  w: Punkt,
  dlugosc: Mm,
  z0: Mm,
  z1: Mm,
): void {
  if (dlugosc <= 0 || z1 - z0 <= 0) return;
  const t = GRUBOSC_SKRZYDLA_DRZWI - ODSTEP_OD_ZAWIASU;
  // Skrzydło odsunięte o 1 mm od zawiasu: dwa skrzydła sąsiednich drzwi nie stykają się ścianami.
  const a: Punkt = [h[0] + w[0] * ODSTEP_OD_ZAWIASU, h[1] + w[1] * ODSTEP_OD_ZAWIASU];
  const b: Punkt = [a[0] + w[0] * t, a[1] + w[1] * t];
  const c: Punkt = [b[0] + n[0] * dlugosc, b[1] + n[1] * dlugosc];
  const d: Punkt = [a[0] + n[0] * dlugosc, a[1] + n[1] * dlugosc];
  const rogi = poleZeZnakiem([a, b, c, d]) > 0 ? [a, b, c, d] : [d, c, b, a];
  const kolor = KOLORY_LINIOWE.drewno;
  graniastoslup(bld, 'skrzydla', kolor, rogi, z0, z1, { gora: true });
  wieko(bld, 'skrzydla', kolor, rogi, z0, false);
}

/** Skrzydła drzwi zewnętrznych budynku (otwory przelotowe z `hinge` i `swing`). Zwraca ich liczbę. */
export function dodajSkrzydlaBudynku(bld: BudowniczySiatki, b: Budynek): number {
  const sciany = scianyModelu(b);
  if (!sciany) return 0;
  const grubosc = gruboscScian(b);
  let liczba = 0;
  for (const s of sciany) {
    for (const o of s.otwory) {
      if (o.rodzaj !== 'door' || o.hinge === undefined || o.swing === undefined) continue;
      const lewo = (o.a + o.ai) / 2;
      const prawo = (o.b + o.bi) / 2;
      const poczatek = o.hinge === 'start';
      const sh = poczatek ? lewo : prawo;
      // Środek grubości ściany: d od lica zewnętrznego do wnętrza.
      const h: Punkt = [
        s.p[0] + s.u[0] * sh - s.n[0] * (grubosc / 2),
        s.p[1] + s.u[1] * sh - s.n[1] * (grubosc / 2),
      ];
      const n: Punkt = o.swing === 'out' ? s.n : [-s.n[0], -s.n[1]];
      const w: Punkt = poczatek ? s.u : [-s.u[0], -s.u[1]];
      skrzydlo(bld, h, n, w, prawo - lewo, o.dol, o.gora);
      liczba++;
    }
  }
  return liczba;
}

/** Skrzydła drzwi ściany działowej (z `hinge` i `swing`), od posadzki `poziom`. Zwraca ich liczbę. */
export function dodajSkrzydlaDzialowej(
  bld: BudowniczySiatki,
  o: ObiektTypu<'partition'>,
  poziom: Mm = 0,
): number {
  const wysokosc = Math.min(WYSOKOSC_DRZWI_WEWNETRZNYCH, o.height);
  let poczatek = 0;
  let liczba = 0;
  for (let i = 0; i + 1 < o.points.length; i++) {
    const p = o.points[i] as Punkt;
    const q = o.points[i + 1] as Punkt;
    const dlugosc = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const u: Punkt = [(q[0] - p[0]) / dlugosc, (q[1] - p[1]) / dlugosc];
    const na = (t: number): Punkt => [p[0] + u[0] * t, p[1] + u[1] * t];
    for (const d of o.doors) {
      const srodek = d.at + d.width / 2;
      if (srodek < poczatek || srodek > poczatek + dlugosc) continue;
      if (d.hinge === undefined || d.swing === undefined) continue;
      const a = Math.max(0, d.at - poczatek);
      const b = Math.min(dlugosc, d.at + d.width - poczatek);
      if (b - a <= 0) continue;
      const lewo: Punkt = [-u[1], u[0]];
      const n: Punkt = d.swing === 'left' ? lewo : [-lewo[0], -lewo[1]];
      const start = d.hinge === 'start';
      skrzydlo(
        bld,
        na(start ? a : b),
        n,
        start ? u : [-u[0], -u[1]],
        b - a,
        poziom,
        poziom + wysokosc,
      );
      liczba++;
    }
    poczatek += dlugosc;
  }
  return liczba;
}
