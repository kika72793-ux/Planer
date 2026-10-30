import { KATEGORIA } from '@/projekt/obiekty';

/**
 * Rodzaje reguł silnika (E4-05/E4-06, ADR-031): który oceniacz stosuje regułę, jakie progi
 * musi mieć (nazwa → jednostka) i jakie warunki przyjmuje. Tylko nazwy — wartości progów
 * są wyłącznie w danych (`reguly/*.json`).
 */
export const RODZAJE_REGUL = [
  'sciana-od-granicy',
  'sciana-nierownolegla-od-granicy',
  'budynek-przy-granicy',
  'okno-dachowe-od-granicy',
  'okap-od-granicy',
  'obiekt-od-granicy',
  'obiekt-od-obiektu',
  'szerokosc-dojazdu',
  'odleglosc-od-lasu',
] as const;
export type RodzajReguly = (typeof RODZAJE_REGUL)[number];

type JednostkaProgu = 'mm' | 'setne-stopnia';
type RodzajWarunku = 'otwory' | 'typy' | 'rodzaje' | 'logiczny';

export interface OpisRodzaju {
  progi: Readonly<Record<string, JednostkaProgu>>;
  progiOpcjonalne?: Readonly<Record<string, JednostkaProgu>>;
  warunki: Readonly<Record<string, RodzajWarunku>>;
  warunkiWymagane?: readonly string[];
}

/**
 * Kierunek progu (ADR-031): „min” — wartość projektu ma być ≥ progu (albo próg dolny zakresu),
 * więc nadpisanie mniejszą wartością łagodzi; „max” — odwrotnie.
 */
export const KIERUNEK_PROGU: Readonly<Record<string, 'min' | 'max'>> = {
  odleglosc: 'min',
  szerokosc: 'min',
  'kat-min': 'min',
  'kat-max': 'max',
  'odleglosc-maks': 'max',
  'dlugosc-maks': 'max',
  'wysokosc-maks': 'max',
};

/** Warunek wspólny reguł „od granicy”: pomiń bok przy drodze (`site.road`). */
const OD_GRANICY = { 'pomin-bok-drogi': 'logiczny' } as const;

export const OPIS_RODZAJU: Readonly<Record<RodzajReguly, OpisRodzaju>> = {
  /** Ściana budynku zwrócona do boku granicy; `otwory`: „z-otworami” | „bez-otworow”. */
  'sciana-od-granicy': {
    progi: { odleglosc: 'mm' },
    warunki: { otwory: 'otwory', typy: 'typy', ...OD_GRANICY },
    warunkiWymagane: ['otwory'],
  },
  /** Wyjątek: ściana pod kątem ≥ `kat-min` (i ≤ `kat-max`) do boku — zastępuje regułę ogólną. */
  'sciana-nierownolegla-od-granicy': {
    progi: { odleglosc: 'mm', 'kat-min': 'setne-stopnia' },
    progiOpcjonalne: { 'kat-max': 'setne-stopnia' },
    warunki: { otwory: 'otwory', typy: 'typy', ...OD_GRANICY },
    warunkiWymagane: ['otwory'],
  },
  /**
   * Wyjątek: ściana nie dalej niż `odleglosc-maks` od boku — dopuszczalna, gdy jej długość
   * ≤ `dlugosc-maks` i wysokość budynku ≤ `wysokosc-maks` (jeśli podana).
   */
  'budynek-przy-granicy': {
    progi: { 'odleglosc-maks': 'mm', 'dlugosc-maks': 'mm' },
    progiOpcjonalne: { 'wysokosc-maks': 'mm' },
    warunki: { otwory: 'otwory', typy: 'typy', ...OD_GRANICY },
  },
  'okno-dachowe-od-granicy': {
    progi: { odleglosc: 'mm' },
    warunki: { typy: 'typy', ...OD_GRANICY },
  },
  /** Okap / gzyms: obrys okapu obiektów z dachem i wysięgiem > 0. */
  'okap-od-granicy': {
    progi: { odleglosc: 'mm' },
    warunki: { typy: 'typy', ...OD_GRANICY },
  },
  /**
   * Rzut obiektu od granicy: `typy` (wymagane), `rodzaje` (atrybut `kind`), `z-samochodem`
   * (obiekty z atrybutem `parking` — tylko z autem).
   */
  'obiekt-od-granicy': {
    progi: { odleglosc: 'mm' },
    warunki: { typy: 'typy', rodzaje: 'rodzaje', 'z-samochodem': 'logiczny', ...OD_GRANICY },
    warunkiWymagane: ['typy'],
  },
  /** Obiekt A od obiektu B (np. szambo od studni). */
  'obiekt-od-obiektu': {
    progi: { odleglosc: 'mm' },
    warunki: { 'typy-a': 'typy', 'typy-b': 'typy', 'rodzaje-a': 'rodzaje', 'rodzaje-b': 'rodzaje' },
    warunkiWymagane: ['typy-a', 'typy-b'],
  },
  /** Szerokość dojazdu — model nie zna drogi dojazdowej: zawsze „wymaga sprawdzenia”. */
  'szerokosc-dojazdu': { progi: { szerokosc: 'mm' }, warunki: {} },
  /** Las — warstwa ręczna, której model jeszcze nie ma: „brak danych”. */
  'odleglosc-od-lasu': { progi: { odleglosc: 'mm' }, warunki: { typy: 'typy' } },
};

