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
  /** Szczegół powierzchni (E9-01): 0 — płaskie kolory, 1 — tekstury + PBR, 2 — dodatkowo normalna. */
  szczegol: 0 | 1 | 2;
  /** Renderer (E9-08): WebGPU (z automatyczną rezerwą WebGL2) albo wymuszony WebGL2. */
  renderer: 'webgpu' | 'webgl';
  /** Niebo fizyczne + oświetlenie obrazem z nieba (E9-02); `false` — płaskie tło, bez środowiska. */
  niebo: boolean;
}

export const POZIOMY_JAKOSCI: readonly PoziomJakosci[] = [
  {
    dprMaks: 2,
    rozmiarCieni: 2048,
    rzucaja: 'wszystkie',
    szczegol: 2,
    renderer: 'webgpu',
    niebo: true,
  },
  {
    dprMaks: 1.5,
    rozmiarCieni: 1024,
    rzucaja: 'budynki',
    szczegol: 2,
    renderer: 'webgl',
    niebo: true,
  },
  {
    dprMaks: 1.25,
    rozmiarCieni: 1024,
    rzucaja: 'budynki',
    szczegol: 1,
    renderer: 'webgl',
    niebo: true,
  },
  {
    dprMaks: 1,
    rozmiarCieni: 512,
    rzucaja: 'budynki',
    szczegol: 1,
    renderer: 'webgl',
    niebo: true,
  },
  { dprMaks: 1, rozmiarCieni: null, rzucaja: 'nikt', szczegol: 0, renderer: 'webgl', niebo: false },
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
  /**
   * Blokada powrotu na poziom, z którego zeszliśmy (ms od zejścia): po 1. zejściu 60 s, po 2.
   * — 120 s, po 3. — do końca spaceru. Zapobiega oscylacji (poziom k szybki, k−1 wolny).
   */
  blokadyPowrotuMs: [60_000, 120_000],
} as const;

/** Historia zejść w dół: dla każdego poziomu liczba zejść z niego i czas (ms), do kiedy powrót jest zablokowany. */
export interface HistoriaZejsc {
  readonly zejscia: readonly number[];
  readonly odblokowanieMs: readonly number[];
}

export const PUSTA_HISTORIA: HistoriaZejsc = { zejscia: [], odblokowanieMs: [] };

/** Czas blokady powrotu po `zejscia`-tym zejściu z poziomu (ms); po ostatniej pozycji tabeli — `Infinity`. */
export function blokadaPowrotuMs(zejscia: number): number {
  if (zejscia <= 0) return 0;
  return PROGI_ADAPTACJI.blokadyPowrotuMs[zejscia - 1] ?? Infinity;
}

/** Zapisuje zejście z poziomu `z` w chwili `terazMs`: kolejna blokada powrotu na `z`. */
export function poZejsciu(historia: HistoriaZejsc, z: number, terazMs: number): HistoriaZejsc {
  const zejscia = historia.zejscia.slice();
  const odblokowanie = historia.odblokowanieMs.slice();
  const n = (zejscia[z] ?? 0) + 1;
  zejscia[z] = n;
  odblokowanie[z] = terazMs + blokadaPowrotuMs(n);
  return { zejscia, odblokowanieMs: odblokowanie };
}

/** Czy powrót na poziom `na` jest w chwili `terazMs` zablokowany. */
export function powrotZablokowany(historia: HistoriaZejsc, na: number, terazMs: number): boolean {
  return terazMs < (historia.odblokowanieMs[na] ?? -Infinity);
}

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
 * `start`), gdy są wyraźnie szybkie (p95 < 20 ms) — z histerezą czasu i liczby próbek oraz
 * blokadą powrotu na poziom, z którego zeszliśmy (`historia`, `terazMs`; ADR-025).
 */
export function nastepnyPoziom(wejscie: {
  poziom: number;
  start: number;
  statystyki: StatystykiAdaptacji;
  odOstatniejZmianyMs: number;
  /** Zejścia w dół dotąd (domyślnie brak). */
  historia?: HistoriaZejsc;
  /** Bieżący czas (ms) w tej samej skali co `historia`. */
  terazMs?: number;
}): number {
  const { poziom, start, statystyki: s, odOstatniejZmianyMs: ms } = wejscie;
  const historia = wejscie.historia ?? PUSTA_HISTORIA;
  const teraz = wejscie.terazMs ?? 0;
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
    ms >= P.goraMinCzasMs &&
    !powrotZablokowany(historia, poziom - 1, teraz)
  ) {
    return poziom - 1;
  }
  return poziom;
}
