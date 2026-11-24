import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import {
  LIMIT_BAJTOW_MALY,
  type BladMagazynu,
  type MagazynGis,
  type MetaWpisu,
  type PamiecGis,
  type WpisGis,
} from '@/gis/pamiec';

/**
 * Magazyn danych geoportalu w IndexedDB (E11-02c, ADR-045): osobna baza `planer-gis`, magazyn
 * `wpisy` (klucz tekstowy; wartość = wpis z danymi) i `meta` (tylko opis wpisu — spis i LRU nie
 * czytają danych kafli). Zapisy obu magazynów w jednej transakcji. Nie rzuca wyjątków: brak
 * IndexedDB, tryb prywatny i błędy dają wynik pusty albo `Wynik` z błędem (`kwota` dla
 * `QuotaExceededError`, w pozostałych przypadkach `blad`).
 */

const NAZWA_BAZY = 'planer-gis';
const WPISY = 'wpisy';
const META = 'meta';

const jakWynik = <T>(zadanie: IDBRequest<T>): Promise<T> =>
  new Promise((ok, blad) => {
    zadanie.onsuccess = () => ok(zadanie.result);
    zadanie.onerror = () => blad(zadanie.error ?? new Error('Błąd IndexedDB'));
  });

const koniecTransakcji = (t: IDBTransaction): Promise<void> =>
  new Promise((ok, blad) => {
    t.oncomplete = () => ok();
    t.onerror = () => blad(t.error ?? new Error('Błąd IndexedDB'));
    t.onabort = () => blad(t.error ?? new Error('Przerwana transakcja IndexedDB'));
  });

const czyKwota = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'QuotaExceededError';

/** `poZamknieciu` — połączenie zamknięte na `versionchange` (np. „Usuń wszystkie dane”); następna operacja otworzy nowe. */
function otworzBaze(fabryka: IDBFactory, poZamknieciu: () => void): Promise<IDBDatabase> {
  return new Promise((ok, blad) => {
    const zadanie = fabryka.open(NAZWA_BAZY, 1);
    zadanie.onupgradeneeded = () => {
      const baza = zadanie.result;
      if (!baza.objectStoreNames.contains(WPISY)) baza.createObjectStore(WPISY);
      if (!baza.objectStoreNames.contains(META)) baza.createObjectStore(META);
    };
    zadanie.onsuccess = () => {
      const b = zadanie.result;
      b.onversionchange = () => {
        b.close();
        poZamknieciu();
      };
      b.onclose = poZamknieciu;
      ok(b);
    };
    zadanie.onerror = () => blad(zadanie.error ?? new Error('Nie można otworzyć bazy'));
    zadanie.onblocked = () => blad(new Error('Baza zablokowana'));
  });
}

const mniejszeMeta = (w: WpisGis): MetaWpisu => ({
  klucz: w.klucz,
  rodzaj: w.rodzaj,
  rozmiar: w.rozmiar,
  pobrano: w.pobrano,
  uzyto: w.uzyto,
});

/** Magazyn IndexedDB; `fabryka` — wstrzykiwana (testy: fake-indexeddb), domyślnie `indexedDB`. */
export function utworzMagazynIndexedDb(
  fabryka: IDBFactory | null = typeof indexedDB === 'undefined' ? null : indexedDB,
): MagazynGis {
  let baza: Promise<IDBDatabase> | undefined;
  const polaczenie = (): Promise<IDBDatabase> => {
    if (!fabryka) return Promise.reject(new Error('Brak IndexedDB'));
    const zamkniecie = () => {
      baza = undefined;
    };
    baza ??= otworzBaze(fabryka, zamkniecie).catch((e: unknown) => {
      baza = undefined; // następna próba otworzy bazę od nowa
      throw e;
    });
    return baza;
  };

  return {
    async pobierz(klucz) {
      try {
        const b = await polaczenie();
        const w = await jakWynik(b.transaction(WPISY, 'readonly').objectStore(WPISY).get(klucz));
        return w === undefined ? undefined : (w as WpisGis);
      } catch {
        return undefined;
      }
    },

    async zapisz(wpis): Promise<Wynik<true, BladMagazynu>> {
      try {
        const b = await polaczenie();
        const t = b.transaction([WPISY, META], 'readwrite');
        t.objectStore(WPISY).put(wpis, wpis.klucz);
        t.objectStore(META).put(mniejszeMeta(wpis), wpis.klucz);
        await koniecTransakcji(t);
        return sukces(true as const);
      } catch (e) {
        return porazka(czyKwota(e) ? 'kwota' : 'blad');
      }
    },

    async dotknij(klucz, uzyto) {
      try {
        const b = await polaczenie();
        const t = b.transaction(META, 'readwrite');
        const sklep = t.objectStore(META);
        const meta = (await jakWynik(sklep.get(klucz))) as MetaWpisu | undefined;
        if (meta !== undefined) sklep.put({ ...meta, uzyto }, klucz);
        await koniecTransakcji(t);
      } catch {
        /* nie odświeżono — LRU zadziała na starszej dacie, dane bez zmian */
      }
    },

    async spis() {
      try {
        const b = await polaczenie();
        const wszystkie = await jakWynik(
          b.transaction(META, 'readonly').objectStore(META).getAll(),
        );
        return wszystkie as MetaWpisu[];
      } catch {
        return [];
      }
    },

    async usun(klucze) {
      if (klucze.length === 0) return;
      try {
        const b = await polaczenie();
        const t = b.transaction([WPISY, META], 'readwrite');
        for (const k of klucze) {
          t.objectStore(WPISY).delete(k);
          t.objectStore(META).delete(k);
        }
        await koniecTransakcji(t);
      } catch {
        /* nie usunięto — pamięć zostaje większa, nie psuje to działania */
      }
    },

    async wyczysc() {
      try {
        const b = await polaczenie();
        const t = b.transaction([WPISY, META], 'readwrite');
        t.objectStore(WPISY).clear();
        t.objectStore(META).clear();
        await koniecTransakcji(t);
      } catch {
        /* jak wyżej */
      }
    },
  };
}

/** Łączna zajętość pamięci (bajty według pobierającego) i liczba wpisów. */
export async function zajetoscMagazynu(
  magazyn: MagazynGis,
): Promise<{ bajty: number; wpisy: number }> {
  const spis = await magazyn.spis();
  return { bajty: spis.reduce((s, w) => s + w.rozmiar, 0), wpisy: spis.length };
}

/** Przy mało wolnego miejsca w przeglądarce (< 100 MB) limit pamięci spada do 10 MB (ADR-045). */
export async function dostosujLimit(
  pamiec: PamiecGis,
  nawigator: Pick<Navigator, 'storage'> | undefined = typeof navigator === 'undefined'
    ? undefined
    : navigator,
): Promise<void> {
  try {
    const e = await nawigator?.storage?.estimate?.();
    if (e?.quota !== undefined && e.usage !== undefined && e.quota - e.usage < 100 * 1024 * 1024) {
      pamiec.ustawLimit(LIMIT_BAJTOW_MALY);
    }
  } catch {
    /* brak oszacowania — limit domyślny */
  }
}
