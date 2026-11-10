/**
 * Miary elementów przedmiaru i przeliczniki jednostek (E17-01c, ADR-042).
 *
 * Wszystkie ilości są liczbami całkowitymi: mm, mm², mm³ i sztuki. Wyświetlanie w m, m², m³
 * to dzielenie całkowite z resztą (obcięcie do 2 miejsc po przecinku) — bez `toFixed` na
 * ułamkach, żeby ilość nigdy nie była zawyżona przez zaokrąglenie. Czyste, bez Reacta.
 */

/** Rodzaje elementów przedmiaru (kontrakt z cennikiem: `PozycjaCennika.element`). */
export const RODZAJE_ELEMENTOW = [
  'fundament',
  'sciany-zewnetrzne',
  'sciany-szczytowe',
  'sciany-dzialowe',
  'strop',
  'dach',
  'okna-dachowe',
  'okna',
  'drzwi-zewnetrzne',
  'drzwi-wewnetrzne',
  'schody',
  'posadzka',
  'sufit',
  'sciany-wewnetrzne',
  'mebel',
  'ogrodzenie',
  'brama-furtka',
  'nawierzchnia',
  'obiekt',
] as const;

export type RodzajElementu = (typeof RODZAJE_ELEMENTOW)[number];

/** Miary pozycji przedmiaru: długość w mm, pole w mm², objętość w mm³, sztuki. */
export type Miara = 'dlugoscMm' | 'poleMm2' | 'objetoscMm3' | 'sztuki';

export const MIARY: readonly Miara[] = ['dlugoscMm', 'poleMm2', 'objetoscMm3', 'sztuki'];

/** Miary, które przedmiar podaje dla danego elementu (pierwsza — główna). */
export const MIARY_ELEMENTU: Readonly<Record<RodzajElementu, readonly Miara[]>> = {
  fundament: ['objetoscMm3', 'dlugoscMm'],
  'sciany-zewnetrzne': ['poleMm2', 'objetoscMm3', 'dlugoscMm'],
  'sciany-szczytowe': ['poleMm2', 'objetoscMm3'],
  'sciany-dzialowe': ['poleMm2', 'dlugoscMm'],
  strop: ['poleMm2', 'objetoscMm3'],
  dach: ['poleMm2', 'dlugoscMm'],
  'okna-dachowe': ['sztuki', 'poleMm2'],
  okna: ['sztuki', 'poleMm2'],
  'drzwi-zewnetrzne': ['sztuki', 'poleMm2'],
  'drzwi-wewnetrzne': ['sztuki', 'poleMm2'],
  schody: ['sztuki'],
  posadzka: ['poleMm2'],
  sufit: ['poleMm2'],
  'sciany-wewnetrzne': ['poleMm2'],
  mebel: ['sztuki'],
  ogrodzenie: ['dlugoscMm'],
  'brama-furtka': ['sztuki', 'dlugoscMm'],
  nawierzchnia: ['poleMm2'],
  obiekt: ['sztuki'],
};

/** Jednostki cennika (ADR-042). `kpl` = 1 na obiekt. */
export const JEDNOSTKI_CENNIKA = ['m', 'm2', 'm3', 'szt', 'kpl'] as const;
export type JednostkaCennika = (typeof JEDNOSTKI_CENNIKA)[number];

/** Miara, w której przedmiar podaje ilość dla jednostki cennika (`kpl` — sztuki obiektu). */
export const MIARA_JEDNOSTKI: Readonly<Record<JednostkaCennika, Miara>> = {
  m: 'dlugoscMm',
  m2: 'poleMm2',
  m3: 'objetoscMm3',
  szt: 'sztuki',
  kpl: 'sztuki',
};

/** Ile miar podstawowych (mm, mm², mm³, szt.) mieści się w jednostce cennika. */
export const DZIELNIK_JEDNOSTKI: Readonly<Record<JednostkaCennika, number>> = {
  m: 1000,
  m2: 1_000_000,
  m3: 1_000_000_000,
  szt: 1,
  kpl: 1,
};

/** Czy jednostka cennika odpowiada jednej z miar elementu. */
export function jednostkaPasujeDoElementu(
  jednostka: JednostkaCennika,
  element: RodzajElementu,
): boolean {
  return MIARY_ELEMENTU[element].includes(MIARA_JEDNOSTKI[jednostka]);
}

function sprawdz(x: number): void {
  if (!Number.isSafeInteger(x) || x < 0) {
    throw new RangeError(`Ilość musi być nieujemną liczbą całkowitą (jest ${x})`);
  }
}

/** Zaokrągla w dół z tolerancją na szum zmiennoprzecinkowy (4999,9999999 → 5000). */
export function wDol(x: number): number {
  return Math.floor(x + 1e-6);
}

/** Całkowita część i setne części jednostki głównej (obcięcie, nie zaokrąglenie). */
export function naJednostkeGlowna(
  ilosc: number,
  dzielnik: number,
): { calkowite: number; setne: number } {
  sprawdz(ilosc);
  const calkowite = Math.floor(ilosc / dzielnik);
  const reszta = ilosc - calkowite * dzielnik;
  return { calkowite, setne: Math.floor((reszta * 100) / dzielnik) };
}

function tekst(ilosc: number, dzielnik: number, jednostka: string): string {
  const { calkowite, setne } = naJednostkeGlowna(ilosc, dzielnik);
  return `${calkowite},${String(setne).padStart(2, '0')} ${jednostka}`;
}

/** mm → „12,34 m” (w dół do 1 cm). */
export const mmNaMetry = (mm: number): string => tekst(mm, 1000, 'm');

/** mm² → „12,34 m²” (w dół do 0,01 m²). */
export const mm2NaM2 = (mm2: number): string => tekst(mm2, 1_000_000, 'm²');

/** mm³ → „12,34 m³” (w dół do 0,01 m³). */
export const mm3NaM3 = (mm3: number): string => tekst(mm3, 1_000_000_000, 'm³');

/** Sztuki bez miejsc po przecinku: 3 → „3 szt.”. */
export function sztukiNaTekst(sztuki: number): string {
  sprawdz(sztuki);
  return `${sztuki} szt.`;
}

/** Wartość miary w czytelnej postaci (m, m², m³, szt.). */
export function formatujMiare(miara: Miara, wartosc: number): string {
  switch (miara) {
    case 'dlugoscMm':
      return mmNaMetry(wartosc);
    case 'poleMm2':
      return mm2NaM2(wartosc);
    case 'objetoscMm3':
      return mm3NaM3(wartosc);
    case 'sztuki':
      return sztukiNaTekst(wartosc);
  }
}
