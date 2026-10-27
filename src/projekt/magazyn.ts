import { createStore, type StoreApi } from 'zustand/vanilla';
import type { BladOperacji } from './operacje';
import { cofnij, nowaHistoria, ponow, wykonaj, type StanHistorii } from './historia';
import type { Projekt } from './schemat';

export interface StanMagazynu {
  historia: StanHistorii;
  /** Błąd ostatniej odrzuconej operacji — do pokazania w interfejsie. */
  ostatniBlad: BladOperacji | null;
  /** Zwiększa się przy każdym wczytaniu innego projektu (np. widok dopasowuje się na nowo). */
  numerWczytania: number;
  /** Wykonuje operację; zwraca `true`, gdy się udała. */
  wykonaj: (operacja: unknown) => boolean;
  cofnij: () => void;
  ponow: () => void;
  /** Podmienia projekt (np. po wczytaniu pliku) i czyści historię cofania. */
  wczytaj: (projekt: Projekt) => void;
}

export type Magazyn = StoreApi<StanMagazynu>;

/**
 * Magazyn stanu projektu (zustand/vanilla, bez Reacta). Widoki tylko czytają `historia.projekt`
 * i wysyłają operacje — nigdy nie zmieniają projektu bezpośrednio (ADR-005).
 */
export function utworzMagazyn(projekt: Projekt, zegar: () => Date = () => new Date()): Magazyn {
  return createStore<StanMagazynu>()((set, get) => ({
    historia: nowaHistoria(projekt),
    ostatniBlad: null,
    numerWczytania: 0,
    wykonaj: (operacja) => {
      const wynik = wykonaj(get().historia, operacja, zegar());
      if (!wynik.ok) {
        set({ ostatniBlad: wynik.blad });
        return false;
      }
      set({ historia: wynik.wartosc, ostatniBlad: null });
      return true;
    },
    cofnij: () => set({ historia: cofnij(get().historia), ostatniBlad: null }),
    ponow: () => set({ historia: ponow(get().historia), ostatniBlad: null }),
    wczytaj: (nowy) =>
      set({
        historia: nowaHistoria(nowy),
        ostatniBlad: null,
        numerWczytania: get().numerWczytania + 1,
      }),
  }));
}
