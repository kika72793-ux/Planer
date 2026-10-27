import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Magazyn } from '@/projekt/magazyn';
import type { Projekt } from '@/projekt/schemat';
import { utworzMigawke, zapiszBiezacy } from '@/zapis/autozapis';

export type StatusAutozapisu =
  { stan: 'zapisano'; czas: Date } | { stan: 'oczekuje' } | { stan: 'blad'; komunikat: string };

export interface OpcjeAutozapisu {
  /** Ile ms po ostatniej zmianie zapisać projekt. */
  opoznienie?: number;
  /** Co ile ms tworzyć migawkę „okresowa”, jeśli projekt się zmienił. */
  okresMigawki?: number;
  zegar?: () => Date;
}

export interface Autozapis {
  status: StoreApi<StatusAutozapisu>;
  zatrzymaj: () => void;
}

/**
 * Zapisuje projekt w IndexedDB po każdej zmianie (z opóźnieniem, żeby nie zapisywać
 * w trakcie przeciągania) i okresowo tworzy migawki do przywracania.
 */
export function uruchomAutozapis(magazyn: Magazyn, opcje: OpcjeAutozapisu = {}): Autozapis {
  const { opoznienie = 500, okresMigawki = 10 * 60 * 1000, zegar = () => new Date() } = opcje;
  const status = createStore<StatusAutozapisu>()(() => ({ stan: 'zapisano', czas: zegar() }));
  const naStatus = (s: StatusAutozapisu) => status.setState(s, true);
  let licznik: ReturnType<typeof setTimeout> | undefined;
  let ostatniaMigawka: Projekt = magazyn.getState().historia.projekt;

  const zapisz = async (projekt: Projekt) => {
    const wynik = await zapiszBiezacy(projekt, zegar());
    naStatus(
      wynik.ok ? { stan: 'zapisano', czas: zegar() } : { stan: 'blad', komunikat: wynik.blad },
    );
  };

  const odsubskrybuj = magazyn.subscribe((stan, poprzedni) => {
    if (stan.historia.projekt === poprzedni.historia.projekt) return;
    naStatus({ stan: 'oczekuje' });
    clearTimeout(licznik);
    licznik = setTimeout(() => void zapisz(stan.historia.projekt), opoznienie);
  });

  const migawki = setInterval(() => {
    const projekt = magazyn.getState().historia.projekt;
    if (projekt === ostatniaMigawka) return;
    ostatniaMigawka = projekt;
    void utworzMigawke(projekt, 'okresowa', zegar());
  }, okresMigawki);

  return {
    status,
    zatrzymaj: () => {
      odsubskrybuj();
      clearTimeout(licznik);
      clearInterval(migawki);
    },
  };
}
