import type { UseStore } from 'idb-keyval';

/**
 * Magazyn IndexedDB zgodny z `UseStore` idb-keyval, ale zamykający połączenie na `versionchange`.
 * Domyślny `createStore` trzyma połączenie do końca życia strony, przez co `deleteDatabase`
 * („Usuń wszystkie dane”) czekało do przeładowania. Po zamknięciu kolejna operacja otwiera
 * nowe połączenie (po usunięciu bazy — odtwarza pustą bazę), więc nic nie zostaje uszkodzone.
 */
export function utworzMagazynZamykany(
  nazwaBazy: string,
  nazwaMagazynu: string,
  fabryka: IDBFactory = indexedDB,
): UseStore {
  let polaczenie: Promise<IDBDatabase> | undefined;

  const otworz = (): Promise<IDBDatabase> => {
    const obietnica = new Promise<IDBDatabase>((ok, blad) => {
      const zadanie = fabryka.open(nazwaBazy);
      zadanie.onupgradeneeded = () => zadanie.result.createObjectStore(nazwaMagazynu);
      zadanie.onerror = () =>
        blad(zadanie.error ?? new Error(`Nie udało się otworzyć ${nazwaBazy}`));
      zadanie.onsuccess = () => {
        const baza = zadanie.result;
        const zamknij = () => {
          baza.close();
          if (polaczenie === obietnica) polaczenie = undefined;
        };
        baza.onversionchange = zamknij;
        baza.onclose = () => {
          if (polaczenie === obietnica) polaczenie = undefined;
        };
        ok(baza);
      };
    });
    // Nieudane otwarcie nie jest zapamiętywane — następna operacja spróbuje ponownie.
    obietnica.catch(() => {
      if (polaczenie === obietnica) polaczenie = undefined;
    });
    return obietnica;
  };

  return (tryb, dzialanie) => {
    polaczenie ??= otworz();
    return polaczenie.then((baza) =>
      dzialanie(baza.transaction(nazwaMagazynu, tryb).objectStore(nazwaMagazynu)),
    );
  };
}
