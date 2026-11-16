import { porazka, sukces, type Wynik } from '../../src/wspolne/wynik.ts';

/** Kody błędów proxy geoportalu (ADR-027/045). */
export type KodBleduGis = 'niepoprawne-dane' | 'nie-znaleziono' | 'usluga-niedostepna' | 'limit';

export interface BladGis {
  kod: KodBleduGis;
  komunikat: string;
}

/** Zwalidowane zapytanie — jedyna postać, z której budujemy adresy do GUGiK. */
export type ZapytanieGis =
  | { usluga: 'orto'; poziom: number; wiersz: number; kolumna: number }
  | { usluga: 'mpzp-mapa'; e0Mm: number; n0Mm: number; e1Mm: number; n1Mm: number; px: number }
  | { usluga: 'mpzp-info'; eMm: number; nMm: number }
  | { usluga: 'nmt'; e0: number; n0: number; krok: 1 | 2; kolumny: number; wiersze: number };

/**
 * Macierz kafli ortofotomapy (kopia macierzy z prawdziwych capabilities, E11-08 — test zgodności z `dane/gis/uslugi.json`): skala (mianownik, tekst dziesiętny), wymiary macierzy. Narożnik i rozmiar kafla wspólne.
 */
export const KAFEL_PX = 512;
export const ROG_POLNOC_MM = 850_000_000;
export const ROG_WSCHOD_MM = 100_000_000;
export const POZIOMY_ORTO: readonly { skala: string; szer: number; wys: number }[] = [
  { skala: '30238155.71428572', szer: 1, wys: 1 },
  { skala: '15119077.85714286', szer: 1, wys: 1 },
  { skala: '7559538.92857143', szer: 1, wys: 1 },
  { skala: '3779769.46428571', szer: 2, wys: 2 },
  { skala: '1889884.73214286', szer: 3, wys: 3 },
  { skala: '944942.36607143', szer: 6, wys: 6 },
  { skala: '472471.18303571', szer: 12, wys: 11 },
  { skala: '236235.59151786', szer: 23, wys: 22 },
  { skala: '94494.23660714', szer: 57, wys: 54 },
  { skala: '47247.11830357', szer: 114, wys: 107 },
  { skala: '23623.55915179', szer: 227, wys: 214 },
  { skala: '9449.42366071', szer: 567, wys: 533 },
  { skala: '4724.71183036', szer: 1133, wys: 1066 },
  { skala: '1889.88473214', szer: 2831, wys: 2664 },
  { skala: '944.94236607', szer: 5662, wys: 5328 },
  { skala: '472.47118304', szer: 11323, wys: 10656 },
  { skala: '236.23559152', szer: 22645, wys: 21312 },
];

/** Obwiednia Polski w PL-1992 (mm) z zapasem — jak `OBWIEDNIA_POLSKI_MM` w `src/gis/uslugi.ts`. */
export const OBWIEDNIA_PL_MM = {
  minWschod: 140_000_000,
  maxWschod: 880_000_000,
  minPolnoc: 120_000_000,
  maxPolnoc: 910_000_000,
} as const;

export const MAKS_WEZLOW_NMT = 2500;

const blad = (komunikat: string) => porazka<BladGis>({ kod: 'niepoprawne-dane', komunikat });

// Całkowite bez zer wiodących, znaków, wykładnika i separatorów.
const CALKOWITA = /^(?:0|[1-9]\d{0,8})$/;
const calkowita = (p: URLSearchParams, nazwa: string): number | undefined => {
  const t = p.get(nazwa);
  return t !== null && CALKOWITA.test(t) ? Number(t) : undefined;
};

const DOZWOLONE: Record<string, readonly string[]> = {
  orto: ['usluga', 'poziom', 'wiersz', 'kolumna'],
  'mpzp-mapa': ['usluga', 'e0', 'n0', 'e1', 'n1', 'px'],
  'mpzp-info': ['usluga', 'e', 'n'],
  nmt: ['usluga', 'e0', 'n0', 'krok', 'kolumny', 'wiersze'],
};

