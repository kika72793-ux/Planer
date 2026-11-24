/**
 * Kaskady cieni wokół kamery (E9-03, część c; ADR-025, ADR-038). Czysty: bez Reacta i Three.js —
 * geometria kaskad bliskich (rozmiary, przyciąganie do siatki tekseli, histereza, włączanie);
 * węzeł TSL i sterowanie pętlą są w `grafika/kaskady.ts` i `Swiatla.tsx`.
 *
 * Układ: kaskada daleka to dotychczasowa statyczna mapa całej działki (`slonce().obszarCieni`),
 * a kaskady bliskie to mniejsze, ortograficzne okna wokół ogniska widoku (pieszy w spacerze,
 * cel orbity), każde z własną mapą tego samego boku — więc teksel jest tyle razy mniejszy, ile
 * razy okno jest węższe od działki. Okna nie zależą od kierunku patrzenia (obrót kamery niczego
 * nie przelicza); przeliczenie następuje dopiero, gdy ognisko odsunie się od środka okna o
 * ćwierć jego połowy boku (wtedy wokół ogniska zostaje zawsze co najmniej 3/4 połowy boku).
 */

export type Wektor3 = readonly [number, number, number];

/** Okno kaskady: przeliczenie, gdy ognisko odsunie się od środka o tę część połowy boku. */
export const PRZESUNIECIE_KASKADY = 0.25;
/** Kaskada działa, gdy oko jest bliżej ogniska niż tyle połów jej boku… */
export const ZASIEG_WLACZENIA = 2.5;
/** …i wyłącza się dopiero powyżej tylu (histereza, bez migotania na granicy). */
export const ZASIEG_WYLACZENIA = 3;
/** Okno szersze niż ta część promienia działki nic nie daje (jest prawie jak mapa daleka). */
export const MAKS_UDZIAL_PROMIENIA = 0.8;

const ogranicz = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));

/**
 * Połowy boków (m) dwóch kaskad bliskich — `[szersza, węższa]` — dla promienia mapy dalekiej
 * (połowa jej boku, m) i łącznej liczby kaskad (1 — sama daleka, 2 — daleka + bliska, 3 — daleka
 * + pośrednia + bliska). `null` — kaskada nieużywana (liczba kaskad albo okno nie węższe od
 * działki). Rozmiary stopniują się mniej więcej ×2,5, jak w klasycznych cieniach kaskadowych.
 */
export function polowyKaskad(
  promien: number,
  kaskady: number,
): readonly [number | null, number | null] {
  if (!(promien > 0) || kaskady < 2) return [null, null];
  const najwiekszy = promien * MAKS_UDZIAL_PROMIENIA;
  const wezsza = (h: number): number | null => (h <= najwiekszy ? h : null);
  if (kaskady === 2) return [null, wezsza(ogranicz(0.3 * promien, 6, 14))];
  return [wezsza(ogranicz(0.4 * promien, 10, 30)), wezsza(ogranicz(0.15 * promien, 4, 9))];
}

/**
 * Czy kaskada o połowie boku `polowa` ma działać przy oku w odległości `odleglosc` od ogniska
 * (spacer: 0; orbita: odległość kamery od celu). `bylaAktywna` daje histerezę.
 */
export function czyKaskadaAktywna(
  polowa: number | null,
  odleglosc: number,
  bylaAktywna: boolean,
): boolean {
  if (polowa === null) return false;
  return odleglosc <= polowa * (bylaAktywna ? ZASIEG_WYLACZENIA : ZASIEG_WLACZENIA);
}

const dlugosc = (v: Wektor3) => Math.hypot(v[0], v[1], v[2]);
const iloczynSkalarny = (a: Wektor3, b: Wektor3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const iloczynWektorowy = (a: Wektor3, b: Wektor3): Wektor3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const normalizuj = (v: Wektor3): Wektor3 => {
  const d = dlugosc(v);
  return d > 0 ? [v[0] / d, v[1] / d, v[2] / d] : [0, -1, 0];
};

/** Osie okna cienia: prawo i góra w płaszczyźnie prostopadłej do światła (jak `lookAt` kamery cienia). */
export function osieOkna(kierunek: Wektor3): { prawo: Wektor3; gora: Wektor3 } {
  const d = normalizuj(kierunek);
  let prawo = iloczynWektorowy(d, [0, 1, 0]);
  if (dlugosc(prawo) < 1e-6) prawo = [1, 0, 0];
  const p = normalizuj(prawo);
  return { prawo: p, gora: iloczynWektorowy(p, d) };
}

/**
 * Środek okna kaskady: ognisko przesunięte w płaszczyźnie prostopadłej do światła tak, by środek
 * leżał na siatce tekseli (bok okna `2·polowa`, mapa `mapa` px). Ta sama siatka przy każdym
 * przeliczeniu — treść mapy nie „pływa” względem sceny, gdy okno jedzie za pieszym.
 */
export function srodekKaskady(
  ognisko: Wektor3,
  kierunek: Wektor3,
  polowa: number,
  mapa: number,
): Wektor3 {
  const { prawo, gora } = osieOkna(kierunek);
  const teksel = (2 * polowa) / mapa;
  const x = iloczynSkalarny(ognisko, prawo);
  const y = iloczynSkalarny(ognisko, gora);
  const dx = Math.round(x / teksel) * teksel - x;
  const dy = Math.round(y / teksel) * teksel - y;
  return [
    ognisko[0] + prawo[0] * dx + gora[0] * dy,
    ognisko[1] + prawo[1] * dx + gora[1] * dy,
    ognisko[2] + prawo[2] * dx + gora[2] * dy,
  ];
}

/** Czy okno ze środkiem `srodek` trzeba przeliczyć dla ogniska `ognisko` (histereza ¼ połowy boku). */
export function czyPrzesunacOkno(ognisko: Wektor3, srodek: Wektor3, polowa: number): boolean {
  return (
    Math.hypot(ognisko[0] - srodek[0], ognisko[1] - srodek[1], ognisko[2] - srodek[2]) >
    polowa * PRZESUNIECIE_KASKADY
  );
}

/** Rozmiar teksela (m) okna o połowie boku `polowa` przy mapie `mapa` px. */
export function tekselKaskady(polowa: number, mapa: number): number {
  return (2 * polowa) / mapa;
}