const TYPY = new Set<string>(Object.keys(KATEGORIA));
const WARTOSCI_OTWOROW = new Set(['z-otworami', 'bez-otworow']);

/** Błędy zgodności progów i warunków reguły z jej rodzajem (do walidacji schematu). */
export function bledyRodzaju(r: {
  rodzaj: RodzajReguly;
  progi: readonly { nazwa: string; jednostka: JednostkaProgu }[];
  warunki: Readonly<Record<string, unknown>>;
}): { sciezka: (string | number)[]; komunikat: string }[] {
  const opis = OPIS_RODZAJU[r.rodzaj];
  const bledy: { sciezka: (string | number)[]; komunikat: string }[] = [];
  const dozwolone = { ...opis.progi, ...opis.progiOpcjonalne };
  for (const [nazwa, jednostka] of Object.entries(opis.progi)) {
    if (!r.progi.some((p) => p.nazwa === nazwa && p.jednostka === jednostka)) {
      bledy.push({ sciezka: ['progi'], komunikat: `Brak progu „${nazwa}” (${jednostka}).` });
    }
  }
  r.progi.forEach((p, i) => {
    if (dozwolone[p.nazwa] !== p.jednostka) {
      bledy.push({
        sciezka: ['progi', i],
        komunikat: `Rodzaj „${r.rodzaj}” nie ma progu „${p.nazwa}” w ${p.jednostka}.`,
      });
    }
  });
  for (const w of opis.warunkiWymagane ?? []) {
    if (!(w in r.warunki)) bledy.push({ sciezka: ['warunki'], komunikat: `Brak warunku „${w}”.` });
  }
  for (const [k, v] of Object.entries(r.warunki)) {
    const typ = opis.warunki[k];
    const poprawny =
      typ === 'otwory'
        ? typeof v === 'string' && WARTOSCI_OTWOROW.has(v)
        : typ === 'typy'
          ? Array.isArray(v) && v.length > 0 && v.every((t) => TYPY.has(t as string))
          : typ === 'rodzaje'
            ? Array.isArray(v) && v.length > 0
            : typ === 'logiczny' && typeof v === 'boolean';
    if (!poprawny) {
      bledy.push({
        sciezka: ['warunki', k],
        komunikat: `Niepoprawny warunek „${k}” dla rodzaju „${r.rodzaj}”.`,
      });
    }
  }
  return bledy;
}
