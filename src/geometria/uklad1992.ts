/**
 * Państwowy układ współrzędnych PL-1992 (EPSG:2180): odwzorowanie Gaussa-Krügera elipsoidy
 * GRS80, południk osiowy 19°, skala 0,9993, przesunięcia: wschód +500 000 m, północ
 * −5 300 000 m. Tu tylko to, czego potrzebuje import granicy (E4-02, ADR-028): zbieżność
 * południków — kąt między północą siatki a północą geograficzną.
 *
 * Wzory odwrotnego odwzorowania poprzecznego Merkatora: J. P. Snyder, „Map Projections —
 * A Working Manual” (USGS 1395), wzory 8-18…8-25; dokładność dużo lepsza niż 0,01°.
 */

const A = 6_378_137;
const F = 1 / 298.257222101;
const E2 = F * (2 - F);
const EP2 = E2 / (1 - E2);
const K0 = 0.9993;
const LAMBDA0 = (19 * Math.PI) / 180;
const FE = 500_000;
const FN = -5_300_000;

/** Szerokość i długość geograficzna (radiany) punktu PL-1992 podanego w metrach. */
export function geograficzne1992(wschod: number, polnoc: number): { fi: number; lambda: number } {
  const m = (polnoc - FN) / K0;
  const mu = m / (A * (1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
  const fi1 =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const s = Math.sin(fi1);
  const c = Math.cos(fi1);
  const c1 = EP2 * c * c;
  const t1 = Math.tan(fi1) ** 2;
  const n1 = A / Math.sqrt(1 - E2 * s * s);
  const r1 = (A * (1 - E2)) / (1 - E2 * s * s) ** 1.5;
  const d = (wschod - FE) / (n1 * K0);
  const fi =
    fi1 -
    ((n1 * Math.tan(fi1)) / r1) *
      (d ** 2 / 2 -
        ((5 + 3 * t1 + 10 * c1 - 4 * c1 ** 2 - 9 * EP2) * d ** 4) / 24 +
        ((61 + 90 * t1 + 298 * c1 + 45 * t1 ** 2 - 252 * EP2 - 3 * c1 ** 2) * d ** 6) / 720);
  const lambda =
    LAMBDA0 +
    (d -
      ((1 + 2 * t1 + c1) * d ** 3) / 6 +
      ((5 - 2 * c1 + 28 * t1 - 3 * c1 ** 2 + 8 * EP2 + 24 * t1 ** 2) * d ** 5) / 120) /
      c;
  return { fi, lambda };
}

/**
 * Zbieżność południków w stopniach: o ile północ siatki (oś „na północ” PL-1992) jest obrócona
 * zgodnie z ruchem wskazówek zegara względem północy geograficznej. Dodatnia na wschód od
 * południka 19°, ujemna na zachód; w Polsce mniej więcej od −3° do +4°.
 */
export function zbieznoscPoludnikow1992(wschod: number, polnoc: number): number {
  const { fi, lambda } = geograficzne1992(wschod, polnoc);
  return (Math.atan(Math.tan(lambda - LAMBDA0) * Math.sin(fi)) * 180) / Math.PI;
}

/**
 * Szerokość i długość geograficzna w stopniach (elipsoida GRS80 ≈ WGS84; różnica < 1 mm)
 * punktu PL-1992 podanego w metrach — dla obliczeń astronomicznych (położenie słońca, E9-02).
 */
export function stopnie1992(
  wschod: number,
  polnoc: number,
): { szerokosc: number; dlugosc: number } {
  const { fi, lambda } = geograficzne1992(wschod, polnoc);
  return { szerokosc: (fi * 180) / Math.PI, dlugosc: (lambda * 180) / Math.PI };
}
