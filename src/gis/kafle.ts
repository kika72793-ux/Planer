import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import type { MacierzKafli, PoziomKafli } from './uslugi';
import { naLiczbe } from './uslugi';
import type { DzialkaGis, Obszar2180Mm } from './uklad';
import { BRAK_POLOZENIA } from './uklad';

/**
 * Siatka kafli WMTS EPSG:2180 (E11-01a, ADR-045). Kafel `(wiersz, kolumna)` zajmuje
 * `[lewy + kolumna·szer, lewy + (kolumna+1)·szer) × (góra − (wiersz+1)·wys, góra − wiersz·wys]`
 * (wiersze rosną na południe). Indeksy liczone dokładnie na liczbach całkowitych (BigInt) — kafel
 * na granicy nie „przeskakuje” przez błąd zmiennoprzecinkowy. Położenia to liczby widoku.
 */

export interface Kafel {
  readonly poziom: number;
  readonly wiersz: number;
  readonly kolumna: number;
}

/** Położenie kafla w lokalnym układzie działki (mm, liczby widoku): lewy górny róg i rozmiar. */
export interface PolozenieKafla {
  readonly xMm: number;
  /** Północna krawędź kafla (y lokalne rośnie na północ). */
  readonly yMm: number;
  readonly szerokoscMm: number;
  readonly wysokoscMm: number;
  readonly mmNaPx: number;
}

/** Początek komunikatu błędu przy zbyt wielu kafelkach (do rozróżnienia od obszaru poza zakresem). */
export const BLAD_ZA_DUZO_KAFLI = 'Za dużo kafli do pobrania';

/** Najwięcej kafli jednego obszaru na jednym poziomie (ochrona przed lawiną zapytań). */
export const MAKS_KAFLI_OBSZARU = 400;

function podloga(a: bigint, b: bigint): bigint {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
}
function sufit(a: bigint, b: bigint): bigint {
  return -podloga(-a, b);
}
const maks = (a: bigint, b: bigint): bigint => (a > b ? a : b);
const mini = (a: bigint, b: bigint): bigint => (a < b ? a : b);

function poziomLubBlad(macierz: MacierzKafli, poziom: number): Wynik<PoziomKafli> {
  const p = Number.isInteger(poziom) ? macierz.poziomy[poziom] : undefined;
  return p === undefined || poziom < 0 ? porazka(`Nieznany poziom kafli: ${poziom}.`) : sukces(p);
}

/**
 * Kafle pokrywające obszar (półotwarty `[min, max)`) na danym poziomie, od północy na południe
 * i od zachodu na wschód. Część poza macierzą jest obcinana; obszar w całości poza macierzą albo
 * więcej niż `MAKS_KAFLI_OBSZARU` kafli → błąd.
 */
