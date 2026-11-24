import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { wysokoscW, zaokraglijMm, type SiatkaWysokosci } from './nmt';
import { BRAK_POLOZENIA, type DzialkaGis } from './uklad';

/**
 * Spadki i posadowienie (E11-03a, ADR-045). Liczone na danych całkowitych (mm); wyniki pochodne
 * w liczbach zmiennoprzecinkowych i zaokrąglane raz na końcu. Osie jak w układzie lokalnym
 * działki: x = wschód, y = północ siatki PL-1992; kąty od osi +y zgodnie z ruchem wskazówek zegara.
 */

export type Poligon = readonly (readonly [number, number])[];

export interface DzialkaTerenu extends DzialkaGis {
  /** `site.north`: kąt od osi +y do północy geograficznej (setne stopnia). */
  readonly north?: number;
}

/**
 * Czy punkt leży w wielokącie lub na jego brzegu. Dokładnie na liczbach całkowitych (iloczyny
 * wektorowe) — ten sam wynik, co w arytmetyce wymiernej.
 */
export function wPoligonie(px: number, py: number, poligon: Poligon): boolean {
  let wewnatrz = false;
  for (let i = 0, j = poligon.length - 1; i < poligon.length; j = i++) {
    const [xi, yi] = poligon[i] as readonly [number, number];
    const [xj, yj] = poligon[j] as readonly [number, number];
    const iloczyn = (px - xi) * (yj - yi) - (py - yi) * (xj - xi);
    if (
      iloczyn === 0 &&
      px >= Math.min(xi, xj) &&
      px <= Math.max(xi, xj) &&
      py >= Math.min(yi, yj) &&
      py <= Math.max(yi, yj)
    ) {
      return true; // na brzegu
    }
    if (yi > py !== yj > py) {
      const naPrawoOdPrzeciecia = iloczyn > 0 === yj > yi;
      if (!naPrawoOdPrzeciecia) wewnatrz = !wewnatrz; // promień na wschód przecina krawędź
    }
  }
  return wewnatrz;
}

function wEpsg(site: DzialkaGis, poligon: Poligon): Wynik<Poligon> {
  const o = site.origin2180;
  if (o === undefined) return porazka(BRAK_POLOZENIA);
  return sukces(poligon.map(([x, y]) => [x + o[0], y + o[1]] as const));
}

/** Węzły siatki w wielokącie (współrzędne EPSG:2180 + indeks). */
function* wezlyW(s: SiatkaWysokosci, poligon: Poligon): Generator<number> {
  const xs = poligon.map((p) => p[0]);
  const ys = poligon.map((p) => p[1]);
  const i0 = Math.max(0, Math.ceil((Math.min(...xs) - s.e0Mm) / s.krokMm));
  const i1 = Math.min(s.kolumny - 1, Math.floor((Math.max(...xs) - s.e0Mm) / s.krokMm));
  const j0 = Math.max(0, Math.ceil((Math.min(...ys) - s.n0Mm) / s.krokMm));
  const j1 = Math.min(s.wiersze - 1, Math.floor((Math.max(...ys) - s.n0Mm) / s.krokMm));
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      if (wPoligonie(s.e0Mm + i * s.krokMm, s.n0Mm + j * s.krokMm, poligon)) {
        yield j * s.kolumny + i;
      }
    }
  }
}

export interface RoznicaWysokosci {
  readonly minMm: number;
  readonly maxMm: number;
  readonly roznicaMm: number;
  /** Liczba próbek z danymi (wierzchołki granicy i węzły wewnątrz). */
  readonly probek: number;
  /** Liczba próbek bez danych (pominiętych). */
  readonly brakujacych: number;
}

/**
 * Różnica wysokości w granicy działki: najniższa i najwyższa wysokość z wierzchołków granicy
 * (dwuliniowo) i węzłów siatki wewnątrz granicy; próbki bez danych są pomijane i liczone.
 */
export function roznicaWysokosci(s: SiatkaWysokosci, site: DzialkaGis): Wynik<RoznicaWysokosci> {
  const g = wEpsg(site, site.boundary);
  if (!g.ok) return g;
  let min = Infinity;
  let max = -Infinity;
  let probek = 0;
  let brak = 0;
  const dodaj = (v: number | null): void => {
    if (v === null) {
      brak++;
      return;
    }
    probek++;
    min = Math.min(min, v);
    max = Math.max(max, v);
  };
  for (const [x, y] of g.wartosc) dodaj(wysokoscW(s, [x, y]));
  for (const idx of wezlyW(s, g.wartosc)) dodaj(s.brak[idx] === 1 ? null : (s.h[idx] as number));
  if (probek === 0) return porazka('Brak danych terenu w granicy działki.');
  return sukces({ minMm: min, maxMm: max, roznicaMm: max - min, probek, brakujacych: brak });
}

