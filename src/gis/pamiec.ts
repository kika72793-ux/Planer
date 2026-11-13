import { porazka, sukces, type Wynik } from '@/wspolne/wynik';

/**
 * Pamięć danych geoportalu (E11-01c, ADR-045): interfejs magazynu i czysta polityka — klucze,
 * ważność (TTL) per rodzaj, LRU do limitu, tryb „bez zapisu” po przekroczeniu kwoty. Magazyn
 * w przeglądarce (IndexedDB `planer-gis`, magazyn `wpisy`) implementuje `src/app/magazynGis.ts`;
 * tu jest też magazyn w pamięci RAM do testów. Zegar jest wstrzykiwany.
 */

export type RodzajDanych = 'orto' | 'nmt' | 'plan';

const DZIEN_MS = 24 * 3600 * 1000;
/** Ważność wpisu: zdjęcie 180 dni, NMT 365 dni, plan 30 dni. */
export const TTL_MS: Readonly<Record<RodzajDanych, number>> = {
  orto: 180 * DZIEN_MS,
  nmt: 365 * DZIEN_MS,
  plan: 30 * DZIEN_MS,
};
/** Łączny limit pamięci: 50 MB (przy małym wolnym miejscu w przeglądarce — 10 MB). */
export const LIMIT_BAJTOW = 50 * 1024 * 1024;
export const LIMIT_BAJTOW_MALY = 10 * 1024 * 1024;

/** Opis wpisu bez danych (do wyboru, co usunąć). */
export interface MetaWpisu {
  readonly klucz: string;
  readonly rodzaj: RodzajDanych;
  /** Bajty — rozmiar danych według pobierającego. */
  readonly rozmiar: number;
  /** Czas pobrania (ms od epoki). */
  readonly pobrano: number;
  /** Czas ostatniego użycia (ms od epoki) — klucz LRU. */
  readonly uzyto: number;
}

export interface WpisGis extends MetaWpisu {
  readonly dane: unknown;
}

export type BladMagazynu = 'kwota' | 'blad';

/** Magazyn wpisów (IndexedDB w aplikacji, RAM w testach). Nie rzuca wyjątków — zwraca `Wynik`. */
export interface MagazynGis {
  pobierz(klucz: string): Promise<WpisGis | undefined>;
  zapisz(wpis: WpisGis): Promise<Wynik<true, BladMagazynu>>;
  /** Tylko metadane wszystkich wpisów. */
  /** Ustawia tylko `uzyto` (bez przepisywania danych); brak wpisu — nic nie robi. */
  dotknij(klucz: string, uzyto: number): Promise<void>;
  spis(): Promise<readonly MetaWpisu[]>;
  usun(klucze: readonly string[]): Promise<void>;
  wyczysc(): Promise<void>;
}

export const kluczOrto = (poziom: number, wiersz: number, kolumna: number): string =>
  `orto:${poziom}:${wiersz}:${kolumna}`;
export const kluczNmt = (
  krokMm: number,
  e0Mm: number,
  n0Mm: number,
  kolumny: number,
  wiersze: number,
): string => `nmt:${krokMm}:${e0Mm}:${n0Mm}:${kolumny}x${wiersze}`;
export const kluczPlanu = (wschodMm: number, polnocMm: number): string =>
  `plan:${wschodMm}:${polnocMm}`;

export function czyAktualny(wpis: MetaWpisu, teraz: number): boolean {
  return teraz - wpis.pobrano <= TTL_MS[wpis.rodzaj];
}

