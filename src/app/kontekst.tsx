import { createContext, useContext, type ReactNode } from 'react';
import { useStore } from 'zustand';
import type { Magazyn, StanMagazynu } from '@/projekt/magazyn';

const KontekstMagazynu = createContext<Magazyn | null>(null);

export function DostawcaMagazynu({ magazyn, children }: { magazyn: Magazyn; children: ReactNode }) {
  return <KontekstMagazynu.Provider value={magazyn}>{children}</KontekstMagazynu.Provider>;
}

export function useMagazyn(): Magazyn {
  const magazyn = useContext(KontekstMagazynu);
  if (!magazyn) throw new Error('useMagazyn poza <DostawcaMagazynu>');
  return magazyn;
}

/** Wybrany fragment stanu projektu; komponent odświeża się tylko przy jego zmianie. */
export function useProjekt<T>(wybor: (stan: StanMagazynu) => T): T {
  return useStore(useMagazyn(), wybor);
}

/**
 * Flagi ustawiane raz przy starcie (`App`), czytane przez kawałki leniwe. Wyłącznik mobilny nie
 * jest importowany z `mobilneFlaga` w kawałkach leniwych: wspólny import wydzieliłby osobny plik
 * w JS startowym (budżet, ADR-035).
 */
export const flagi = { mobilne: false };