export function kafleObszaru(
  obszar: Obszar2180Mm,
  poziom: number,
  macierz: MacierzKafli,
): Wynik<Kafel[]> {
  const p = poziomLubBlad(macierz, poziom);
  if (!p.ok) return p;
  const wartosci = [obszar.minWschod, obszar.minPolnoc, obszar.maxWschod, obszar.maxPolnoc];
  if (
    !wartosci.every(Number.isSafeInteger) ||
    obszar.maxWschod < obszar.minWschod ||
    obszar.maxPolnoc < obszar.minPolnoc
  ) {
    return porazka('Niepoprawny obszar (oczekiwano całkowitych mm i min ≤ max).');
  }
  const { licznik: lw, mianownik: dw } = p.wartosc.szerokoscKaflaMm;
  const { licznik: lh, mianownik: dh } = p.wartosc.wysokoscKaflaMm;
  const lewy = BigInt(p.wartosc.lewyWschodMm);
  const gora = BigInt(p.wartosc.gornyPolnocMm);
  const odKolumny = podloga((BigInt(obszar.minWschod) - lewy) * dw, lw);
  const doKolumny = maks(odKolumny, sufit((BigInt(obszar.maxWschod) - lewy) * dw, lw) - 1n);
  const odWiersza = podloga((gora - BigInt(obszar.maxPolnoc)) * dh, lh);
  const doWiersza = maks(odWiersza, sufit((gora - BigInt(obszar.minPolnoc)) * dh, lh) - 1n);
  const k0 = maks(odKolumny, 0n);
  const k1 = mini(doKolumny, BigInt(p.wartosc.szerokoscMacierzy) - 1n);
  const w0 = maks(odWiersza, 0n);
  const w1 = mini(doWiersza, BigInt(p.wartosc.wysokoscMacierzy) - 1n);
  if (k0 > k1 || w0 > w1) return porazka('Obszar leży poza zakresem ortofotomapy.');
  const liczba = (k1 - k0 + 1n) * (w1 - w0 + 1n);
  if (liczba > BigInt(MAKS_KAFLI_OBSZARU)) {
    return porazka(`${BLAD_ZA_DUZO_KAFLI} (${liczba}, najwyżej ${MAKS_KAFLI_OBSZARU}).`);
  }
  const kafle: Kafel[] = [];
  for (let w = Number(w0); w <= Number(w1); w++) {
    for (let k = Number(k0); k <= Number(k1); k++) kafle.push({ poziom, wiersz: w, kolumna: k });
  }
  return sukces(kafle);
}

/** Położenie kafla w mm lokalnych działki (liczby widoku). Błąd: brak `origin2180` albo kafel poza macierzą. */
export function polozenieKafla(
  kafel: Kafel,
  site: Pick<DzialkaGis, 'origin2180'>,
  macierz: MacierzKafli,
): Wynik<PolozenieKafla> {
  const p = poziomLubBlad(macierz, kafel.poziom);
  if (!p.ok) return p;
  const o = site.origin2180;
  if (o === undefined) return porazka(BRAK_POLOZENIA);
  const { wartosc: z } = p;
  if (
    !Number.isInteger(kafel.wiersz) ||
    !Number.isInteger(kafel.kolumna) ||
    kafel.wiersz < 0 ||
    kafel.kolumna < 0 ||
    kafel.wiersz >= z.wysokoscMacierzy ||
    kafel.kolumna >= z.szerokoscMacierzy
  ) {
    return porazka('Kafel poza zakresem macierzy.');
  }
  const { licznik: lw, mianownik: dw } = z.szerokoscKaflaMm;
  const { licznik: lh, mianownik: dh } = z.wysokoscKaflaMm;
  const x = (BigInt(z.lewyWschodMm) - BigInt(o[0])) * dw + BigInt(kafel.kolumna) * lw;
  const y = (BigInt(z.gornyPolnocMm) - BigInt(o[1])) * dh - BigInt(kafel.wiersz) * lh;
  return sukces({
    xMm: naLiczbe(x, dw) + 0,
    yMm: naLiczbe(y, dh) + 0,
    szerokoscMm: naLiczbe(lw, dw),
    wysokoscMm: naLiczbe(lh, dh),
    mmNaPx: z.mmNaPx,
  });
}

/**
 * Najgrubszy poziom, którego piksel nie jest większy niż `maksMmNaPx` (mm terenu na piksel);
 * gdy żądanie jest dokładniejsze niż najdokładniejszy poziom — najdokładniejszy.
 */
export function poziomDlaRozdzielczosci(maksMmNaPx: number, macierz: MacierzKafli): Wynik<number> {
  if (!Number.isFinite(maksMmNaPx) || maksMmNaPx <= 0) {
    return porazka('Rozdzielczość musi być liczbą dodatnią.');
  }
  const i = macierz.poziomy.findIndex((p) => p.mmNaPx <= maksMmNaPx);
  return sukces(i === -1 ? macierz.poziomy.length - 1 : i);
}
