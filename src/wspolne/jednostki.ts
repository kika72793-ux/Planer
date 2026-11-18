import { porazka, sukces, type Wynik } from './wynik';

/**
 * Długość w milimetrach — zawsze liczba całkowita (ADR-001). Metry występują tylko
 * w interfejsie i w scenie 3D; w danych projektu nigdy.
 */
export type Mm = number;

/** Kąt w setnych częściach stopnia — zawsze liczba całkowita (ADR-002). 35° = 3500. */
export type SetneStopnia = number;

export const PELNY_KAT: SetneStopnia = 36_000;

/**
 * Największa współrzędna w lokalnym układzie działki: 10 km. Przy takim zakresie iloczyny
 * wektorowe w geometrii są dokładne (ADR-009).
 */
export const MAKS_WSPOLRZEDNA: Mm = 10_000_000;

/** Największa długość, jaką przyjmujemy z klawiatury: 10 km. */
export const MAKS_WPISANA_DLUGOSC: Mm = MAKS_WSPOLRZEDNA;

export type JednostkaDlugosci = 'm' | 'cm' | 'mm';

const MNOZNIK: Record<JednostkaDlugosci, number> = { m: 1000, cm: 10, mm: 1 };
/** Ile cyfr po przecinku daje jeszcze całkowitą liczbę milimetrów. */
const MAKS_CYFR_PO_PRZECINKU: Record<JednostkaDlugosci, number> = { m: 3, cm: 1, mm: 0 };

export function czyMm(x: unknown): x is Mm {
  return typeof x === 'number' && Number.isSafeInteger(x);
}

/** Zaokrąglenie „od zera” bez ujemnego zera: 0,5 → 1, −0,5 → −1. */
function zaokraglij(x: number): number {
  const w = Math.sign(x) * Math.round(Math.abs(x));
  return w === 0 ? 0 : w;
}

/** Metry (np. ze sceny 3D) → milimetry, z zaokrągleniem do 1 mm. */
export function mNaMm(metry: number): Mm {
  if (!Number.isFinite(metry)) throw new RangeError(`Niepoprawna długość: ${metry}`);
  return zaokraglij(metry * 1000);
}

/** Milimetry → metry. Używać tylko na granicy z widokiem (scena 3D, wykresy). */
export function mmNaM(mm: Mm): number {
  return mm / 1000;
}

/** Stopnie → setne stopnia, z zaokrągleniem do 0,01°. */
export function stopnieNaSetne(stopnie: number): SetneStopnia {
  if (!Number.isFinite(stopnie)) throw new RangeError(`Niepoprawny kąt: ${stopnie}`);
  return zaokraglij(stopnie * 100);
}

export function setneNaStopnie(kat: SetneStopnia): number {
  return kat / 100;
}

/** Sprowadza kąt do przedziału [0°, 360°). */
export function normalizujKat(kat: SetneStopnia): SetneStopnia {
  const w = ((kat % PELNY_KAT) + PELNY_KAT) % PELNY_KAT;
  return w === 0 ? 0 : w;
}

/** Liczba całkowita / dzielnik jako tekst dziesiętny z przecinkiem, bez arytmetyki zmiennoprzecinkowej. */
function dziesietnie(calkowita: number, miejsca: number, grupuj = false): string {
  const znak = calkowita < 0 ? '-' : '';
  const cyfry = Math.abs(calkowita)
    .toString()
    .padStart(miejsca + 1, '0');
  const cale = miejsca === 0 ? cyfry : cyfry.slice(0, -miejsca);
  // Spacja nierozdzielająca jak w pl-PL, od 10 000 (E23-03a); 9 999,99 zostaje bez grupowania.
  const zGrupami =
    grupuj && cale.length > 4 ? cale.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0') : cale;
  return miejsca === 0 ? znak + zGrupami : `${znak}${zGrupami},${cyfry.slice(-miejsca)}`;
}

/** Formatuje długość po polsku: 4000 → „4,00 m”, od 10 000 m z NBSP („12 500,00 m”). Zaokrągla do 1 cm (przy 2 miejscach). */
export function formatujM(mm: Mm, miejsca: 0 | 1 | 2 | 3 = 2, grupuj = true): string {
  const dzielnik = 10 ** (3 - miejsca);
  return `${dziesietnie(zaokraglij(mm / dzielnik), miejsca, grupuj)} m`;
}

/**
 * Formatuje długość bez utraty informacji: 4000 → „4,00 m”, 4005 → „4,005 m”.
 * Do pól edycji i wszędzie tam, gdzie zaokrąglenie do 1 cm mogłoby zmienić dane.
 */
export function formatujMDokladnie(mm: Mm): string {
  return formatujM(mm, mm % 10 === 0 ? 2 : 3, false);
}

/**
 * Tolerancja na błędy zmiennoprzecinkowe w wynikach geometrii (np. 4999,999999999999 zamiast
 * 5000 po obrocie o 30°) — tysiące razy mniejsza niż najmniejsza jednostka danych (1 mm).
 */
export const TOLERANCJA_OBLICZEN = 1e-6;

/**
 * Formatuje odległość w dół do 1 cm: 3999,6 mm → „3,99 m” (nie „4,00 m”). Do wyników
 * porównywanych z progami — interfejs nigdy nie pokazuje odległości większej niż prawdziwa
 * (ADR-009). Szum obliczeń (4999,999999999999) nie jest zaokrąglany w dół.
 */
export function formatujMWDol(mm: number): string {
  const cm = Math.floor((mm + TOLERANCJA_OBLICZEN) / 10);
  return `${dziesietnie(cm === 0 ? 0 : cm, 2)} m`;
}

