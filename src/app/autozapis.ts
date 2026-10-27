import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Magazyn } from '@/projekt/magazyn';
import type { Projekt } from '@/projekt/schemat';
import {
  pamiecAwaryjna,
  usunAwaryjny,
  utworzMigawke,
  utworzZnacznik,
  zapiszAwaryjnie,
  zapiszBiezacy,
  type PamiecAwaryjna,
} from '@/zapis/autozapis';

export type StatusAutozapisu =
  | { stan: 'zapisano'; czas: Date }
  | { stan: 'oczekuje' }
  | { stan: 'blad'; komunikat: string }
  | { stan: 'wylaczony'; komunikat: string };

export interface OpcjeAutozapisu {
  /** Znacznik zapisu wczytanego na starcie (null — w pamięci nic nie było). */
  znacznik: string | null;
  /** Ile ms po ostatniej zmianie zapisać projekt. */
  opoznienie?: number;
  /** Co ile ms tworzyć migawkę „okresowa”, jeśli projekt się zmienił. */
  okresMigawki?: number;
  zegar?: () => Date;
  /**
   * Podpina `zapisz` pod zamknięcie lub ukrycie strony; zwraca funkcję odpinającą.
   * Domyślnie: `pagehide` na window i `visibilitychange` (ukrycie) na document.
   */
  naZamkniecie?: (zapisz: () => void) => () => void;
  /** Pamięć zapisu awaryjnego (domyślnie localStorage). */
  pamiec?: PamiecAwaryjna;
}

function naZamkniecieStrony(zapisz: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const naUkrycie = () => {
    if (document.visibilityState === 'hidden') zapisz();
  };
  window.addEventListener('pagehide', zapisz);
  document.addEventListener('visibilitychange', naUkrycie);
  return () => {
    window.removeEventListener('pagehide', zapisz);
    document.removeEventListener('visibilitychange', naUkrycie);
  };
}

export interface Autozapis {
  status: StoreApi<StatusAutozapisu>;
  zatrzymaj: () => void;
}

/** Autozapis, który nie działa — gdy nadpisanie pamięci przeglądarki groziłoby utratą danych. */
export function autozapisWylaczony(komunikat: string): Autozapis {
  return {
    status: createStore<StatusAutozapisu>()(() => ({ stan: 'wylaczony', komunikat })),
    zatrzymaj: () => {},
  };
}

/**
 * Zapisuje projekt w IndexedDB po każdej zmianie (z opóźnieniem, żeby nie zapisywać w trakcie
 * przeciągania), natychmiast przy zamykaniu lub ukrywaniu strony, i okresowo tworzy migawki.
 * Zapisy idą po kolei; znacznik ostatniego zapisu chroni przed nadpisaniem zmian z innej karty.
 */
export function uruchomAutozapis(magazyn: Magazyn, opcje: OpcjeAutozapisu): Autozapis {
  const {
    opoznienie = 500,
    okresMigawki = 10 * 60 * 1000,
    zegar = () => new Date(),
    naZamkniecie = naZamkniecieStrony,
    pamiec = pamiecAwaryjna(),
  } = opcje;
  const idKarty = utworzZnacznik().replace(/\W/g, '');
  const status = createStore<StatusAutozapisu>()(() => ({ stan: 'zapisano', czas: zegar() }));
  let znacznik = opcje.znacznik;
  let licznik: ReturnType<typeof setTimeout> | undefined;
  let oczekujacy: Projekt | null = null;
  let ostatniaMigawka: Projekt = magazyn.getState().historia.projekt;

  /**
   * Zapis startuje synchronicznie (ważne przy zamykaniu strony). Kolejność zapisów zapewnia
   * IndexedDB, więc nowy znacznik od razu uznajemy za znany — następny zapis nie potraktuje
   * naszego poprzedniego jako zmiany z innej karty.
   */
  const zapiszOczekujacy = (przyZamknieciu = false) => {
    clearTimeout(licznik);
    const projekt = oczekujacy;
    if (!projekt) return;
    oczekujacy = null;
    const czas = zegar();
    const znany = znacznik;
    const nowy = utworzZnacznik(czas);
    znacznik = nowy;
    // Przy zamykaniu strony transakcja IndexedDB może zostać przerwana — kopia w localStorage.
    if (przyZamknieciu) zapiszAwaryjnie(projekt, znany, idKarty, czas, nowy, pamiec);
    void zapiszBiezacy(projekt, znany, czas, undefined, nowy).then((wynik) => {
      if (!wynik.ok) {
        // Nic nie zapisano — w pamięci został poprzedni zapis.
        if (znacznik === nowy) znacznik = znany;
        status.setState({ stan: 'blad', komunikat: wynik.blad }, true);
        return;
      }
      usunAwaryjny(idKarty, pamiec, nowy);
      if (!oczekujacy) status.setState({ stan: 'zapisano', czas: zegar() }, true);
    });
  };

  const odsubskrybuj = magazyn.subscribe((stan, poprzedni) => {
    if (stan.historia.projekt === poprzedni.historia.projekt) return;
    oczekujacy = stan.historia.projekt;
    status.setState({ stan: 'oczekuje' }, true);
    clearTimeout(licznik);
    licznik = setTimeout(() => zapiszOczekujacy(), opoznienie);
  });

  const odepnijZamkniecie = naZamkniecie(() => zapiszOczekujacy(true));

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
      odepnijZamkniecie();
    },
  };
}
