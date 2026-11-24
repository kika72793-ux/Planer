/**
 * Arytmetyka dat kalendarzowych (E16-01c, ADR-041): data ISO `RRRR-MM-DD` ↔ numer dnia
 * (liczba całkowita dni od 1970-01-01, kalendarz gregoriański). Bez `Date` — brak stref
 * czasowych i czasu letniego, wynik taki sam w każdym środowisku.
 */

const WZORZEC = /^(\d{4})-(\d{2})-(\d{2})$/;

export const jestPrzestepny = (rok: number): boolean =>
  (rok % 4 === 0 && rok % 100 !== 0) || rok % 400 === 0;

export function dniWMiesiacu(rok: number, miesiac: number): number {
  if (miesiac === 2) return jestPrzestepny(rok) ? 29 : 28;
  return [4, 6, 9, 11].includes(miesiac) ? 30 : 31;
}

/** Czy tekst jest poprawną datą kalendarzową `RRRR-MM-DD` (np. 2027-02-29 — nie). */
export function poprawnaData(tekst: string): boolean {
  const m = WZORZEC.exec(tekst);
  if (!m) return false;
  const [rok, miesiac, dzien] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return miesiac >= 1 && miesiac <= 12 && dzien >= 1 && dzien <= dniWMiesiacu(rok, miesiac);
}

/** Numer dnia (0 = 1970-01-01); `null` dla niepoprawnej daty. */
export function numerDnia(data: string): number | null {
  if (!poprawnaData(data)) return null;
  const m = WZORZEC.exec(data) as RegExpExecArray;
  const rok = Number(m[1]) - (Number(m[2]) <= 2 ? 1 : 0);
  const miesiac = Number(m[2]);
  const dzien = Number(m[3]);
  const era = Math.floor(rok / 400);
  const rokEry = rok - era * 400;
  const dzienRoku = Math.floor((153 * (miesiac + (miesiac > 2 ? -3 : 9)) + 2) / 5) + dzien - 1;
  const dzienEry = rokEry * 365 + Math.floor(rokEry / 4) - Math.floor(rokEry / 100) + dzienRoku;
  return era * 146097 + dzienEry - 719468;
}

/** Data ISO dla numeru dnia. */
export function dataZNumeru(numer: number): string {
  const z = numer + 719468;
  const era = Math.floor(z / 146097);
  const dzienEry = z - era * 146097;
  const rokEry = Math.floor(
    (dzienEry -
      Math.floor(dzienEry / 1460) +
      Math.floor(dzienEry / 36524) -
      Math.floor(dzienEry / 146096)) /
      365,
  );
  const dzienRoku = dzienEry - (365 * rokEry + Math.floor(rokEry / 4) - Math.floor(rokEry / 100));
  const mp = Math.floor((5 * dzienRoku + 2) / 153);
  const dzien = dzienRoku - Math.floor((153 * mp + 2) / 5) + 1;
  const miesiac = mp < 10 ? mp + 3 : mp - 9;
  const rok = rokEry + era * 400 + (miesiac <= 2 ? 1 : 0);
  const dwie = (n: number) => String(n).padStart(2, '0');
  return `${String(rok).padStart(4, '0')}-${dwie(miesiac)}-${dwie(dzien)}`;
}

/** Data po dodaniu `dni` (może być ujemne); `null` dla niepoprawnej daty wejściowej. */
export function dodajDni(data: string, dni: number): string | null {
  const n = numerDnia(data);
  return n === null ? null : dataZNumeru(n + dni);
}

/** Różnica `b − a` w dniach kalendarzowych; `null`, gdy któraś data jest niepoprawna. */
export function roznicaDni(a: string, b: string): number | null {
  const na = numerDnia(a);
  const nb = numerDnia(b);
  return na === null || nb === null ? null : nb - na;
}

/**
 * Data po dodaniu `n` miesięcy (może być ujemne). Dzień przycinany do końca miesiąca docelowego
 * (2027-01-31 + 1 → 2027-02-28); `null` dla niepoprawnej daty albo roku poza 0001–9999.
 */
export function dodajMiesiace(data: string, n: number): string | null {
  if (!poprawnaData(data) || !Number.isInteger(n)) return null;
  const rok0 = Number(data.slice(0, 4));
  const licznik = Number(data.slice(5, 7)) - 1 + n;
  const rok = rok0 + Math.floor(licznik / 12);
  if (rok < 1 || rok > 9999) return null;
  const miesiac = licznik - Math.floor(licznik / 12) * 12 + 1;
  const dzien = Math.min(Number(data.slice(8, 10)), dniWMiesiacu(rok, miesiac));
  const dwie = (x: number) => String(x).padStart(2, '0');
  return `${String(rok).padStart(4, '0')}-${dwie(miesiac)}-${dwie(dzien)}`;
}
