import type { Magazyn } from '@/projekt/magazyn';
import { ZDARZENIE_PLIKU } from '@/ui/udostepnianie';
import { ROZSZERZENIE } from '@/zapis/plikLekki';

/*
 * Trwałość danych (E23-05, ADR-050) — leniwy kawałek, doczytywany po starcie:
 * (1) `navigator.storage.persist()` raz, po pierwszej zmianie projektu przez użytkownika
 *     (nie po wczytaniu przykładu ani pliku); wynik w localStorage, czyta go „Praca bez sieci”;
 * (2) przypomnienie „Zapisz plik”, gdy są zmiany od ostatniego zapisu pliku i minęło ≥ 7 dni.
 * Wszystko w localStorage z try/catch — brak dostępu (tryb prywatny) to brak przypomnień, nie błąd.
 */

export const KLUCZ_TRWALOSCI = 'planer-dzialki:trwalosc';
export const KLUCZ_ZAPISU_PLIKU = 'planer-dzialki:zapis-pliku';
const DZIEN_MS = 86_400_000;
export const DNI_DO_PRZYPOMNIENIA = 7;

/** `zapis` — czas ostatniego zapisu pliku (albo pierwszej zmiany, gdy pliku nigdy nie zapisano). */
export interface StanZapisu {
  zapis: number;
  zmiany: boolean;
  /** „Przypomnij później”: nie przypominaj przed tym czasem. */
  odlozone?: number;
}

type Pamiec = Pick<Storage, 'getItem' | 'setItem'>;
const lokalna = (): Pamiec | null => {
  try {
    return localStorage;
  } catch {
    return null;
  }
};

export function odczytajStan(pamiec: Pamiec | null = lokalna()): StanZapisu | null {
  try {
    const d: unknown = JSON.parse(pamiec?.getItem(KLUCZ_ZAPISU_PLIKU) ?? 'null');
    const s = d as Partial<StanZapisu> | null;
    if (!s || typeof s.zapis !== 'number' || typeof s.zmiany !== 'boolean') return null;
    return {
      zapis: s.zapis,
      zmiany: s.zmiany,
      ...(typeof s.odlozone === 'number' && { odlozone: s.odlozone }),
    };
  } catch {
    return null;
  }
}

function zapiszStan(stan: StanZapisu, pamiec: Pamiec | null = lokalna()): void {
  try {
    pamiec?.setItem(KLUCZ_ZAPISU_PLIKU, JSON.stringify(stan));
  } catch {
    // Brak miejsca albo localStorage wyłączony — bez przypomnień, praca trwa.
  }
}

/** Liczba dni od zapisu, gdy przypomnienie ma się pokazać; inaczej `null`. */
export function dniDoPrzypomnienia(stan: StanZapisu | null, teraz: number): number | null {
  if (!stan?.zmiany) return null;
  const dni = Math.floor((teraz - stan.zapis) / DZIEN_MS);
  if (dni < DNI_DO_PRZYPOMNIENIA) return null;
  return stan.odlozone !== undefined && teraz < stan.odlozone ? null : dni;
}

export const oznaczZmiane = (teraz: number, pamiec: Pamiec | null = lokalna()): void => {
  const s = odczytajStan(pamiec);
  if (!s) zapiszStan({ zapis: teraz, zmiany: true }, pamiec);
  else if (!s.zmiany) zapiszStan({ ...s, zmiany: true }, pamiec);
};

export const oznaczZapisPliku = (teraz: number, pamiec: Pamiec | null = lokalna()): void =>
  zapiszStan({ zapis: teraz, zmiany: false }, pamiec);

export function odlozPrzypomnienie(teraz: number, pamiec: Pamiec | null = lokalna()): void {
  const s = odczytajStan(pamiec);
  if (s) zapiszStan({ ...s, odlozone: teraz + DNI_DO_PRZYPOMNIENIA * DZIEN_MS }, pamiec);
}

