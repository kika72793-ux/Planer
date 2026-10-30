import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';

/** Opóźnienie doczytania sekcji, gdy użytkownik nic nie robi (po pierwszym rysunku). */
const OPOZNIENIE_MS = 2000;

let wszystkoGotowe = false;

/** Prawda po pierwszej interakcji albo po krótkim czasie od startu — wtedy sekcje się doczytują. */
export function useGotowe(): boolean {
  const [gotowe, ustaw] = useState(wszystkoGotowe);
  useEffect(() => {
    if (gotowe) return;
    const zdarzenia = ['keydown', 'focusin'] as const;
    const koniec = () => {
      wszystkoGotowe = true;
      ustaw(true);
    };
    const t = setTimeout(koniec, OPOZNIENIE_MS);
    zdarzenia.forEach((z) => window.addEventListener(z, koniec, { once: true }));
    return () => {
      clearTimeout(t);
      zdarzenia.forEach((z) => window.removeEventListener(z, koniec));
    };
  }, [gotowe]);
  return gotowe;
}

/** Sekcje panelu doczytywane po pierwszym rysunku (ADR-021: budżet JS startowego). */
export const PanelZgodnosci = lazy(() =>
  import('./PanelZgodnosci').then((m) => ({ default: m.PanelZgodnosci })),
);
export const PanelListyKontrolnej = lazy(() =>
  import('./Procedury').then((m) => ({ default: m.PanelListyKontrolnej })),
);
export const SekcjaProcedury = lazy(() =>
  import('./Procedury').then((m) => ({ default: m.SekcjaProcedury })),
);

/** Opakowanie z czytelnym stanem ładowania. */
export function Doczytywane({ opis, children }: { opis: string; children: ReactNode }) {
  const gotowe = useGotowe();
  const stan = <p className="mb-3 text-sm text-stone-500">Ładowanie: {opis}…</p>;
  return gotowe ? <Suspense fallback={stan}>{children}</Suspense> : stan;
}
