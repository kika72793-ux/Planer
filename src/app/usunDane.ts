/**
 * „Usuń wszystkie dane z tej przeglądarki” (E23-10a, ADR-050 p. 10). Moduł leniwy (okno w pomocy).
 *
 * Usuwa: bazy IndexedDB aplikacji (projekt z migawkami `migawka:*`/`migawki`, zdjęcia, podkłady,
 * dane geoportalu), klucze `localStorage` z prefiksem `planer-` (preferencje, kopie awaryjne),
 * pamięć podręczną `caches` aplikacji (`planer-*`) i rejestrację service workera. Wynik — liczby
 * usuniętych rzeczy i lista błędów; nic nie rzuca wyjątku (brak IndexedDB, tryb prywatny).
 */

/** Nazwy baz IndexedDB aplikacji; test zgodności pilnuje, że to wszystkie miejsca ich otwierania. */
export const BAZY_APLIKACJI: readonly string[] = [
  'planer-dzialki',
  'planer-dzialki-podklady',
  'planer-dzialki-zdjecia',
  'planer-gis',
];

/** Prefiks kluczy `localStorage` i nazw `caches` aplikacji. */
export const PREFIKS = 'planer-';

/** Czas oczekiwania na zamknięcie baz otwartych w tej karcie (potem kończy się przy przeładowaniu). */
const CZAS_BLOKADY_MS = 1500;

export interface WynikUsuniecia {
  bazy: string[];
  klucze: number;
  pamieci: number;
  rejestracje: number;
  bledy: string[];
  /** Bazy opróżnione, ale jeszcze nie usunięte (połączenie innej karty albo tej karty blokuje `deleteDatabase`). */
  oczekujace: string[];
}

const jakTekst = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Opróżnia wszystkie magazyny bazy (dane znikają, nawet gdy otwarte połączenie blokuje usunięcie bazy). */
function oproznij(fabryka: IDBFactory, nazwa: string): Promise<void> {
  return new Promise((ok, blad) => {
    const zadanie = fabryka.open(nazwa);
    let nowa = false;
    zadanie.onerror = () =>
      nowa ? ok() : blad(zadanie.error ?? new Error(`Nie udało się otworzyć ${nazwa}`));
    // Baza nie istniała (otwarcie ją tworzy) — przerywamy tworzenie, nie ma czego czyścić.
    zadanie.onupgradeneeded = () => {
      nowa = true;
      zadanie.transaction?.abort();
    };
    zadanie.onsuccess = () => {
      const baza = zadanie.result;
      const magazyny = [...baza.objectStoreNames];
      if (magazyny.length === 0) {
        baza.close();
        return ok();
      }
      const t = baza.transaction(magazyny, 'readwrite');
      for (const m of magazyny) t.objectStore(m).clear();
      t.oncomplete = () => (baza.close(), ok());
      t.onerror = t.onabort = () => (baza.close(), blad(t.error ?? new Error('Przerwano')));
    };
  });
}

/**
 * Usuwa bazę; `true` dopiero po `onsuccess`. Otwarte połączenia (inna karta, autozapis) nie zamykają się
 * na `versionchange`, więc usunięcie bywa wstrzymane — po `czekajMs` zwraca `false` (żądanie nadal
 * czeka; dane są już opróżnione, a baza zniknie po zamknięciu połączeń).
 */
function usunBaze(fabryka: IDBFactory, nazwa: string, czekajMs: number): Promise<boolean> {
  return new Promise((ok, blad) => {
    const zadanie = fabryka.deleteDatabase(nazwa);
    const zegar = setTimeout(() => ok(false), czekajMs);
    zadanie.onsuccess = () => (clearTimeout(zegar), ok(true));
    zadanie.onerror = () => (clearTimeout(zegar), blad(zadanie.error ?? new Error('Błąd')));
  });
}

export interface Zaleznosci {
  idb?: IDBFactory | undefined;
  magazyn?: Storage | undefined;
  pamieci?: CacheStorage | undefined;
  sw?: ServiceWorkerContainer | undefined;
  czekajMs?: number;
}

/** Usuwa wszystkie dane aplikacji z tej przeglądarki (kolejność: IndexedDB, localStorage, caches, SW). */
export async function usunWszystkieDane(zal: Zaleznosci = {}): Promise<WynikUsuniecia> {
  // `undefined` podane jawnie oznacza „brak” (test); pominięte pole — środowisko przeglądarki.
  const idb = 'idb' in zal ? zal.idb : typeof indexedDB === 'undefined' ? undefined : indexedDB;
  const magazyn =
    'magazyn' in zal ? zal.magazyn : typeof localStorage === 'undefined' ? undefined : localStorage;
  const pamieci =
    'pamieci' in zal ? zal.pamieci : typeof caches === 'undefined' ? undefined : caches;
  const sw =
    'sw' in zal
      ? zal.sw
      : typeof navigator !== 'undefined' && 'serviceWorker' in navigator
        ? navigator.serviceWorker
        : undefined;
  const wynik: WynikUsuniecia = {
    bazy: [],
    klucze: 0,
    pamieci: 0,
    rejestracje: 0,
    bledy: [],
    oczekujace: [],
  };
  const zapisz = (co: string, e: unknown) => wynik.bledy.push(`${co}: ${jakTekst(e)}`);

  if (idb) {
    const nazwy = new Set(BAZY_APLIKACJI);
    try {
      for (const b of (await idb.databases?.()) ?? []) {
        if (b.name?.startsWith(PREFIKS)) nazwy.add(b.name);
      }
    } catch (e) {
      zapisz('lista baz', e);
    }
    for (const nazwa of nazwy) {
      try {
        await oproznij(idb, nazwa);
        const usunieta = await usunBaze(idb, nazwa, zal.czekajMs ?? CZAS_BLOKADY_MS);
        wynik.bazy.push(nazwa);
        if (!usunieta) wynik.oczekujace.push(nazwa);
      } catch (e) {
        zapisz(nazwa, e);
      }
    }
  }

  if (magazyn) {
    try {
      const klucze: string[] = [];
      for (let i = 0; i < magazyn.length; i++) {
        const k = magazyn.key(i);
        if (k?.startsWith(PREFIKS)) klucze.push(k);
      }
      for (const k of klucze) magazyn.removeItem(k);
      wynik.klucze = klucze.length;
    } catch (e) {
      zapisz('localStorage', e);
    }
  }

  if (pamieci) {
    try {
      for (const n of await pamieci.keys()) {
        if (n.startsWith(PREFIKS) && (await pamieci.delete(n))) wynik.pamieci++;
      }
    } catch (e) {
      zapisz('caches', e);
    }
  }

  if (sw) {
    try {
      for (const r of await sw.getRegistrations()) {
        if (await r.unregister()) wynik.rejestracje++;
      }
    } catch (e) {
      zapisz('service worker', e);
    }
  }
  return wynik;
}
