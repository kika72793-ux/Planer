/**
 * Analityka bez śledzenia (E5-05, ADR-037): wysyła samo „co się stało” (rodzaj zdarzenia) na
 * /api/zdarzenie — bez identyfikatorów, ciasteczek i pamięci lokalnej. Błędy są ciche.
 * Aktywna tylko w buildzie produkcyjnym; w dev i e2e wyłączona, chyba że test ustawi
 * `window.__PLANER_ANALITYKA__ = true` (tylko w trybie e2e).
 */
export type RodzajZdarzenia = 'projekt-nowy' | 'import-uldk' | 'eksport-pdf';

export function analitykaAktywna(): boolean {
  if (import.meta.env.MODE === 'e2e') {
    return (window as unknown as { __PLANER_ANALITYKA__?: unknown }).__PLANER_ANALITYKA__ === true;
  }
  return import.meta.env.PROD;
}

export function wyslijZdarzenie(
  rodzaj: RodzajZdarzenia,
  aktywne: boolean = analitykaAktywna(),
  pobierz: typeof fetch = (...a) => fetch(...a),
): void {
  if (!aktywne) return;
  try {
    void pobierz('/api/zdarzenie', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rodzaj }),
      keepalive: true,
      credentials: 'omit',
    }).catch(() => undefined);
  } catch {
    // Analityka nigdy nie psuje działania aplikacji.
  }
}
