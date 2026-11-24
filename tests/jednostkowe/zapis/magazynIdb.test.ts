import 'fake-indexeddb/auto';
import { get, set } from 'idb-keyval';
import { describe, expect, it } from 'vitest';
import { utworzMagazynIndexedDb } from '@/app/magazynGis';
import { utworzMagazynZamykany } from '@/zapis/magazynIdb';

let licznik = 0;
const nazwa = () => `zamykany-${++licznik}`;

/** Wynik `deleteDatabase`: 'sukces' albo 'zablokowane' (onblocked bez zamknięcia połączeń). */
function usun(nazwaBazy: string): Promise<'sukces' | 'zablokowane'> {
  return new Promise((ok, blad) => {
    const z = indexedDB.deleteDatabase(nazwaBazy);
    z.onsuccess = () => ok('sukces');
    z.onblocked = () => ok('zablokowane');
    z.onerror = () => blad(z.error);
  });
}

describe('utworzMagazynZamykany', () => {
  it('otwarte połączenie nie blokuje deleteDatabase', async () => {
    const baza = nazwa();
    const magazyn = utworzMagazynZamykany(baza, 'm');
    await set('k', 1, magazyn);
    expect(await get('k', magazyn)).toBe(1);
    expect(await usun(baza)).toBe('sukces');
    expect((await indexedDB.databases()).some((b) => b.name === baza)).toBe(false);
  });

  it('po usunięciu następna operacja otwiera nową, pustą bazę', async () => {
    const baza = nazwa();
    const magazyn = utworzMagazynZamykany(baza, 'm');
    await set('k', 1, magazyn);
    expect(await usun(baza)).toBe('sukces');
    expect(await get('k', magazyn)).toBeUndefined();
    await set('k', 2, magazyn);
    expect(await get('k', magazyn)).toBe(2);
  });

  it('domyślny createStore idb-keyval blokowałby usunięcie (dowód problemu)', async () => {
    const { createStore } = await import('idb-keyval');
    const baza = nazwa();
    const magazyn = createStore(baza, 'm');
    await set('k', 1, magazyn);
    expect(await usun(baza)).toBe('zablokowane');
  });

  it('magazyn geoportalu (planer-gis) też nie blokuje usunięcia i potem działa', async () => {
    const magazyn = utworzMagazynIndexedDb();
    expect(await magazyn.pobierz('x')).toBeUndefined();
    expect(await usun('planer-gis')).toBe('sukces');
    expect(await magazyn.pobierz('x')).toBeUndefined();
    expect(await usun('planer-gis')).toBe('sukces');
  });

  it('nieudane otwarcie nie jest zapamiętane — następna operacja próbuje ponownie', async () => {
    let proby = 0;
    const fabryka = {
      open: (n: string) => {
        proby++;
        if (proby > 1) return indexedDB.open(n);
        const z = {} as IDBOpenDBRequest;
        queueMicrotask(() => z.onerror?.(new Event('error')));
        return z;
      },
    } as unknown as IDBFactory;
    const magazyn = utworzMagazynZamykany(nazwa(), 'm', fabryka);
    await expect(get('k', magazyn)).rejects.toThrow();
    await set('k', 3, magazyn);
    expect(await get('k', magazyn)).toBe(3);
    expect(proby).toBe(2);
  });

  it('zamknięcie połączenia przez przeglądarkę (onclose) zeruje zapamiętane połączenie', async () => {
    const baza = nazwa();
    let otwarte: IDBDatabase | undefined;
    const fabryka = {
      open: (n: string) => {
        const z = indexedDB.open(n);
        z.addEventListener('success', () => (otwarte = z.result));
        return z;
      },
    } as unknown as IDBFactory;
    const magazyn = utworzMagazynZamykany(baza, 'm', fabryka);
    await set('k', 1, magazyn);
    const pierwsze = otwarte;
    pierwsze?.onclose?.(new Event('close'));
    await set('k', 2, magazyn);
    expect(otwarte).not.toBe(pierwsze);
    expect(await get('k', magazyn)).toBe(2);
  });
});
