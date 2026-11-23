import type { Przegroda } from '@/projekt/schemat';
import { czyWyrazenie, parsujDlugosc } from '@/wspolne/jednostki';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';

/**
 * Pomocnicze panelu „Energia” (E22-06c, ADR-051 p. 10): zamiana zapisu użytkownika (W/(m·K),
 * m²·K/W, W/(m²·K), mm) na liczby całkowite projektu (mW/(m·K), 10⁻⁴ m²·K/W, mW/(m²·K), mm)
 * i z powrotem. Dane projektu zostają całkowite — przecinek jest tylko w interfejsie.
 */

type Rodzaj = Przegroda['kind'];

export const NAZWY_RODZAJOW: Readonly<Record<Rodzaj, string>> = {
  wall: 'Ściana zewnętrzna',
  roof: 'Dach',
  'floor-ground': 'Podłoga na gruncie',
  'ceiling-unheated': 'Strop pod nieogrzewanym',
  window: 'Okno',
  door: 'Drzwi',
};
export const RODZAJE = Object.keys(NAZWY_RODZAJOW) as Rodzaj[];

/** Okno i drzwi mają U z karty producenta, pozostałe — warstwy (schemat 19). */
export const jestOtworem = (k: Rodzaj): boolean => k === 'window' || k === 'door';

const LICZBA = /^(\d+)(?:[.,](\d+))?$/;
const MIEJSCA = ['bez miejsc po przecinku', 'jedno miejsce', 'dwa miejsca', 'trzy miejsca'];

/** Liczba dodatnia z `miejsca` cyframi po przecinku jako liczba całkowita w jednostce 10⁻ⁿ. */
function dziesietna(
  tekst: string,
  miejsca: number,
  etykieta: string,
  min: number,
  max: number,
  zakres: string,
): Wynik<number> {
  const t = tekst.trim();
  if (t === '') return porazka(`${etykieta}: wpisz liczbę.`);
  const m = LICZBA.exec(t);
  if (!m) return porazka(`${etykieta}: „${t}” nie jest liczbą dodatnią (np. 0,04).`);
  const ulamek = (m[2] ?? '').replace(/0+$/, '');
  if (ulamek.length > miejsca) {
    return porazka(`${etykieta}: najwyżej ${MIEJSCA[miejsca] ?? ''} po przecinku.`);
  }
  const n = Number(m[1]) * 10 ** miejsca + Number(ulamek.padEnd(miejsca, '0'));
  if (!Number.isSafeInteger(n) || n < min || n > max) {
    return porazka(`${etykieta}: wartość spoza zakresu (${zakres}).`);
  }
  return sukces(n);
}

/** λ w W/(m·K), do trzech miejsc → mW/(m·K) 1…5000. */
export const parsujLambde = (t: string): Wynik<number> =>
  dziesietna(t, 3, 'λ', 1, 5000, '0,001–5 W/(m·K)');

/** Opór przejmowania (Rsi + Rse) w m²·K/W, do czterech miejsc → 10⁻⁴ m²·K/W, 1…100 000. */
export const parsujRs = (t: string): Wynik<number> =>
  dziesietna(t, 4, 'Opór przejmowania', 1, 100_000, '0,0001–10 m²·K/W');

/** U z karty w W/(m²·K), do trzech miejsc → mW/(m²·K) 1…10 000. */
export const parsujUKarty = (t: string): Wynik<number> =>
  dziesietna(t, 3, 'U', 1, 10_000, '0,001–10 W/(m²·K)');

const GRUBOSC = 'Grubość: od 1 do 2000 mm.';
const wZakresie = (w: Wynik<number>): Wynik<number> =>
  w.ok && (w.wartosc < 1 || w.wartosc > 2000) ? porazka(GRUBOSC) : w;

/**
 * Grubość warstwy w mm (1…2000): „150”, „15 cm”, „0,15 m” i wyrażenia („10+5”, ADR-050 p. 8;
 * parser wyrażeń doczytywany dopiero przy wpisaniu wyrażenia). Bez jednostki — milimetry.
 */
export function parsujGrubosc(t: string): Wynik<number> | Promise<Wynik<number>> {
  if (!czyWyrazenie(t)) return wZakresie(parsujDlugosc(t, 'mm'));
  return import('@/wspolne/wyrazenia').then((m) =>
    wZakresie(m.liczDlugosc(t, 2000, '2000 mm', 'mm')),
  );
}

/** Liczba całkowita w jednostce 10⁻ⁿ jako tekst z przecinkiem; co najmniej `min` miejsc. */
function zapis(n: number, miejsca: number, min: number): string {
  const skala = 10 ** miejsca;
  const calosci = Math.floor(n / skala);
  let ulamek = String(n % skala).padStart(miejsca, '0');
  while (ulamek.length > min && ulamek.endsWith('0')) ulamek = ulamek.slice(0, -1);
  return ulamek === '' ? String(calosci) : `${calosci},${ulamek}`;
}

/** mW/(m·K) → „0,040” (W/(m·K), trzy miejsca). */
export const zapiszLambde = (mw: number): string => zapis(mw, 3, 3);
/** mW/(m²·K) → „0,246” (W/(m²·K), trzy miejsca: bez utraty — granica 0,150 i U 0,151 się różnią). */
export const zapiszU = (mw: number): string => zapis(mw, 3, 3);
/** 10⁻⁴ m²·K/W → „0,13” (co najmniej dwa miejsca). */
export const zapiszRs = (dt: number): string => zapis(dt, 4, 2);

/** Najmniejszy wolny identyfikator `przegroda-N` (schemat: małe litery, cyfry, myślniki). */
export function noweIdPrzegrody(istniejace: readonly string[]): string {
  const zajete = new Set(istniejace);
  let n = 1;
  while (zajete.has(`przegroda-${n}`)) n += 1;
  return `przegroda-${n}`;
}

/** Adres źródła: pusty = brak; inaczej tylko https bez spacji (jak schemat). */
export function sprawdzZrodlo(adres: string): Wynik<string | undefined> {
  const a = adres.trim();
  if (a === '') return sukces(undefined);
  if (!/^https:\/\/[^\s\p{Cc}]+$/u.test(a) || a.length > 500) {
    return porazka('Adres źródła musi zaczynać się od https:// i mieć najwyżej 500 znaków.');
  }
  return sukces(a);
}
