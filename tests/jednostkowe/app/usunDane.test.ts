// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BAZY_APLIKACJI, usunWszystkieDane } from '@/app/usunDane';
import { czySlowoPoprawne } from '@/app/UsunDane';

// E23-10a (ADR-050 p. 10): usuwanie wszystkich danych aplikacji z przeglądarki.

function pliki(katalog: string): string[] {
  return readdirSync(katalog).flatMap((n) => {
    const s = join(katalog, n);
    return statSync(s).isDirectory() ? pliki(s) : /\.tsx?$/.test(n) ? [s] : [];
  });
}

/** Zapis i odczyt przez krótkie połączenie (zamykane od razu — nie blokuje usuwania bazy). */
function zapisz(nazwa: string, klucz: string, wartosc: unknown): Promise<void> {
  return new Promise((ok, blad) => {
    const z = indexedDB.open(nazwa);
    z.onupgradeneeded = () => z.result.createObjectStore('s');
    z.onerror = () => blad(z.error);
    z.onsuccess = () => {
      const t = z.result.transaction('s', 'readwrite');
      t.objectStore('s').put(wartosc, klucz);
      t.oncomplete = () => (z.result.close(), ok());
    };
  });
}
function odczytaj(db: IDBDatabase, klucz: string): Promise<unknown> {
  return new Promise((ok) => {
    const r = db.transaction('s').objectStore('s').get(klucz);
    r.onsuccess = () => ok(r.result);
  });
}
const otworz = (nazwa: string): Promise<IDBDatabase> =>
  new Promise((ok, blad) => {
    const z = indexedDB.open(nazwa);
    z.onupgradeneeded = () => z.result.createObjectStore('s');
    z.onsuccess = () => ok(z.result);
    z.onerror = () => blad(z.error);
  });

describe('lista baz IndexedDB aplikacji', () => {
  it('zgadza się z miejscami otwierania baz w src/ (createStore z nazwą, NAZWA_BAZY, indexedDB.open)', () => {
    const znalezione = new Set<string>();
    for (const p of pliki('src')) {
      const kod = readFileSync(p, 'utf8');
      for (const m of kod.matchAll(/(?:createStore|utworzMagazynZamykany)\(\s*'(planer[^']*)'/g))
        znalezione.add(m[1] ?? '');
      for (const m of kod.matchAll(/NAZWA_BAZY\s*=\s*'([^']+)'/g)) znalezione.add(m[1] ?? '');
      for (const m of kod.matchAll(/indexedDB\.open\(\s*'([^']+)'/g)) znalezione.add(m[1] ?? '');
    }
    expect([...znalezione].sort()).toEqual([...BAZY_APLIKACJI].sort());
  });
});

describe('słowo potwierdzenia', () => {
  it.each(['USUŃ', 'usuń', ' Usuń ', 'usun', 'USUN'])('przyjmuje %s', (t) =>
    expect(czySlowoPoprawne(t)).toBe(true),
  );
  it.each(['', 'usu', 'usunn', 'tak'])('odrzuca %j', (t) =>
    expect(czySlowoPoprawne(t)).toBe(false),
  );
});

describe('usunWszystkieDane', () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('opróżnia bazy, usuwa klucze planer-, pamięci planer-* i rejestracje SW; cudze dane zostają', async () => {
    for (const nazwa of BAZY_APLIKACJI) await zapisz(nazwa, 'k', nazwa);
    await zapisz('inna-baza', 'k', 'obca');
    localStorage.setItem('planer-dzialki:widok', '1');
    localStorage.setItem('planer-sw', '1');
    localStorage.setItem('cudzy', 'x');
    const usuniete: string[] = [];
    const pamieci = {
      keys: async () => ['planer-abc', 'obca'],
      delete: async (n: string) => (usuniete.push(n), true),
    } as unknown as CacheStorage;
    const sw = {
      getRegistrations: async () => [
        { unregister: async () => true },
        { unregister: async () => false },
      ],
    } as unknown as ServiceWorkerContainer;

    const w = await usunWszystkieDane({ pamieci, sw, czekajMs: 3000 });

    expect(w).toEqual({
      bazy: expect.arrayContaining([...BAZY_APLIKACJI]),
      klucze: 2,
      pamieci: 1,
      rejestracje: 1,
      bledy: [],
      oczekujace: [],
    });
    expect(usuniete).toEqual(['planer-abc']);
    expect(localStorage.length).toBe(1);
    expect(localStorage.getItem('cudzy')).toBe('x');
    const nazwy = (await indexedDB.databases()).map((b) => b.name);
    for (const n of BAZY_APLIKACJI) expect(nazwy).not.toContain(n);
    const obca = await otworz('inna-baza');
    expect(await odczytaj(obca, 'k')).toBe('obca');
    obca.close();
  });

  it('usuwa też bazy o prefiksie planer- spoza listy (z indexedDB.databases)', async () => {
    await zapisz('planer-przyszla', 'k', 1);
    const w = await usunWszystkieDane({ czekajMs: 3000 });
    expect(w.bazy).toContain('planer-przyszla');
    expect((await indexedDB.databases()).map((b) => b.name)).not.toContain('planer-przyszla');
  });

  it('brak IndexedDB, localStorage, caches i SW: wynik pusty, bez wyjątku', async () => {
    const w = await usunWszystkieDane({
      idb: undefined,
      magazyn: undefined,
      pamieci: undefined,
      sw: undefined,
    });
    expect(w.bledy).toEqual([]);
  });

  it('błędy części nie przerywają reszty i trafiają do wyniku', async () => {
    localStorage.setItem('planer-a', '1');
    const magazynBledny = {
      length: 1,
      key: () => {
        throw new Error('pamięć zablokowana');
      },
    } as unknown as Storage;
    const pamieci = {
      keys: async () => {
        throw new Error('brak caches');
      },
    } as unknown as CacheStorage;
    const sw = {
      getRegistrations: async () => {
        throw new Error('brak sw');
      },
    } as unknown as ServiceWorkerContainer;
    const idb = {
      databases: async () => {
        throw new Error('brak listy');
      },
      open: () => {
        const z: { onerror?: () => void; error: Error } = { error: new Error('odmowa') };
        setTimeout(() => z.onerror?.(), 0);
        return z;
      },
    } as unknown as IDBFactory;
    const w = await usunWszystkieDane({ idb, magazyn: magazynBledny, pamieci, sw });
    expect(w.bledy.map((b) => b.split(':')[0])).toEqual(
      expect.arrayContaining([
        'lista baz',
        'planer-gis',
        'localStorage',
        'caches',
        'service worker',
      ]),
    );
    expect(w.bazy).toEqual([]);
  });

  it('baza otwarta w tej karcie: dane opróżnione, nie czeka w nieskończoność', async () => {
    const otwarta = await otworz('planer-otwarta'); // połączenie zostaje otwarte (jak autozapis)
    await new Promise<void>((ok) => {
      const t = otwarta.transaction('s', 'readwrite');
      t.objectStore('s').put('x', 'projekt');
      t.oncomplete = () => ok();
    });
    const t0 = Date.now();
    const w = await usunWszystkieDane({ czekajMs: 30 });
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(w.bledy).toEqual([]);
    // Baza czeka na zamknięcie połączenia — nie jest „usunięta”, a reszta tak.
    expect(w.oczekujace).toEqual(['planer-otwarta']);
    expect(await odczytaj(otwarta, 'projekt')).toBeUndefined();
    otwarta.close();
    await new Promise((ok) => setTimeout(ok, 30));
    expect((await indexedDB.databases()).map((b) => b.name)).not.toContain('planer-otwarta');
  });
});