/** Czy kafel (ułamki dokładne, BigInt) przecina obwiednię Polski. */
export function kafelWPolsce(poziom: number, wiersz: number, kolumna: number): boolean {
  const p = POZIOMY_ORTO[poziom];
  if (p === undefined) return false;
  const kropka = p.skala.indexOf('.');
  const mianownik = 100n * 10n ** BigInt(kropka === -1 ? 0 : p.skala.length - kropka - 1);
  const bok = BigInt(p.skala.replace('.', '')) * 28n * BigInt(KAFEL_PX); // mm · mianownik
  const e0 = BigInt(ROG_WSCHOD_MM) * mianownik + BigInt(kolumna) * bok;
  const n1 = BigInt(ROG_POLNOC_MM) * mianownik - BigInt(wiersz) * bok;
  const o = OBWIEDNIA_PL_MM;
  return (
    e0 < BigInt(o.maxWschod) * mianownik &&
    e0 + bok > BigInt(o.minWschod) * mianownik &&
    n1 > BigInt(o.minPolnoc) * mianownik &&
    n1 - bok < BigInt(o.maxPolnoc) * mianownik
  );
}

function walidujOrto(p: URLSearchParams): Wynik<ZapytanieGis, BladGis> {
  const poziom = calkowita(p, 'poziom');
  const wiersz = calkowita(p, 'wiersz');
  const kolumna = calkowita(p, 'kolumna');
  if (poziom === undefined || wiersz === undefined || kolumna === undefined) {
    return blad('Poziom, wiersz i kolumna kafla muszą być nieujemnymi liczbami całkowitymi.');
  }
  const m = POZIOMY_ORTO[poziom];
  if (m === undefined) return blad('Nieznany poziom kafli.');
  if (wiersz >= m.wys || kolumna >= m.szer) return blad('Kafel poza zakresem macierzy.');
  if (!kafelWPolsce(poziom, wiersz, kolumna)) return blad('Kafel leży poza Polską.');
  return sukces({ usluga: 'orto', poziom, wiersz, kolumna });
}

function walidujNmt(p: URLSearchParams): Wynik<ZapytanieGis, BladGis> {
  const e0 = calkowita(p, 'e0');
  const n0 = calkowita(p, 'n0');
  const krok = calkowita(p, 'krok');
  const kolumny = calkowita(p, 'kolumny');
  const wiersze = calkowita(p, 'wiersze');
  if (
    e0 === undefined ||
    n0 === undefined ||
    krok === undefined ||
    kolumny === undefined ||
    wiersze === undefined
  ) {
    return blad(
      'Parametry e0, n0, krok, kolumny i wiersze muszą być nieujemnymi liczbami całkowitymi.',
    );
  }
  if (krok !== 1 && krok !== 2) return blad('Krok siatki musi wynosić 1 albo 2 m.');
  if (kolumny < 1 || wiersze < 1) return blad('Siatka musi mieć co najmniej jeden węzeł.');
  if (kolumny * wiersze > MAKS_WEZLOW_NMT) {
    return blad(`Siatka ma za dużo węzłów (najwyżej ${MAKS_WEZLOW_NMT}).`);
  }
  if (e0 % krok !== 0 || n0 % krok !== 0)
    return blad('Początek siatki musi być wielokrotnością kroku.');
  const o = OBWIEDNIA_PL_MM;
  const e1 = e0 + (kolumny - 1) * krok;
  const n1 = n0 + (wiersze - 1) * krok;
  if (
    e0 * 1000 < o.minWschod ||
    e1 * 1000 > o.maxWschod ||
    n0 * 1000 < o.minPolnoc ||
    n1 * 1000 > o.maxPolnoc
  ) {
    return blad('Siatka leży poza Polską (EPSG:2180).');
  }
  return sukces({ usluga: 'nmt', e0, n0, krok, kolumny, wiersze });
}

export const MAKS_BOK_MAPY_MM = 500_000;
export const MAKS_PX_MAPY = 1024;

