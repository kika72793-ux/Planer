import { KATEGORIA, type TypObiektu } from '@/projekt/obiekty';
import type { PomiarKlatek } from './pomiar';

/**
 * Poziomy jakości sceny (E3-05, ADR-025): tabela, dobór startowy i adaptacja po czasach klatek.
 * Czysty: bez Reacta i Three.js.
 */

export interface PoziomJakosci {
  /** Największy DPR bufora; rzeczywisty to min(to, `devicePixelRatio`). */
  dprMaks: number;
  /** Bok mapy cieni (px); `null` — bez cieni. */
  rozmiarCieni: number | null;
  /** Które obiekty rzucają cień: wszystkie modele, tylko budynki i zadaszenia, albo nikt. */
  rzucaja: 'wszystkie' | 'budynki' | 'nikt';
}

export const POZIOMY_JAKOSCI: readonly PoziomJakosci[] = [
  { dprMaks: 2, rozmiarCieni: 2048, rzucaja: 'wszystkie' },
  { dprMaks: 1.5, rozmiarCieni: 1024, rzucaja: 'budynki' },
  { dprMaks: 1.25, rozmiarCieni: 1024, rzucaja: 'budynki' },
  { dprMaks: 1, rozmiarCieni: 512, rzucaja: 'budynki' },
  { dprMaks: 1, rozmiarCieni: null, rzucaja: 'nikt' },
];

export const NAJNIZSZY_POZIOM = POZIOMY_JAKOSCI.length - 1;

export interface ProfilJakosci {
  poziomStartowy: number;
  /** `shadow.radius` światła (miękkość krawędzi PCF). */
  promienCieni: number;
}

/** Profil startowy (ADR-021, ADR-025): telefon (wskaźnik dotykowy) — poziom 1, komputer — 0. */
export function profilJakosci(dotyk: boolean): ProfilJakosci {
  return dotyk ? { poziomStartowy: 1, promienCieni: 1 } : { poziomStartowy: 0, promienCieni: 3 };
}

/** Poziom z zakresu tabeli (numer spoza zakresu albo ułamek → najbliższy dozwolony). */
export function poziomJakosci(numer: number): PoziomJakosci {
  const i = Math.min(NAJNIZSZY_POZIOM, Math.max(0, Math.trunc(numer)));
  return POZIOMY_JAKOSCI[i] as PoziomJakosci;
}

/** DPR bufora na poziomie: min(DPR maks. poziomu, DPR urządzenia); nieprawidłowy DPR urządzenia → 1. */
export function dprPoziomu(numer: number, dprUrzadzenia: number): number {
  const urzadzenia = Number.isFinite(dprUrzadzenia) && dprUrzadzenia > 0 ? dprUrzadzenia : 1;
  return Math.min(poziomJakosci(numer).dprMaks, urzadzenia);
}

/** Czy obiekt tego typu rzuca cień na tym poziomie (telefon: tylko budynki i zadaszenia). */
export function rzucaCien(typ: TypObiektu, numer: number): boolean {
  const { rozmiarCieni, rzucaja } = poziomJakosci(numer);
  if (rozmiarCieni === null || rzucaja === 'nikt') return false;
  if (rzucaja === 'wszystkie') return true;
  const kategoria = KATEGORIA[typ];
  return kategoria === 'budynek' || kategoria === 'zadaszenie';
}

/** Progi adaptacji (ADR-025) — stałe techniczne, nie przepisy. */
export const PROGI_ADAPTACJI = {
  /** W dół: ≥ tylu próbek od ostatniej zmiany… */
  dolMinProbek: 30,
  /** …p95 z ostatnich tylu próbek… */
  dolOknoProbek: 120,
  /** …powyżej tego czasu klatki (ms; 30 kl./s)… */
  dolP95Ms: 1000 / 30,
  /** …i minimum tyle ms od ostatniej zmiany. */
  dolMinCzasMs: 2000,
  /** W górę: ≥ tylu próbek (to samo okno)… */
  goraMinProbek: 180,
  goraOknoProbek: 180,
  /** …p95 poniżej (ms; 50 kl./s)… */
  goraP95Ms: 20,
  goraMinCzasMs: 5000,
} as const;

/** Dane do decyzji o zmianie poziomu: z pomiaru adaptacji (zerowanego po każdej zmianie). */
export interface StatystykiAdaptacji {
  /** Próbki od ostatniej zmiany poziomu. */
  probki: number;
  /** p95 (ms) z ostatnich `dolOknoProbek` próbek; `null` bez próbek. */
  p95Dol: number | null;
  /** p95 (ms) z ostatnich `goraOknoProbek` próbek; `null` bez próbek. */
  p95Gora: number | null;
}

export function statystykiAdaptacji(pomiar: PomiarKlatek): StatystykiAdaptacji {
  return {
    probki: pomiar.probki,
    p95Dol: pomiar.statystyki(PROGI_ADAPTACJI.dolOknoProbek).p95,
    p95Gora: pomiar.statystyki(PROGI_ADAPTACJI.goraOknoProbek).p95,
  };
}

/**
 * Następny poziom: w dół (+1), gdy klatki są wolne (p95 > 33,3 ms), w górę (−1, nie wyżej niż
 * `start`), gdy są wyraźnie szybkie (p95 < 20 ms) — z histerezą czasu i liczby próbek.
 */
export function nastepnyPoziom(wejscie: {
  poziom: number;
  start: number;
  statystyki: StatystykiAdaptacji;
  odOstatniejZmianyMs: number;
}): number {
  const { poziom, start, statystyki: s, odOstatniejZmianyMs: ms } = wejscie;
  const P = PROGI_ADAPTACJI;
  if (
    poziom < NAJNIZSZY_POZIOM &&
    s.probki >= P.dolMinProbek &&
    s.p95Dol !== null &&
    s.p95Dol > P.dolP95Ms &&
    ms >= P.dolMinCzasMs
  ) {
    return poziom + 1;
  }
  if (
    poziom > start &&
    s.probki >= P.goraMinProbek &&
    s.p95Gora !== null &&
    s.p95Gora < P.goraP95Ms &&
    ms >= P.goraMinCzasMs
  ) {
    return poziom - 1;
  }
  return poziom;
}