/** Prosi przeglądarkę o trwały magazyn raz (wynik zapamiętany); `null` — API niedostępne. */
export async function zapytajOTrwalosc(): Promise<boolean | null> {
  const pamiec = lokalna();
  try {
    const dawny = pamiec?.getItem(KLUCZ_TRWALOSCI);
    if (dawny === 'tak' || dawny === 'nie') return dawny === 'tak';
    if (typeof navigator.storage?.persist !== 'function') return null;
    const wynik = (await navigator.storage.persist()) === true;
    pamiec?.setItem(KLUCZ_TRWALOSCI, wynik ? 'tak' : 'nie');
    return wynik;
  } catch {
    return null;
  }
}

/** Zapamiętany wynik prośby o trwałość (`null` — jeszcze nie pytano). */
export function odczytajTrwalosc(): boolean | null {
  try {
    const w = lokalna()?.getItem(KLUCZ_TRWALOSCI);
    return w === 'tak' ? true : w === 'nie' ? false : null;
  } catch {
    return null;
  }
}

/** Safari w karcie przeglądarki (nie zainstalowana aplikacja): usuwa dane stron nieodwiedzanych 7 dni. */
function safariBezInstalacji(): boolean {
  const ua = navigator.userAgent;
  const safari = /safari/i.test(ua) && !/chrome|chromium|crios|fxios|android/i.test(ua);
  const zainstalowana =
    matchMedia('(display-mode: standalone)').matches ||
    (navigator as { standalone?: boolean }).standalone === true;
  return safari && !zainstalowana;
}

/**
 * Podpina trwałość pod magazyn: pierwsza zmiana → prośba o trwałość i znacznik zmian, zapis pliku
 * → zerowanie przypomnienia. Zwraca funkcję odpinającą.
 */
export function start(
  magazyn: Magazyn,
  zegar: () => number = Date.now,
  juzZmieniono = false,
): () => void {
  let zamknij: (() => void) | null = null;
  const sprawdz = async () => {
    const dni = dniDoPrzypomnienia(odczytajStan(), zegar());
    if (dni === null || zamknij) return;
    const { pokazPrzypomnienie } = await import('./PrzypomnienieZapisu');
    if (zamknij) return;
    zamknij = pokazPrzypomnienie({
      dni,
      ostrzezenieSafari: safariBezInstalacji() && odczytajTrwalosc() !== true,
      projekt: () => magazyn.getState().historia.projekt,
      naPozniej: () => {
        odlozPrzypomnienie(zegar());
        ukryj();
      },
      naKoniec: ukryj,
    });
  };
  const ukryj = () => {
    zamknij?.();
    zamknij = null;
  };
  let zmieniono = false;
  /** Czy zmiany po ostatnim zapisie pliku są już zapisane w `localStorage`. */
  let znacznikZmian = false;
  // Prośba o trwałość raz na sesję; znacznik zmian po każdym zapisie pliku od nowa.
  const naZmiane = () => {
    if (!zmieniono) {
      zmieniono = true;
      void zapytajOTrwalosc();
    }
    if (znacznikZmian) return;
    znacznikZmian = true;
    oznaczZmiane(zegar());
    void sprawdz();
  };
  const odpiecieMagazynu = magazyn.subscribe((s, p) => {
    // Zmiana projektu bez nowego numeru wczytania = operacja użytkownika (także Cofnij).
    if (s.historia.projekt === p.historia.projekt || s.numerWczytania !== p.numerWczytania) return;
    naZmiane();
  });
  const naPlik = (e: Event) => {
    if (!String((e as CustomEvent).detail).endsWith(ROZSZERZENIE)) return;
    oznaczZapisPliku(zegar());
    znacznikZmian = false;
  };
  window.addEventListener(ZDARZENIE_PLIKU, naPlik);
  // Zmiana, która zdarzyła się, zanim kawałek się doczytał (`main.tsx`, E21-00).
  if (juzZmieniono) naZmiane();
  else void sprawdz();
  return () => {
    odpiecieMagazynu();
    window.removeEventListener(ZDARZENIE_PLIKU, naPlik);
    ukryj();
  };
}
