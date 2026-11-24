import { numerPytania, zostaloNajwyzej } from '@/asystent/silnik';
import type { OpisZmian } from '@/asystent/propozycja';
import type { Scenariusz } from '@/asystent/scenariusz';
import type { OpcjeSprawdzenia } from '@/asystent/graf';
import { STAN_KREATORA_POCZATKOWY, type StanKreatora } from './kreatorUi';

/**
 * Stan rozmowy asystenta (E12-01d, ADR-046) — stan widoku: nie projekt i nie `localStorage`. Po zamknięciu
 * panelu znika; wznowienie wylicza krok z projektu (`krokStartowy`). Czysta, bez Reacta.
 */
export interface StanAsystenta {
  /** Bieżący krok scenariusza. */
  readonly krokId: string;
  /** Kroki odwiedzone od początku, z bieżącym na końcu (do numeru pytania i „Wstecz”). */
  readonly sciezka: readonly string[];
  /** Id kroku `wybor` → id wybranej opcji (podgląd i wybór przed „Dalej”). */
  readonly wybory: Readonly<Record<string, string>>;
  /** Odpowiedzi kreatora domu (pytania, budżet). */
  readonly kreator: StanKreatora;
  /** Id wybranego układu (krok `uklad` → `ustawienie`). */
  readonly uklad: string | null;
}

export const stanPoczatkowy = (krokId: string): StanAsystenta => ({
  krokId,
  sciezka: [krokId],
  wybory: {},
  kreator: STAN_KREATORA_POCZATKOWY,
  uklad: null,
});

/** Przejście do następnego kroku (id z `nastepnyKrok`): pytania kreatora zaczynają się od pierwszego. */
export const wDalej = (s: StanAsystenta, id: string): StanAsystenta => ({
  ...s,
  krokId: id,
  sciezka: [...s.sciezka, id],
  kreator: { ...s.kreator, krok: 0 },
});

/** „Wstecz” z kroku: poprzedni krok ścieżki albo `null` na pierwszym. Zmiany projektu nie są cofane. */
export function wstecz(s: StanAsystenta, liczbaPytanKreatora: number): StanAsystenta | null {
  if (s.sciezka.length < 2) return null;
  const sciezka = s.sciezka.slice(0, -1);
  const krokId = sciezka[sciezka.length - 1] as string;
  return {
    ...s,
    krokId,
    sciezka,
    // Powrót do kreatora ląduje na jego ostatnim pytaniu.
    kreator: { ...s.kreator, krok: Math.max(0, liczbaPytanKreatora - 1) },
  };
}

export interface PostepAsystenta {
  /** „Pytanie N”. */
  readonly numer: number;
  /** „zostało najwyżej K”. */
  readonly zostalo: number;
}

/**
 * Numer pytania i ile najwyżej zostało. W kroku kreatora numer rośnie z jego pytaniem (`kreator.krok`).
 * `null` — krok `koniec` albo nieznany.
 */
export function postep(
  scenariusz: Scenariusz,
  s: StanAsystenta,
  opcje: OpcjeSprawdzenia,
  wKreatorze: boolean,
): PostepAsystenta | null {
  const n = numerPytania(scenariusz, s.sciezka, opcje);
  const k = zostaloNajwyzej(scenariusz, s.krokId, opcje);
  if (n === null || k === null) return null;
  const przesuniecie = wKreatorze ? s.kreator.krok : 0;
  return { numer: n + przesuniecie, zostalo: Math.max(0, k - przesuniecie) };
}

export const tekstPostepu = (p: PostepAsystenta): string =>
  p.zostalo === 0
    ? 'Ostatnie pytanie'
    : `Pytanie ${String(p.numer)} — zostało najwyżej ${String(p.zostalo)}`;

const liczba = (n: number, jedna: string, kilka: string, wiele: string): string => {
  const m10 = n % 10;
  const m100 = n % 100;
  const slowo = n === 1 ? jedna : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? kilka : wiele;
  return `${String(n)} ${slowo}`;
};

/** „Co się zmieni” słowami — linie z `OpisZmian` (pusta lista = nic się nie zmieni). */
export function opisZmianTekstem(z: OpisZmian): string[] {
  const linie: string[] = [];
  if (z.dzialka) linie.push('Działka: ustawiona nowa granica.');
  if (z.droga) linie.push('Droga: ustawiony bok przy drodze.');
  if (z.plan) linie.push('Plan miejscowy: ustawiony rodzaj ustaleń (wskaźniki wpiszesz z wypisu).');
  if (z.dodane.length > 0) {
    linie.push(`Dodane obiekty: ${liczba(z.dodane.length, 'obiekt', 'obiekty', 'obiektów')}.`);
  }
  if (z.usuniete.length > 0) {
    linie.push(
      `Usunięte obiekty (przykładowy projekt): ${liczba(z.usuniete.length, 'obiekt', 'obiekty', 'obiektów')}.`,
    );
  }
  if (z.zmienione.length > 0) {
    linie.push(
      `Zmienione obiekty: ${liczba(z.zmienione.length, 'obiekt', 'obiekty', 'obiektów')}.`,
    );
  }
  if (z.inne) linie.push('Zmienią się też inne dane projektu.');
  return linie;
}
