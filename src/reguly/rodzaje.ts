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
  'procedura-obiektu',
  'termin-ustawowy',
  'stawka-vat',
  'okres-prawny',
  'przenikanie-przegrody',
] as const;
export type RodzajReguly = (typeof RODZAJE_REGUL)[number];

/**
 * Jednostki progów — zawsze liczby całkowite (`dni` — terminy ustawowe, E16-01d;
 * `punkty-bazowe` — stawki, 1 pkt = 0,01 punktu procentowego, E17-01d, ADR-042;
 * `lata`, `miesiace` — okresy prawne: rękojmia, przeglądy, ulgi, E21-03d; całkowite ≥ 0;
 * `mW-m2K` — współczynnik U, całkowite 1…10 000, E22-06b).
 */
export const JEDNOSTKI_PROGU = [
  'mm',
  'setne-stopnia',
  'mm2',
  'szt',
  'dni',
  'punkty-bazowe',
  'lata',
  'miesiace',
  'mW-m2K',
] as const;
export type JednostkaProgu = (typeof JEDNOSTKI_PROGU)[number];

/**
 * Zakres wartości w jednostce (włącznie). Punkty bazowe: 0…całość podstawy — definicja jednostki
 * (100 % = 10 000 pkt), a nie próg prawny; stawki przychodzą wyłącznie z danych.
 */
export const ZAKRES_JEDNOSTKI: Readonly<
  Partial<Record<JednostkaProgu, readonly [number, number]>>
> = {
  'punkty-bazowe': [0, 10_000],
  /** U w mW/(m²·K), całkowite 1…10 000 (E22-06b, ADR-051 p. 10) — zakres jednostki, nie próg prawny. */
  'mW-m2K': [1, 10_000],
};
type RodzajWarunku = 'otwory' | 'typy' | 'rodzaje' | 'logiczny' | 'procedura' | 'tekst';

/** Procedury w kolejności od najłagodniejszej (ADR-033). */
export const PROCEDURY = ['bez-formalnosci', 'zgloszenie', 'pozwolenie'] as const;
export type Procedura = (typeof PROCEDURY)[number];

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
  'powierzchnia-zabudowy-maks': 'max',
  'rozpietosc-maks': 'max',
  'odleglosc-od-granicy-min': 'min',
  'liczba-na-powierzchnie': 'max',
  'powierzchnia-dzialki-na': 'min',
  'dlugosc-maks': 'max',
  'wysokosc-maks': 'max',
  /** Termin ustawowy — nadpisań MPZP/WZ nie ma (tylko mm); kierunek dla kompletności. */
  termin: 'max',
  /** Stawka podatku i próg powierzchni dla stawki obniżonej — nadpisań też nie ma. */
  stawka: 'max',
  'powierzchnia-uzytkowa-maks': 'max',
  /** Okresy prawne (E21-03d) — nadpisań nie ma; kierunek dla kompletności. */
  'okres-lata': 'max',
  'okres-miesiace': 'max',
  'okres-dni': 'max',
  /** Największe dopuszczalne U przegrody (E22-06b) — nadpisań MPZP/WZ nie ma. */
  'u-max': 'max',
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
  /**
   * Procedura dla obiektu (E4-09, ADR-033): `procedura` obowiązuje, gdy obiekt pasuje do
   * `typy`/`rodzaje` i spełnia wszystkie podane progi. `liczba-na-powierzchnie` i
   * `powierzchnia-dzialki-na` występują razem (limit obiektów na każde N mm² działki).
   */
  'procedura-obiektu': {
    progi: {},
    progiOpcjonalne: {
      'powierzchnia-zabudowy-maks': 'mm2',
      'wysokosc-maks': 'mm',
      'rozpietosc-maks': 'mm',
      'odleglosc-od-granicy-min': 'mm',
      'liczba-na-powierzchnie': 'szt',
      'powierzchnia-dzialki-na': 'mm2',
    },
    warunki: { typy: 'typy', rodzaje: 'rodzaje', procedura: 'procedura' },
    warunkiWymagane: ['typy', 'procedura'],
  },
  /**
   * Termin ustawowy (E16-01d, ADR-041): próg `termin` w dniach kalendarzowych. Nie ocenia
   * projektu — czyta go `informacjaOTerminie` (`terminy.ts`) dla harmonogramu budowy.
   */
  'termin-ustawowy': { progi: { termin: 'dni' }, warunki: {} },
  /**
   * Stawka VAT (E17-01d, ADR-042): próg `stawka` w punktach bazowych; dla stawki obniżonej
   * opcjonalny próg `powierzchnia-uzytkowa-maks` (mm²) i warunek opisowy `warunek` (tekst
   * z przepisu). Nie ocenia projektu — czyta ją `informacjaOStawce` (`stawki.ts`); kosztorys
   * nie rozstrzyga sam, czy stawka przysługuje.
   */
  'stawka-vat': {
    progi: { stawka: 'punkty-bazowe' },
    progiOpcjonalne: { 'powierzchnia-uzytkowa-maks': 'mm2' },
    warunki: { warunek: 'tekst' },
  },
  /**
   * Okres prawny (E21-03d): rękojmia, gwarancja, przeglądy okresowe, okres odliczania ulgi.
   * Dokładnie jeden z progów `okres-lata`, `okres-miesiace`, `okres-dni` (całkowite ≥ 0).
   * Nie ocenia projektu — dane do odwołań z list kontrolnych i przypomnień (etap 22).
   */
  'okres-prawny': {
    progi: {},
    progiOpcjonalne: {
      'okres-lata': 'lata',
      'okres-miesiace': 'miesiace',
      'okres-dni': 'dni',
    },
    warunki: { warunek: 'tekst' },
  },
  /**
   * Największe dopuszczalne U przegrody (E22-06b, ADR-051 p. 10): próg `u-max` w mW/(m²·K),
   * warunek `przegrody` — rodzaje przegród projektu (`wall`, `roof`, `floor-ground`,
   * `ceiling-unheated`, `window`, `door`), których dotyczy. Ocenia `ocenPrzegrody` (`energia.ts`).
   * Do potwierdzenia w E22-06d z tekstem jednolitym: tabela WT może rozróżniać strop pod nieogrzewanym
   * poddaszem i nad nieogrzewaną piwnicą oraz zależeć od temperatury wewnętrznej i rodzaju okna (połaciowe).
   */
  'przenikanie-przegrody': {
    progi: { 'u-max': 'mW-m2K' },
    warunki: { przegrody: 'rodzaje' },
    warunkiWymagane: ['przegrody'],
  },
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
  if (r.rodzaj === 'okres-prawny' && r.progi.length !== 1) {
    bledy.push({
      sciezka: ['progi'],
      komunikat: 'Okres prawny ma dokładnie jeden próg: lata, miesiące albo dni.',
    });
  }
  const zLicznikiem = r.progi.filter((p) =>
    ['liczba-na-powierzchnie', 'powierzchnia-dzialki-na'].includes(p.nazwa),
  );
  if (zLicznikiem.length === 1) {
    bledy.push({
      sciezka: ['progi'],
      komunikat: 'Progi „liczba-na-powierzchnie” i „powierzchnia-dzialki-na” podaje się razem.',
    });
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
            : typ === 'procedura'
              ? typeof v === 'string' && (PROCEDURY as readonly string[]).includes(v)
              : typ === 'tekst'
                ? typeof v === 'string' && v.trim().length > 0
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
