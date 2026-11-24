/**
 * E20-01c — rozpoznawanie gestów dotykowych na rzucie (czysta funkcja, progi w pikselach ekranu).
 * `false` przywraca zachowanie sprzed zadania (bez menu, podwójnego stuknięcia i większych uchwytów).
 */
export const GESTY_ROZSZERZONE = true;

/**
 * Czy gesty rozszerzone są włączone. Tylko w trybie e2e (`--mode e2e`; w buildzie produkcyjnym
 * gałąź jest usuwana) test może je wyłączyć przez `window.__PLANER_GESTY_ROZSZERZONE__ = false`.
 */
export function gestyRozszerzone(): boolean {
  if (import.meta.env.MODE === 'e2e') {
    const podmiana = (window as unknown as { __PLANER_GESTY_ROZSZERZONE__?: unknown })
      .__PLANER_GESTY_ROZSZERZONE__;
    if (typeof podmiana === 'boolean') return podmiana;
  }
  return GESTY_ROZSZERZONE;
}

/** Ruch mniejszy niż tyle px to jeszcze stuknięcie albo przytrzymanie. */
export const PROG_RUCHU_PX = 8;
/** Przytrzymanie bez ruchu co najmniej tyle ms otwiera menu. */
export const CZAS_PRZYTRZYMANIA_MS = 500;
/** Dwa stuknięcia w tym czasie (ms) i odległości (px) to podwójne stuknięcie. */
export const CZAS_PODWOJNEGO_MS = 300;
export const ODLEGLOSC_PODWOJNEGO_PX = 30;
/** Najmniejszy cel dotyku (px ekranu): uchwyt ma promień połowy tej wartości. */
export const CEL_DOTYKU_PX = 44;

/** Ruch (px), od którego stuknięcie staje się przeciągnięciem; dotyk — próg automatu gestów. */
export const progKlikniecia = (typWskaznika: string) =>
  typWskaznika === 'touch' && gestyRozszerzone() ? PROG_RUCHU_PX : 4;
