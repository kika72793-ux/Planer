/**
 * Pomiar klatek (E3-05, ADR-025). Czysty: bez Reacta i Three.js. Próbki to czasy klatek
 * ciągłego ruchu w spacerze (ms) — rysowania na żądanie po przerwie nie liczymy (dodaje je
 * tylko `PetlaSpaceru`).
 */

/** Pojemność bufora: 40 s przy 120 Hz — cały pomiar właściciela także na ekranie 120 Hz (ADR-025). */
export const POJEMNOSC_POMIARU = 4800;
/** Próbki powyżej tego progu (ms) odrzucamy (błąd zegara, karta w tle). */
export const NAJDLUZSZA_KLATKA_MS = 1000;
/**
 * Próbki krótsze niż ten próg (ms) odrzucamy: zegar przeglądarki ma rozdzielczość rzędu µs, więc
 * krótsza „klatka” to błąd pomiaru (i dawałaby nieskończone kl./s).
 */
export const NAJKROTSZA_KLATKA_MS = 0.01;

export interface StatystykiKlatek {
  probki: number;
  /** 1000 / średni czas klatki (ms); `null` bez próbek. */
  klS: number | null;
  /** Mediana czasu klatki (ms), metoda najbliższej rangi; `null` bez próbek. */
  p50: number | null;
  /** 95. percentyl czasu klatki (ms), metoda najbliższej rangi; `null` bez próbek. */
  p95: number | null;
}

/** Percentyl metodą najbliższej rangi z posortowanej rosnąco, niepustej listy: indeks ⌈p · n⌉ − 1. */
function percentyl(posortowane: readonly number[], p: number): number {
  const indeks = Math.min(
    posortowane.length - 1,
    Math.max(0, Math.ceil(p * posortowane.length) - 1),
  );
  return posortowane[indeks] as number;
}

/** Bufor pierścieniowy czasów klatek (ms). */
export class PomiarKlatek {
  private readonly bufor: Float64Array;
  /** Miejsce kolejnej próbki. */
  private glowa = 0;
  private ile = 0;

  constructor(readonly pojemnosc: number = POJEMNOSC_POMIARU) {
    this.bufor = new Float64Array(pojemnosc);
  }

  /** Dodaje czas klatki (ms); wartości ≤ 0, > 1000 ms i nie-liczby są odrzucane. */
  dodaj(ms: number): void {
    if (!Number.isFinite(ms) || ms < NAJKROTSZA_KLATKA_MS || ms > NAJDLUZSZA_KLATKA_MS) return;
    this.bufor[this.glowa] = ms;
    this.glowa = (this.glowa + 1) % this.pojemnosc;
    if (this.ile < this.pojemnosc) this.ile++;
  }

  zeruj(): void {
    this.glowa = 0;
    this.ile = 0;
  }

  get probki(): number {
    return this.ile;
  }

  /** Statystyki ostatnich `okno` próbek (domyślnie wszystkich w buforze). */
  statystyki(okno?: number): StatystykiKlatek {
    const n = Math.min(this.ile, okno === undefined ? this.ile : Math.max(0, Math.floor(okno)));
    if (n === 0) return { probki: 0, klS: null, p50: null, p95: null };
    const wartosci: number[] = [];
    let suma = 0;
    for (let i = 1; i <= n; i++) {
      const v = this.bufor[(this.glowa - i + this.pojemnosc) % this.pojemnosc] as number;
      wartosci.push(v);
      suma += v;
    }
    wartosci.sort((a, b) => a - b);
    return {
      probki: n,
      klS: 1000 / (suma / n),
      p50: percentyl(wartosci, 0.5),
      p95: percentyl(wartosci, 0.95),
    };
  }
}

/** Czy adres (`location.search`) włącza tryb diagnostyczny: parametr `diagnostyka=1`. */
export function czyDiagnostyka(search: string): boolean {
  return new URLSearchParams(search).get('diagnostyka') === '1';
}