export interface SpadekTerenu {
  /** Spadek średni (moduł średniego gradientu) i największy (komórka) w setnych procenta (5 % = 500). */
  readonly sredniSetne: number;
  readonly najwiekszySetne: number;
  /** Kierunek spadku (w dół stoku) średniego gradientu, setne stopnia od osi +y siatki; `null` dla terenu płaskiego. */
  readonly kierunekSiatkiSetne: number | null;
  /** To samo względem północy geograficznej (`site.north`), setne stopnia z [0, 36000). */
  readonly kierunekGeograficznySetne: number | null;
  /** Kierunek spadku w komórce o największym spadku (od osi +y siatki). */
  readonly kierunekNajwiekszegoSetne: number | null;
  readonly komorek: number;
}

const normalizuj = (setne: number): number => (((setne % 36_000) + 36_000) % 36_000) + 0;

/** Setne stopnia kierunku „w dół” dla gradientu (gx, gy) w osiach (wschód, północ) — jedno zaokrąglenie. */
function kierunekSetne(gx: number, gy: number, north: number): [number, number] | null {
  if (gx === 0 && gy === 0) return null;
  const stopnie = (Math.atan2(-gx, -gy) * 180) / Math.PI;
  return [normalizuj(zaokraglijMm(stopnie * 100)), normalizuj(zaokraglijMm(stopnie * 100 - north))];
}

/**
 * Spadek terenu w granicy działki: komórki siatki z kompletem czterech węzłów, których środek leży
 * w granicy. Gradient komórki = różnice central z jej węzłów; spadek średni = moduł średniego gradientu (szum NMT się uśrednia),
 * kierunek z sumy gradientów; największy = komórka o największym module.
 */
export function spadek(s: SiatkaWysokosci, site: DzialkaTerenu): Wynik<SpadekTerenu> {
  const g = wEpsg(site, site.boundary);
  if (!g.ok) return g;
  const north = site.north ?? 0;
  const k = s.krokMm;
  // środek komórki = węzeł + k/2: pracujemy na podwojonych współrzędnych (liczby całkowite)
  const poligon2 = g.wartosc.map(([x, y]) => [2 * x, 2 * y] as const);
  let sumaX = 0;
  let sumaY = 0;
  let ile = 0;
  let maks = -1;
  let maksX = 0;
  let maksY = 0;
  for (let j = 0; j + 1 < s.wiersze; j++) {
    for (let i = 0; i + 1 < s.kolumny; i++) {
      const i00 = j * s.kolumny + i;
      const i01 = i00 + s.kolumny;
      if (s.brak[i00] || s.brak[i00 + 1] || s.brak[i01] || s.brak[i01 + 1]) continue;
      if (!wPoligonie(2 * s.e0Mm + (2 * i + 1) * k, 2 * s.n0Mm + (2 * j + 1) * k, poligon2))
        continue;
      const h = s.h;
      const sx =
        (h[i00 + 1] as number) + (h[i01 + 1] as number) - (h[i00] as number) - (h[i01] as number);
      const sy =
        (h[i01] as number) + (h[i01 + 1] as number) - (h[i00] as number) - (h[i00 + 1] as number);
      const modul = Math.hypot(sx, sy);
      sumaX += sx;
      sumaY += sy;
      ile++;
      if (modul > maks) {
        maks = modul;
        maksX = sx;
        maksY = sy;
      }
    }
  }
  if (ile === 0) return porazka('Brak danych terenu do obliczenia spadku.');
  const naSetne = (m: number): number => zaokraglijMm((m / (2 * k)) * 10_000);
  const sredni = kierunekSetne(sumaX, sumaY, north);
  const najw = kierunekSetne(maksX, maksY, north);
  return sukces({
    sredniSetne: naSetne(Math.hypot(sumaX, sumaY) / ile),
    najwiekszySetne: naSetne(maks),
    kierunekSiatkiSetne: sredni?.[0] ?? null,
    kierunekGeograficznySetne: sredni?.[1] ?? null,
    kierunekNajwiekszegoSetne: najw?.[0] ?? null,
    komorek: ile,
  });
}

/**
 * Posadowienie (±0,00) budynku = najwyższy teren pod obrysem: wierzchołki obrysu (dwuliniowo) i węzły
 * siatki wewnątrz. Brak danych w którejkolwiek próbce → błąd (nie wolno zaniżyć rzędnej).
 */
export function posadowienie(s: SiatkaWysokosci, site: DzialkaGis, obrys: Poligon): Wynik<number> {
  const g = wEpsg(site, obrys);
  if (!g.ok) return g;
  if (g.wartosc.length < 3) return porazka('Obrys musi mieć co najmniej 3 wierzchołki.');
  let maks = -Infinity;
  for (const [x, y] of g.wartosc) {
    const v = wysokoscW(s, [x, y]);
    if (v === null) return porazka('Brak danych terenu pod obrysem budynku.');
    maks = Math.max(maks, v);
  }
  for (const idx of wezlyW(s, g.wartosc)) {
    if (s.brak[idx] === 1) return porazka('Brak danych terenu pod obrysem budynku.');
    maks = Math.max(maks, s.h[idx] as number);
  }
  return sukces(maks);
}
