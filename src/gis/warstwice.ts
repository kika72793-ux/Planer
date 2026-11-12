import { zakresWysokosci, zaokraglijMm, type SiatkaWysokosci } from './nmt';
import type { Punkt2180Mm } from './uklad';

/**
 * Warstwice (E11-03a, ADR-045): marching squares na siatce wysokości. Węzeł jest „wysoki”, gdy
 * `h ≥ poziom` (poziom dokładnie w węźle nie daje podwójnych odcinków); siodła (przeciwległe
 * wysokie węzły) rozstrzyga średnia z czterech węzłów komórki; komórki z brakiem danych są
 * pomijane. Punkty są liczone w mm lokalnych działki i zaokrąglane raz (całkowite mm).
 */

export type PunktMm = readonly [number, number];

export interface Warstwica {
  readonly poziomMm: number;
  /** Co piąta warstwica (poziom będący wielokrotnością 5 × interwał) — pogrubiona i opisana. */
  readonly pogrubiona: boolean;
  /** Zamknięta: ostatni punkt łączy się z pierwszym (pierwszy nie jest powtarzany). */
  readonly zamknieta: boolean;
  readonly punkty: readonly PunktMm[];
}

/** Interwał (mm) wg różnicy wysokości w obszarze: ≤ 2 m → 0,25 m; ≤ 5 m → 0,5 m; ≤ 20 m → 1 m; więcej → 2 m. */
export function interwalWarstwic(roznicaMm: number): number {
  if (roznicaMm <= 2000) return 250;
  if (roznicaMm <= 5000) return 500;
  if (roznicaMm <= 20_000) return 1000;
  return 2000;
}

/** Co którą warstwicę pogrubiamy. */
export const CO_PIATA = 5;

/** Warstwice siatki na poziomach będących wielokrotnościami interwału (domyślnie wg różnicy wysokości). */
export function warstwice(
  s: SiatkaWysokosci,
  origin2180: Punkt2180Mm,
  interwalMm?: number,
): Warstwica[] {
  const zakres = zakresWysokosci(s);
  if (zakres === null) return [];
  const interwal = interwalMm ?? interwalWarstwic(zakres.maxMm - zakres.minMm);
  if (!Number.isSafeInteger(interwal) || interwal <= 0) return [];
  const wynik: Warstwica[] = [];
  const kMin = Math.ceil(zakres.minMm / interwal);
  const kMax = Math.floor(zakres.maxMm / interwal);
  for (let k = kMin; k <= kMax; k++) {
    const poziom = k * interwal + 0;
    const pogrubiona = ((k % CO_PIATA) + CO_PIATA) % CO_PIATA === 0;
    for (const l of lamane(s, origin2180, poziom)) {
      wynik.push({ poziomMm: poziom, pogrubiona, zamknieta: l.zamknieta, punkty: l.punkty });
    }
  }
  return wynik;
}

/** Identyfikator krawędzi: parzysty — pozioma od węzła (i, j) na wschód, nieparzysty — pionowa na północ. */
const idPoziomej = (s: SiatkaWysokosci, i: number, j: number): number => 2 * (j * s.kolumny + i);
const idPionowej = (s: SiatkaWysokosci, i: number, j: number): number =>
  2 * (j * s.kolumny + i) + 1;

function lamane(
  s: SiatkaWysokosci,
  origin: Punkt2180Mm,
  poziom: number,
): { zamknieta: boolean; punkty: PunktMm[] }[] {
  const sasiedzi = new Map<number, number[]>();
  const polacz = (a: number, b: number): void => {
    sasiedzi.set(a, [...(sasiedzi.get(a) ?? []), b]);
    sasiedzi.set(b, [...(sasiedzi.get(b) ?? []), a]);
  };
  const wys = (i: number, j: number): number => s.h[j * s.kolumny + i] as number;
  const jest = (i: number, j: number): boolean => s.brak[j * s.kolumny + i] === 0;

  for (let j = 0; j + 1 < s.wiersze; j++) {
    for (let i = 0; i + 1 < s.kolumny; i++) {
      if (!jest(i, j) || !jest(i + 1, j) || !jest(i, j + 1) || !jest(i + 1, j + 1)) continue;
      const a = wys(i, j); // SW
      const b = wys(i + 1, j); // SE
      const c = wys(i + 1, j + 1); // NE
      const d = wys(i, j + 1); // NW
      const [ha, hb, hc, hd] = [a >= poziom, b >= poziom, c >= poziom, d >= poziom];
      const dol = idPoziomej(s, i, j);
      const prawo = idPionowej(s, i + 1, j);
      const gora = idPoziomej(s, i, j + 1);
      const lewo = idPionowej(s, i, j);
      const przeciete: number[] = [];
      if (ha !== hb) przeciete.push(dol);
      if (hb !== hc) przeciete.push(prawo);
      if (hc !== hd) przeciete.push(gora);
      if (hd !== ha) przeciete.push(lewo);
      if (przeciete.length === 2) {
        polacz(przeciete[0] as number, przeciete[1] as number);
      } else if (przeciete.length === 4) {
        const srodekWysoki = a + b + c + d >= 4 * poziom;
        // odcinki odcinają narożniki „po stronie przeciwnej niż środek”
        const odcinajWysokie = !srodekWysoki;
        const narozniki: [boolean, number, number][] = [
          [ha, lewo, dol], // SW
          [hb, dol, prawo], // SE
          [hc, prawo, gora], // NE
          [hd, gora, lewo], // NW
        ];
        for (const [wysoki, e1, e2] of narozniki) {
          if (wysoki === odcinajWysokie) polacz(e1, e2);
        }
      }
    }
  }

  const oE = s.e0Mm - origin[0];
  const oN = s.n0Mm - origin[1];
  const k = s.krokMm;
  const punkt = (id: number): PunktMm => {
    const poziomy = (id & 1) === 0;
    const w = id >> 1;
    const i = w % s.kolumny;
    const j = (w - i) / s.kolumny;
    const h0 = wys(i, j);
    const h1 = poziomy ? wys(i + 1, j) : wys(i, j + 1);
    const t = (poziom - h0) / (h1 - h0);
    return poziomy
      ? [zaokraglijMm(oE + i * k + t * k), oN + j * k]
      : [oE + i * k, zaokraglijMm(oN + j * k + t * k)];
  };

  const odwiedzone = new Set<number>();
  const wynik: { zamknieta: boolean; punkty: PunktMm[] }[] = [];
  const idy = [...sasiedzi.keys()].sort((x, y) => x - y);
  const przejdz = (start: number): { zamknieta: boolean; punkty: PunktMm[] } => {
    const punkty: PunktMm[] = [];
    let poprzedni = -1;
    let biezacy = start;
    for (;;) {
      odwiedzone.add(biezacy);
      punkty.push(punkt(biezacy));
      const nastepny = (sasiedzi.get(biezacy) as number[]).find(
        (x) => x !== poprzedni && !odwiedzone.has(x),
      );
      if (nastepny === undefined) {
        const zamknieta = (sasiedzi.get(biezacy) as number[]).includes(start) && punkty.length > 2;
        return { zamknieta, punkty };
      }
      poprzedni = biezacy;
      biezacy = nastepny;
    }
  };
  // najpierw linie otwarte (od końców), potem pętle
  for (const id of idy) {
    if (!odwiedzone.has(id) && (sasiedzi.get(id) as number[]).length === 1) wynik.push(przejdz(id));
  }
  for (const id of idy) {
    if (!odwiedzone.has(id)) wynik.push(przejdz(id));
  }
  return wynik;
}