/** Data pobrania do komunikatów: `RRRR-MM-DD` (UTC). */
export function dataPobrania(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Które wpisy usunąć, żeby po dodaniu `nowyRozmiar` bajtów suma mieściła się w `limit`:
 * od najdawniej używanych (przy remisie — starsze pobranie, potem klucz). Wpis o kluczu
 * `pomin` (nadpisywany) nie liczy się do sumy. Nowy wpis większy od limitu → `null`.
 */
export function doUsuniecia(
  spis: readonly MetaWpisu[],
  nowyRozmiar: number,
  limit: number,
  pomin?: string,
): string[] | null {
  if (nowyRozmiar > limit) return null;
  const pozostale = spis.filter((w) => w.klucz !== pomin);
  let suma = pozostale.reduce((s, w) => s + w.rozmiar, 0) + nowyRozmiar;
  const kolejnosc = [...pozostale].sort(
    (a, b) => a.uzyto - b.uzyto || a.pobrano - b.pobrano || (a.klucz < b.klucz ? -1 : 1),
  );
  const wynik: string[] = [];
  for (const w of kolejnosc) {
    if (suma <= limit) break;
    wynik.push(w.klucz);
    suma -= w.rozmiar;
  }
  return wynik;
}

export interface OpcjePamieci {
  readonly teraz?: () => number;
  readonly limitBajtow?: number;
}

export interface Odczyt {
  readonly wpis: WpisGis;
  readonly aktualny: boolean;
}

export interface PamiecGis {
  /** Wpis (także przeterminowany — decyzję podejmuje klient) i odświeżenie `uzyto`. */
  odczytaj(klucz: string): Promise<Odczyt | undefined>;
  /** Zapis z LRU i jednym ponowieniem po błędzie kwoty; `false` = nie zapisano (dane i tak pokazać). */
  zapisz(klucz: string, rodzaj: RodzajDanych, dane: unknown, rozmiar: number): Promise<boolean>;
  /** Tryb „bez zapisu” po nieudanej próbie zwolnienia miejsca (do końca sesji albo `wlaczZapis`). */
  bezZapisu(): boolean;
  wlaczZapis(): void;
  wyczysc(): Promise<void>;
  /** Zmiana limitu (np. 10 MB, gdy przeglądarka ma mało wolnego miejsca). */
  ustawLimit(bajtow: number): void;
}

export function utworzPamiec(magazyn: MagazynGis, opcje: OpcjePamieci = {}): PamiecGis {
  const teraz = opcje.teraz ?? Date.now;
  let limit = opcje.limitBajtow ?? LIMIT_BAJTOW;
  let bez = false;

  /** Zwalnia miejsce pod wpis `rozmiar` bajtów w limicie `pulap`; `false`, gdy się nie da. */
  async function zwolnij(klucz: string, rozmiar: number, pulap: number): Promise<boolean> {
    const spis = await magazyn.spis();
    const usun = doUsuniecia(spis, rozmiar, pulap, klucz);
    if (usun === null) return false;
    if (usun.length > 0) await magazyn.usun(usun);
    return true;
  }

  return {
    async odczytaj(klucz) {
      const wpis = await magazyn.pobierz(klucz);
      if (wpis === undefined) return undefined;
      const t = teraz();
      await magazyn.dotknij(klucz, t); // tylko `uzyto` — bez przepisywania danych
      return { wpis: { ...wpis, uzyto: t }, aktualny: czyAktualny(wpis, t) };
    },

    async zapisz(klucz, rodzaj, dane, rozmiar) {
      if (bez || !(await zwolnij(klucz, rozmiar, limit))) return false;
      const t = teraz();
      const wpis: WpisGis = { klucz, rodzaj, dane, rozmiar, pobrano: t, uzyto: t };
      let w = await magazyn.zapisz(wpis);
      if (!w.ok && w.blad === 'kwota') {
        // jedno ponowienie po usunięciu najdawniej używanych: pułap = 80% tego, co jest zapisane
        const suma = (await magazyn.spis()).reduce(
          (x, m) => x + (m.klucz === klucz ? 0 : m.rozmiar),
          0,
        );
        if (await zwolnij(klucz, rozmiar, Math.min(limit, Math.floor(suma * 0.8)))) {
          w = await magazyn.zapisz(wpis);
        }
      }
      if (w.ok) return true;
      if (w.blad === 'kwota') bez = true;
      return false;
    },

    bezZapisu: () => bez,
    wlaczZapis() {
      bez = false;
    },
    wyczysc: () => magazyn.wyczysc(),
    ustawLimit(bajtow) {
      limit = bajtow;
    },
  };
}

/** Magazyn w pamięci RAM (testy). `kwotaBajtow` — przekroczenie daje błąd `kwota` jak `QuotaExceededError`. */
export function utworzMagazynWPamieci(
  kwotaBajtow = Number.POSITIVE_INFINITY,
): MagazynGis & { readonly wpisy: ReadonlyMap<string, WpisGis> } {
  const wpisy = new Map<string, WpisGis>();
  const suma = (bez: string): number =>
    [...wpisy.values()].reduce((s, w) => s + (w.klucz === bez ? 0 : w.rozmiar), 0);
  return {
    wpisy,
    pobierz: (klucz) => Promise.resolve(wpisy.get(klucz)),
    zapisz(wpis) {
      if (suma(wpis.klucz) + wpis.rozmiar > kwotaBajtow) return Promise.resolve(porazka('kwota'));
      wpisy.set(wpis.klucz, wpis);
      return Promise.resolve(sukces(true as const));
    },
    dotknij(klucz, uzyto) {
      const w = wpisy.get(klucz);
      if (w !== undefined) wpisy.set(klucz, { ...w, uzyto });
      return Promise.resolve();
    },
    spis: () =>
      Promise.resolve(
        [...wpisy.values()].map(({ klucz, rodzaj, rozmiar, pobrano, uzyto }) => ({
          klucz,
          rodzaj,
          rozmiar,
          pobrano,
          uzyto,
        })),
      ),
    usun(klucze) {
      for (const k of klucze) wpisy.delete(k);
      return Promise.resolve();
    },
    wyczysc() {
      wpisy.clear();
      return Promise.resolve();
    },
  };
}