// Metry z ≤ 3 miejscami po kropce → mm całkowite, bez liczb zmiennoprzecinkowych.
const METRY = /^(0|[1-9]\d{0,6})(?:\.(\d{1,3}))?$/;
const metryNaMm = (p: URLSearchParams, nazwa: string): number | undefined => {
  const m = METRY.exec(p.get(nazwa) ?? '');
  return m === null ? undefined : Number(m[1]) * 1000 + Number(((m[2] ?? '') + '00').slice(0, 3));
};
const wPolsce = (e: number, n: number): boolean =>
  e >= OBWIEDNIA_PL_MM.minWschod &&
  e <= OBWIEDNIA_PL_MM.maxWschod &&
  n >= OBWIEDNIA_PL_MM.minPolnoc &&
  n <= OBWIEDNIA_PL_MM.maxPolnoc;

function walidujMpzpMapa(p: URLSearchParams): Wynik<ZapytanieGis, BladGis> {
  const e0Mm = metryNaMm(p, 'e0');
  const n0Mm = metryNaMm(p, 'n0');
  const e1Mm = metryNaMm(p, 'e1');
  const n1Mm = metryNaMm(p, 'n1');
  const px = calkowita(p, 'px');
  if (
    e0Mm === undefined ||
    n0Mm === undefined ||
    e1Mm === undefined ||
    n1Mm === undefined ||
    px === undefined
  ) {
    return blad('Parametry e0, n0, e1, n1 (m, do 3 miejsc po kropce) i px muszą być liczbami.');
  }
  if (px < 1 || px > MAKS_PX_MAPY)
    return blad(`Rozmiar obrazu (px) musi być z zakresu 1–${MAKS_PX_MAPY}.`);
  if (e1Mm <= e0Mm || n1Mm <= n0Mm) return blad('Obszar musi mieć dodatnią szerokość i wysokość.');
  if (e1Mm - e0Mm > MAKS_BOK_MAPY_MM || n1Mm - n0Mm > MAKS_BOK_MAPY_MM) {
    return blad('Obszar mapy planów jest za duży (bok najwyżej 500 m).');
  }
  if (!wPolsce(e0Mm, n0Mm) || !wPolsce(e1Mm, n1Mm))
    return blad('Obszar leży poza Polską (EPSG:2180).');
  return sukces({ usluga: 'mpzp-mapa', e0Mm, n0Mm, e1Mm, n1Mm, px });
}

function walidujMpzpInfo(p: URLSearchParams): Wynik<ZapytanieGis, BladGis> {
  const eMm = metryNaMm(p, 'e');
  const nMm = metryNaMm(p, 'n');
  if (eMm === undefined || nMm === undefined) {
    return blad('Współrzędne e i n muszą być liczbami (m, do 3 miejsc po kropce).');
  }
  if (!wPolsce(eMm, nMm)) return blad('Punkt leży poza Polską (EPSG:2180).');
  return sukces({ usluga: 'mpzp-info', eMm, nMm });
}

/** Waliduje parametry zapytania; nie przyjmuje żadnych adresów, nazw hostów ani ścieżek. */
export function waliduj(p: URLSearchParams): Wynik<ZapytanieGis, BladGis> {
  const usluga = p.get('usluga') ?? '';
  const dozwolone = Object.hasOwn(DOZWOLONE, usluga) ? DOZWOLONE[usluga] : undefined;
  if (dozwolone === undefined) return blad('Nieznana usługa (orto, nmt, mpzp-mapa, mpzp-info).');
  for (const [k] of p) {
    if (!dozwolone.includes(k)) return blad('Nieznany parametr zapytania.');
  }
  for (const k of dozwolone) {
    if (p.getAll(k).length > 1) return blad('Powtórzony parametr zapytania.');
  }
  if (usluga === 'orto') return walidujOrto(p);
  if (usluga === 'mpzp-mapa') return walidujMpzpMapa(p);
  if (usluga === 'mpzp-info') return walidujMpzpInfo(p);
  return walidujNmt(p);
}
