import { useEffect, useMemo, useState } from 'react';
import type { OpcjeHarmonogramu } from '@/budowa/harmonogram';
import type { Proces } from '@/budowa/proces';
import type { DanePrzerw, PrzerwaObowiazujaca } from '@/budowa/przerwy';
import type { Projekt } from '@/projekt/schemat';

/**
 * Dane przerw technologicznych dla panelu „Plan budowy” (E22-01c, ADR-051 p. 6): leniwy `import()`
 * pliku `dane/budowa/przerwy.json` i `src/budowa/przerwy.ts` (nic nie wchodzi do JS startowego).
 * Przerwy liczą się do harmonogramu niezależnie od funkcji „Przerwy” — wyłączenie chowa tylko
 * interfejs. W trybie e2e test może podstawić dane przez `window.__PLANER_PRZERWY__ = { dane }`
 * (jak `__PLANER_LISTY__`). Błąd wczytania = brak przerw (harmonogram jak przed etapem).
 */

export interface PrzerwyUi {
  dane: DanePrzerw;
  obowiazujace: (projekt: Projekt) => Map<string, PrzerwaObowiazujaca>;
}

let pamiec: Promise<PrzerwyUi | null> | null = null;

async function zaladuj(proces: Proces): Promise<PrzerwyUi | null> {
  const m = await import('@/budowa/przerwy');
  const podmiana =
    import.meta.env.MODE === 'e2e'
      ? (window as unknown as { __PLANER_PRZERWY__?: { dane?: unknown } }).__PLANER_PRZERWY__?.dane
      : undefined;
  const w = await m.wczytajPrzerwy(
    podmiana === undefined
      ? () => import('@dane/budowa/przerwy.json')
      : () => Promise.resolve(podmiana),
    proces,
  );
  if (!w.ok) return null;
  const dane = w.wartosc;
  return { dane, obowiazujace: (p) => m.przerwyObowiazujace(dane, p) };
}

/** Dane przerw (jedno wczytanie na sesję, jeśli się udało); `null` — brak albo błąd. */
export function wczytajPrzerwyUi(proces: Proces): Promise<PrzerwyUi | null> {
  const p = (pamiec ??= zaladuj(proces));
  void p.then((w) => {
    if (w === null && pamiec === p) pamiec = null;
  });
  return p;
}

/**
 * Wspólne opcje harmonogramu dla widoków (E22-01d): przerwy z karty projektu i danych, ładowane
 * leniwie. Rezerwa pogodowa dochodzi z samego projektu (`weatherReserve`). Do czasu wczytania (albo
 * bez przerw) — `{}`, czyli wynik jak dotąd. Obiekt jest stabilny, dopóki nie zmienią się przerwy.
 */
export function useOpcjeHarmonogramu(
  proces: Proces | null,
  projekt: Projekt,
): Pick<OpcjeHarmonogramu, 'przerwy'> {
  const [ui, ustawUi] = useState<PrzerwyUi | null>(null);
  useEffect(() => {
    if (proces === null) return;
    let zywy = true;
    void wczytajPrzerwyUi(proces).then((w) => {
      if (zywy) ustawUi(w);
    });
    return () => {
      zywy = false;
    };
  }, [proces]);
  return useMemo(() => {
    const przerwy = ui?.obowiazujace(projekt);
    return przerwy !== undefined && przerwy.size > 0 ? { przerwy } : {};
  }, [ui, projekt]);
}
