import type { NazwaKoloru } from '@/scena3d/materialy';

/**
 * Rodzaje powierzchni modeli (E9-01): parametry PBR i skala kafelka. Czysty: bez Three.js.
 * Siatka niesie w wierzchołku indeks rodzaju (`powierzchnia`), a shader (materiał trójpłaszczyznowy)
 * bierze stąd roughness, metalness i skalę wzoru w metrach świata.
 */

export interface RodzajPowierzchni {
  nazwa: string;
  /** Szorstkość 0–1 (przy włączonych teksturach; bez nich zostaje 1 jak dotąd). */
  roughness: number;
  /** Metaliczność 0–1. */
  metalness: number;
  /** Bok jednego kafelka tekstury w metrach świata (> 0). */
  skalaM: number;
  /** Siła normalnej (0 — bez wypukłości). */
  normalna: number;
  /**
   * Moc światła własnego nocą (E9-10), liniowo przed tone mappingiem; brak = 0. Mnoży ją uniform
   * nocy (`SWIATLO_NOCNE`), więc w dzień powierzchnia nie świeci.
   */
  emisja?: number;
}

/** Kolejność = indeks w atrybucie `powierzchnia` i numer warstwy tekstury. 0 = neutralna. */
export const RODZAJE = [
  { nazwa: 'neutralna', roughness: 1, metalness: 0, skalaM: 1, normalna: 0 },
  { nazwa: 'tynk', roughness: 0.92, metalness: 0, skalaM: 1.2, normalna: 0.6 },
  { nazwa: 'cegla', roughness: 0.85, metalness: 0, skalaM: 1.0, normalna: 1.0 },
  { nazwa: 'drewno', roughness: 0.7, metalness: 0, skalaM: 0.8, normalna: 0.6 },
  { nazwa: 'dachowka', roughness: 0.65, metalness: 0, skalaM: 0.9, normalna: 1.2 },
  { nazwa: 'blacha', roughness: 0.45, metalness: 0.6, skalaM: 1.0, normalna: 0.5 },
  { nazwa: 'kostka', roughness: 0.8, metalness: 0, skalaM: 1.0, normalna: 1.0 },
  { nazwa: 'beton', roughness: 0.9, metalness: 0, skalaM: 1.5, normalna: 0.5 },
  { nazwa: 'trawa', roughness: 0.95, metalness: 0, skalaM: 2.0, normalna: 0.7 },
  { nazwa: 'szklo', roughness: 0.1, metalness: 0, skalaM: 1.0, normalna: 0 },
  { nazwa: 'metal', roughness: 0.4, metalness: 0.8, skalaM: 0.5, normalna: 0.2 },
  // Szczegóły architektury (E9-10): szyba okna oświetlonego od wewnątrz i klosz lampy przy drzwiach
  // — te same parametry PBR co szkło, ale świecą nocą (bloom na Ultra podchwytuje luminancję > 1,5).
  { nazwa: 'szklo-swiatlo', roughness: 0.1, metalness: 0, skalaM: 1.0, normalna: 0, emisja: 2.7 },
  { nazwa: 'lampa', roughness: 0.35, metalness: 0, skalaM: 1.0, normalna: 0, emisja: 4.2 },
  // Meble (E15-01c, ADR-040): dopisane na końcu, więc indeksy dotychczasowych rodzajów się nie zmieniają.
  { nazwa: 'tkanina', roughness: 0.95, metalness: 0, skalaM: 0.3, normalna: 0.8 },
  { nazwa: 'ceramika', roughness: 0.15, metalness: 0, skalaM: 0.6, normalna: 0.1 },
  { nazwa: 'lakier', roughness: 0.2, metalness: 0, skalaM: 1.0, normalna: 0.05 },
] as const satisfies readonly RodzajPowierzchni[];

export type NazwaRodzaju = (typeof RODZAJE)[number]['nazwa'];

export const LICZBA_RODZAJOW = RODZAJE.length;

/** Indeks rodzaju po nazwie. */
export function indeksRodzaju(nazwa: NazwaRodzaju): number {
  return RODZAJE.findIndex((r) => r.nazwa === nazwa);
}

/** Rodzaj powierzchni każdej nazwy z `KOLORY` (kompletność wymusza typ `Record`). */
export const POWIERZCHNIA_KOLORU: Readonly<Record<NazwaKoloru, NazwaRodzaju>> = {
  sciana: 'tynk',
  scianaWewnatrz: 'tynk',
  osciezne: 'tynk',
  szyba: 'szklo',
  dachowka: 'dachowka',
  papa: 'blacha',
  podbitka: 'tynk',
  rama: 'metal',
  drewno: 'drewno',
  przeslo: 'drewno',
  brama: 'drewno',
  kostka: 'kostka',
  postoj: 'kostka',
  deski: 'drewno',
  beton: 'beton',
  wlaz: 'metal',
  kora: 'drewno',
  lisciaste: 'trawa',
  iglaste: 'trawa',
  krzew: 'trawa',
  karoseria: 'metal',
  opona: 'metal',
  obrzeze: 'beton',
  krawezniki: 'beton',
  krawedz: 'beton',
  szybaCiemna: 'szklo',
  parapet: 'blacha',
  rynna: 'blacha',
  komin: 'cegla',
  cokol: 'beton',
  lampa: 'lampa',
  strop: 'beton',
  scianaSurowa: 'cegla',
  scianaWnetrzaSurowa: 'beton',
  fundament: 'beton',
};

/** Moc światła własnego rodzaju nocą (0 — nie świeci). */
export const emisjaRodzaju = (r: RodzajPowierzchni): number => r.emisja ?? 0;

/** Indeks rodzaju powierzchni dla nazwy koloru. */
export function powierzchniaKoloru(nazwa: NazwaKoloru): number {
  return indeksRodzaju(POWIERZCHNIA_KOLORU[nazwa]);
}
