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
  | { stan: 'konflikt'; komunikat: string }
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
 * Zapisy idą po kolei; znacznik zapisu chroni przed nadpisaniem zmian z innej karty.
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
  /** Znacznik ostatniego wysłanego zapisu (optymistycznie — IndexedDB szereguje transakcje). */
  let znacznik = opcje.znacznik;
  /** Znacznik ostatniego zapisu potwierdzonego przez IndexedDB. */
  let potwierdzony = opcje.znacznik;
  /** Zapisy wysłane, jeszcze niepotwierdzone (mogą zostać przerwane przy zamknięciu strony). */
  const wTrakcie = new Set<string>();
  /** Numeracja wysłanych zapisów i numer, od którego zapis unieważnia wpis awaryjny. */
  let numerZapisu = 0;
  let wpisAwaryjnyOd = Infinity;
  let licznik: ReturnType<typeof setTimeout> | undefined;
  let oczekujacy: Projekt | null = null;
  let ostatniaMigawka: Projekt = magazyn.getState().historia.projekt;

  /** Zapis startuje synchronicznie (ważne przy zamykaniu strony). */
  const zapiszOczekujacy = (nowy = utworzZnacznik(zegar())) => {
    clearTimeout(licznik);
    const projekt = oczekujacy;
    if (!projekt) return;
    oczekujacy = null;
    const czas = zegar();
    const znany = znacznik;
    const numer = numerZapisu++;
    // Poprzedni zapis tej karty mógł się nie udać — wtedy w pamięci jest potwierdzony albo
    // któryś z wysłanych. Tylko zapis spoza tej listy pochodzi z innej karty.
    const znane = [znany, potwierdzony, ...wTrakcie];
    znacznik = nowy;
    wTrakcie.add(nowy);
    void zapiszBiezacy(projekt, znane, czas, undefined, nowy).then((wynik) => {
      wTrakcie.delete(nowy);
      if (!wynik.ok) {
        // Nic nie zapisano — w pamięci został poprzedni zapis.
        if (znacznik === nowy) znacznik = znany;
        status.setState({ stan: 'blad', komunikat: wynik.blad }, true);
        return;
      }
      potwierdzony = nowy;
      // Zapis wysłany po wpisie awaryjnym zawiera co najmniej ten sam stan — wpis jest zbędny.
      if (numer >= wpisAwaryjnyOd) {
        usunAwaryjny(idKarty, pamiec);
        wpisAwaryjnyOd = Infinity;
      }
      if (wynik.wartosc.konflikt) {
        status.setState(
          {
            stan: 'konflikt',
            komunikat: 'w innej karcie zmieniono projekt — tamta wersja jest w historii wersji',
          },
          true,
        );
      } else if (!oczekujacy) {
        status.setState({ stan: 'zapisano', czas: zegar() }, true);
      }
    });
  };

  /**
   * Zamknięcie lub ukrycie strony: przeglądarka może przerwać transakcje IndexedDB, więc gdy
   * cokolwiek nie jest potwierdzone, aktualny projekt trafia synchronicznie do localStorage —
   * z listą zapisów, które mogły zostać w IndexedDB (potwierdzony i wysłane).
   */
  const przyZamknieciu = () => {
    if (!oczekujacy && wTrakcie.size === 0) return;
    const czas = zegar();
    const nowy = utworzZnacznik(czas);
    const projekt = magazyn.getState().historia.projekt;
    if (zapiszAwaryjnie(projekt, [potwierdzony, ...wTrakcie], idKarty, czas, nowy, pamiec)) {
      wpisAwaryjnyOd = numerZapisu;
    }
    zapiszOczekujacy(nowy);
  };

  const odsubskrybuj = magazyn.subscribe((stan, poprzedni) => {
    if (stan.historia.projekt === poprzedni.historia.projekt) return;
    oczekujacy = stan.historia.projekt;
    status.setState({ stan: 'oczekuje' }, true);
    clearTimeout(licznik);
    licznik = setTimeout(() => zapiszOczekujacy(), opoznienie);
  });

  const odepnijZamkniecie = naZamkniecie(przyZamknieciu);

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