/** Formatuje pole: mm² → „1000,48 m²” (zaokrąglenie do 0,01 m²). */
export function formatujPole(mm2: number): string {
  return `${dziesietnie(zaokraglij(mm2 / 10_000), 2, true)} m²`;
}

/** Formatuje pojemność w litrach jako metry sześcienne: 10000 → „10 m³”, 2500 → „2,5 m³”. */
export function formatujPojemnosc(litry: number): string {
  return `${dziesietnie(litry, 3).replace(/,?0+$/, '')} m³`;
}

/** Formatuje kąt: 3500 → „35°”, 1250 → „12,5°”. */
export function formatujKat(kat: SetneStopnia): string {
  const tekst = dziesietnie(kat, 2).replace(/,?0+$/, '');
  return `${tekst}°`;
}

const WZORZEC_LICZBY = /^([+-])?(\d+)(?:[.,](\d+))?$/;

/** Liczba (spacja dozwolona tylko jako separator tysięcy: „4 000”) i opcjonalna jednostka. */
const WZORZEC_DLUGOSCI = /^([+-]?(?:\d{1,3}(?:\s\d{3})+|\d+)(?:[.,]\d+)?)\s*(mm|cm|m)?$/;

/**
 * Zamienia tekst w liczbę całkowitą w jednostkach `skala` (np. 1000 dla m → mm),
 * operując na cyfrach, nie na liczbach zmiennoprzecinkowych — „4,10” daje dokładnie 4100.
 */
function parsujDziesietna(
  tekst: string,
  skala: number,
  maksCyfr: number,
  opisDokladnosci: string,
): Wynik<number> {
  const dopasowanie = WZORZEC_LICZBY.exec(tekst);
  if (!dopasowanie) return porazka(`„${tekst}” nie jest liczbą`);
  const [, znak, czescCalkowita = '', ulamek = ''] = dopasowanie;
  const ulamekBezZer = ulamek.replace(/0+$/, '');
  if (ulamekBezZer.length > maksCyfr) {
    return porazka(`Za duża dokładność: „${tekst}” — najmniejsza jednostka to ${opisDokladnosci}`);
  }
  const ulamekCalkowity = maksCyfr === 0 ? 0 : Number(ulamekBezZer.padEnd(maksCyfr, '0'));
  const wartosc = Number(czescCalkowita) * skala + ulamekCalkowity * (skala / 10 ** maksCyfr);
  if (!Number.isSafeInteger(wartosc)) return porazka(`Liczba „${tekst}” jest za duża`);
  const wynik = znak === '-' ? -wartosc : wartosc;
  return sukces(wynik === 0 ? 0 : wynik);
}

/**
 * Parsuje długość wpisaną przez użytkownika: „4,00”, „4.00”, „4 m”, „400 cm”, „4000 mm”.
 * Bez jednostki przyjmuje `domyslna` (metry). Odrzuca wartości, które nie są całkowitą
 * liczbą milimetrów, zamiast je po cichu zaokrąglać.
 */
export function parsujDlugosc(tekst: string, domyslna: JednostkaDlugosci = 'm'): Wynik<Mm> {
  const czysty = tekst.trim().toLowerCase();
  if (czysty === '') return porazka('Wpisz długość');
  const dopasowanie = WZORZEC_DLUGOSCI.exec(czysty);
  if (!dopasowanie) return porazka(`„${tekst.trim()}” nie jest długością (np. 4,00 m, 400 cm)`);
  const [, liczba = '', wpisana] = dopasowanie;
  const jednostka = (wpisana as JednostkaDlugosci | undefined) ?? domyslna;
  // „4.000 mm” — kropka może być separatorem tysięcy; nie zgadujemy (wynik różniłby się 1000×).
  if (jednostka === 'mm' && /[.,]/.test(liczba)) {
    return porazka(`W milimetrach wpisz liczbę całkowitą (np. 4000 mm), a nie „${tekst.trim()}”`);
  }
  // „1.200 cm” — podobnie: więcej niż jedna cyfra po przecinku w cm to prawie na pewno tysiące.
  if (jednostka === 'cm' && /[.,]\d{2,}$/.test(liczba)) {
    return porazka(
      `W centymetrach podaj najwyżej jedną cyfrę po przecinku (np. 400,5 cm), a nie „${tekst.trim()}”`,
    );
  }
  const wynik = parsujDziesietna(
    liczba.replace(/\s/g, ''),
    MNOZNIK[jednostka],
    MAKS_CYFR_PO_PRZECINKU[jednostka],
    '1 mm',
  );
  if (!wynik.ok) return wynik;
  if (Math.abs(wynik.wartosc) > MAKS_WPISANA_DLUGOSC) {
    return porazka(`Długość „${tekst.trim()}” przekracza ${formatujM(MAKS_WPISANA_DLUGOSC, 0)}`);
  }
  return wynik;
}

/**
 * Czy tekst wygląda na wyrażenie (E23-09b): operator albo nawias poza wiodącym znakiem liczby.
 * Tu, w starcie; sam parser (`wyrazenia.ts`) doczytuje się dopiero przy wpisaniu wyrażenia.
 */
export const czyWyrazenie = (t: string): boolean => /[*/:()×−]|.[+-]/.test(t.trim());

/** Parsuje kąt w stopniach: „35”, „35,5”, „35,25°”. Dokładność 0,01°. */
export function parsujKat(tekst: string): Wynik<SetneStopnia> {
  const czysty = tekst.trim().replace(/\s*°$/, '');
  if (czysty === '') return porazka('Wpisz kąt');
  return parsujDziesietna(czysty, 100, 2, '0,01°');
}
