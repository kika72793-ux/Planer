/**
 * Czysta logika rozdzielacza widoków (ADR-026): udział lewego widoku w procentach,
 * liczba całkowita 20…80. Bez Reacta i bez DOM.
 */

export const PODZIAL_MIN = 20;
export const PODZIAL_MAX = 80;
export const PODZIAL_DOMYSLNY = 50;
export const KROK_PODZIALU = 5;
/** Szerokość pola chwytu rozdzielacza (px); linia widoczna ma 1 px. */
export const SZEROKOSC_CHWYTU = 12;

/** Przycina do 20…80 i zaokrągla do całości; wartość nieskończona lub NaN → domyślna. */
export function przytnijPodzial(p: number): number {
  if (!Number.isFinite(p)) return PODZIAL_DOMYSLNY;
  return Math.min(PODZIAL_MAX, Math.max(PODZIAL_MIN, Math.round(p)));
}

/** Czy wartość jest dopuszczalnym podziałem (całkowita, 20…80). */
export function czyPodzial(p: unknown): p is number {
  return Number.isInteger(p) && (p as number) >= PODZIAL_MIN && (p as number) <= PODZIAL_MAX;
}

/**
 * Procent z położenia wskaźnika: `(x − lewa) / (prawa − lewa) · 100`, zaokrąglony do całości
 * i przycięty do 20…80. Zdegenerowany zakres (prawa ≤ lewa) → bez zmiany względem 50.
 */
export function procentZPolozenia(x: number, lewa: number, prawa: number): number {
  if (!(prawa > lewa)) return PODZIAL_DOMYSLNY;
  return przytnijPodzial(((x - lewa) / (prawa - lewa)) * 100);
}

/**
 * Nowa wartość po klawiszu; `null` — klawisz nie dotyczy rozdzielacza (zdarzenie zostaje).
 * Strzałki: krok 5 do najbliższej wielokrotności 5 w danym kierunku.
 */
export function procentZKlawisza(klawisz: string, p: number): number | null {
  switch (klawisz) {
    case 'ArrowLeft':
    case 'ArrowDown':
      return przytnijPodzial((Math.ceil(p / KROK_PODZIALU) - 1) * KROK_PODZIALU);
    case 'ArrowRight':
    case 'ArrowUp':
      return przytnijPodzial((Math.floor(p / KROK_PODZIALU) + 1) * KROK_PODZIALU);
    case 'Home':
      return PODZIAL_MIN;
    case 'End':
      return PODZIAL_MAX;
    case 'Enter':
      return PODZIAL_DOMYSLNY;
    default:
      return null;
  }
}
