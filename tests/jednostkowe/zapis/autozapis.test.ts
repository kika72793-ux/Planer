import 'fake-indexeddb/auto';
import { createStore, get, set, type UseStore } from 'idb-keyval';
import { describe, expect, it } from 'vitest';
import { ustawZrodloMigracji } from '@/zapis/plikLekki';
import { projektDemo } from '@/projekt/demo';
import type { Projekt } from '@/projekt/schemat';
import {
  LIMIT_MIGAWEK,
  LIMIT_MIGAWEK_KONFLIKTU,
  listaMigawek,
  magazynAutozapisu,
  pamiecAwaryjna,
  scalStareMigawki,
  usunAwaryjny,
  utworzMigawke,
  utworzZnacznik,
  wczytajBiezacy,
  wczytajMigawke,
  zapiszAwaryjnie,
  zapiszBiezacy,
  type PamiecAwaryjna,
} from '@/zapis/autozapis';
import { serializuj } from '@/zapis/plik';

let licznik = 0;
const nowyMagazyn = () => createStore(`test-${++licznik}`, 'autozapis');
const czas = (s: number) => new Date(Date.UTC(2026, 9, 27, 12, 0, s));

const niedostepny: UseStore = () => Promise.reject(new Error('IndexedDB wyłączone'));

/** Magazyn, w którym zapis do kluczy migawek (`migawka:…`, `migawki:indeks`) się nie udaje (np. brak miejsca). */
function bezMiejscaNaMigawki(m: UseStore): UseStore {
  return (tryb, cb) =>
    m(tryb, (sklep) => {
      if (tryb === 'readwrite') {
        const put = sklep.put.bind(sklep);
        sklep.put = (wartosc, klucz) => {
          if (String(klucz).startsWith('migawk')) throw new Error('QuotaExceededError');
          return put(wartosc, klucz);
        };
      }
      return cb(sklep);
    });
}

/** Magazyn, w którym przed każdą transakcją zapisu „inna karta” podmienia bieżący zapis. */
function zInnaKarta(m: UseStore, cudzy: unknown): UseStore {
  return async (tryb, cb) => {
    if (tryb === 'readwrite') await set('biezacy', cudzy, m);
    return m(tryb, cb);
  };
}

const powody = async (m: UseStore) => {
  const lista = await listaMigawek(m);
  return lista.ok ? lista.wartosc.map((x) => x.powod) : lista.blad;
};

/** Prosta pamięć w stylu localStorage. */
function pamiecTestowa(): PamiecAwaryjna & { mapa: Map<string, string> } {
  const mapa = new Map<string, string>();
  return {
    mapa,
    get length() {
      return mapa.size;
    },
    key: (i) => [...mapa.keys()][i] ?? null,
    getItem: (k) => mapa.get(k) ?? null,
    setItem: (k, v) => void mapa.set(k, v),
    removeItem: (k) => void mapa.delete(k),
  };
}

const wersja = (rot: number): Projekt => {
  const p = projektDemo();
  const dom = p.objects[0];
  if (dom?.type === 'house') dom.rot = rot;
  return p;
};
const INNY = { ...projektDemo(), objects: [] };

const STARY_FORMAT = JSON.stringify({
  units: 'm',
  site: {
    source: 'demo',
    boundary: [
      [0, 0],
      [20.8, 0],
      [20.8, 48.1],
      [0, 48.1],
    ],
    rules: { preset: 'WT-2024', overrides: {} },
  },
  objects: [],
});

const Z_NOWSZEJ_WERSJI = JSON.stringify({ ...projektDemo(), schemaVersion: 99 });

async function znacznikPo(projekt: Projekt, m: UseStore, s = 0): Promise<string> {
  const z = await zapiszBiezacy(projekt, null, czas(s), m);
  if (!z.ok) throw new Error(z.blad);
  return z.wartosc.znacznik;
}

describe('wczytajBiezacy', () => {
  it('brak autozapisu', async () => {
    expect(await wczytajBiezacy(nowyMagazyn())).toEqual({
      ok: true,
      wartosc: { wczytany: null, znacznik: null, komunikat: null },
    });
  });

  it('zapis → odczyt daje identyczny projekt i ten sam znacznik', async () => {
    const m = nowyMagazyn();
    const znacznik = await znacznikPo(projektDemo(), m);
    expect(await wczytajBiezacy(m)).toEqual({
      ok: true,
      wartosc: { wczytany: { projekt: projektDemo(), migracje: [] }, znacznik, komunikat: null },
    });
  });

  it('stary format: migracja, kopia oryginału, zapis w nowym formacie — tylko raz', async () => {
    const m = nowyMagazyn();
    await set('biezacy', { zapisano: 'x', tekst: STARY_FORMAT }, m);
    const w = await wczytajBiezacy(m, czas(1));
    if (!w.ok || !w.wartosc.wczytany) throw new Error('brak projektu');
    expect(w.wartosc.wczytany.migracje).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18,
    ]);
    expect(w.wartosc.wczytany.projekt.site.boundary[2]).toEqual([20800, 48100]);
    expect(w.wartosc.komunikat).toMatch(/Kopia sprzed aktualizacji/);
    expect(await powody(m)).toEqual(['przed-migracja']);
    const ponownie = await wczytajBiezacy(m, czas(2));
    expect(ponownie.ok && ponownie.wartosc.wczytany?.migracje).toEqual([]);
    expect(ponownie.ok && ponownie.wartosc.znacznik).toBe(w.wartosc.znacznik);
    expect(await powody(m)).toEqual(['przed-migracja']);
  });

  it('uszkodzony: kopia w migawkach, autozapis usunięty, kolejny start bez nowej migawki', async () => {
    const m = nowyMagazyn();
    await set('biezacy', { zapisano: 'x', tekst: 'nie json' }, m);
    const w = await wczytajBiezacy(m);
    expect(w.ok && w.wartosc).toMatchObject({ wczytany: null, znacznik: null });
    expect(w.ok && w.wartosc.komunikat).toMatch(/uszkodzony.*historii wersji/);
    expect(await powody(m)).toEqual(['uszkodzony-autozapis']);
    expect(await get('biezacy', m)).toBeUndefined();
    expect((await wczytajBiezacy(m)).ok).toBe(true);
    expect(await powody(m)).toEqual(['uszkodzony-autozapis']);
  });

  it('projekt z nowszej wersji aplikacji (np. po wycofaniu wdrożenia): nic nie jest ruszane', async () => {
    const m = nowyMagazyn();
    const zapis = { zapisano: 'x', znacznik: 'k-nowszy', tekst: Z_NOWSZEJ_WERSJI };
    await set('biezacy', zapis, m);
    const w = await wczytajBiezacy(m);
    expect(!w.ok && w.blad.komunikat).toMatch(/nowszej wersji aplikacji/);
    expect(await get('biezacy', m)).toEqual(zapis);
    expect(await powody(m)).toEqual([]);
  });

  it('nieudane doczytanie migracji starego zapisu: nic nie jest ruszane (recenzja etapu 15)', async () => {
    const m = nowyMagazyn();
    const zapis = {
      zapisano: 'x',
      znacznik: 'k-stary',
      tekst: JSON.stringify({ ...projektDemo(), schemaVersion: 13 }),
    };
    await set('biezacy', zapis, m);
    ustawZrodloMigracji(() => Promise.reject(new Error('chunk 404')));
    try {
      const w = await wczytajBiezacy(m);
      expect(w.ok).toBe(false);
      expect(await get('biezacy', m)).toEqual(zapis);
      expect(await powody(m)).toEqual([]);
    } finally {
      ustawZrodloMigracji(() => import('@/zapis/migracje'));
    }
  });

  it('nie da się zachować kopii — nic nie jest nadpisywane', async () => {
    const m = nowyMagazyn();
    await set('biezacy', { zapisano: 'x', tekst: 'nie json' }, m);
    const w = await wczytajBiezacy(bezMiejscaNaMigawki(m));
    expect(!w.ok && w.blad.komunikat).toMatch(/uszkodzony.*kopii nie udało się/);
    expect(await get('biezacy', m)).toEqual({ zapisano: 'x', tekst: 'nie json' });

    const s = nowyMagazyn();
    await set('biezacy', { zapisano: 'x', tekst: STARY_FORMAT }, s);
    const st = await wczytajBiezacy(bezMiejscaNaMigawki(s));
    expect(!st.ok && st.blad.komunikat).toMatch(/kopii projektu przed aktualizacją/);
    expect((await get<{ tekst: string }>('biezacy', s))?.tekst).toBe(STARY_FORMAT);
  });

  it('inna karta zapisała w trakcie startu — porządkowanie wstrzymane, bez nadpisania', async () => {
    const cudzy = { zapisano: 'y', znacznik: 'cudzy', tekst: serializuj(INNY) };
    for (const tekst of ['nie json', STARY_FORMAT]) {
      const m = nowyMagazyn();
      await set('biezacy', { zapisano: 'x', tekst }, m);
      const w = await wczytajBiezacy(zInnaKarta(m, cudzy));
      expect(!w.ok && w.blad.komunikat).toMatch(/innej karcie/);
      expect(await get('biezacy', m)).toEqual(cudzy);
    }
  });

  it('niedostępne IndexedDB — błąd zamiast wyjątku', async () => {
    const w = await wczytajBiezacy(niedostepny);
    expect(!w.ok && w.blad.komunikat).toMatch(/IndexedDB wyłączone/);
  });
});

describe('zapiszBiezacy — ochrona przed nadpisaniem', () => {
  it('kolejne zapisy tej samej karty nie robią migawek', async () => {
    const m = nowyMagazyn();
    const a = await znacznikPo(wersja(0), m);
    const b = await zapiszBiezacy(wersja(100), a, czas(1), m);
    expect(b.ok && b.wartosc.konflikt).toBe(false);
    expect(b.ok && b.wartosc.znacznik).not.toBe(a);
    expect(await powody(m)).toEqual([]);
  });

  it('dwie karty: nieaktualny znacznik → kopia pracy drugiej karty i zgłoszony konflikt', async () => {
    const m = nowyMagazyn();
    const start = await znacznikPo(wersja(0), m);
    const pracaA = wersja(100);
    expect((await zapiszBiezacy(pracaA, start, czas(1), m)).ok).toBe(true);
    const b = await zapiszBiezacy(wersja(200), start, czas(2), m);
    expect(b.ok && b.wartosc.konflikt).toBe(true);
    expect(await powody(m)).toEqual(['konflikt-kart']);
    const lista = await listaMigawek(m);
    const id = lista.ok ? (lista.wartosc[0]?.id ?? '') : '';
    const kopia = await wczytajMigawke(id, m);
    expect(kopia.ok && kopia.wartosc.projekt).toEqual(pracaA);
  });

  it('lista znanych zapisów: potwierdzony zamiast ostatnio wysłanego to nie konflikt', async () => {
    const m = nowyMagazyn();
    const k0 = await znacznikPo(wersja(0), m);
    // Zapis „A” się nie udał — w pamięci został K0, a karta wysyła B ze znanymi [A, K0].
    const b = await zapiszBiezacy(wersja(200), ['A', k0], czas(2), m);
    expect(b.ok && b.wartosc.konflikt).toBe(false);
    expect(await powody(m)).toEqual([]);
  });

  it(`migawek „z innej karty” najwyżej ${LIMIT_MIGAWEK_KONFLIKTU} — nie wypierają innych kopii`, async () => {
    const m = nowyMagazyn();
    await utworzMigawke(wersja(999), 'przed-wczytaniem', czas(0), m);
    for (let i = 1; i <= LIMIT_MIGAWEK + 5; i++) {
      await set(
        'biezacy',
        { zapisano: 'x', znacznik: `cudzy-${i}`, tekst: serializuj(wersja(i)) },
        m,
      );
      await zapiszBiezacy(wersja(10_000 + i), 'nasz', czas(i), m);
    }
    const p = await powody(m);
    expect(Array.isArray(p) && p.filter((x) => x === 'konflikt-kart')).toHaveLength(
      LIMIT_MIGAWEK_KONFLIKTU,
    );
    expect(p).toContain('przed-wczytaniem');
  });

  it('nadmiar migawek konfliktu sprzed limitu jest przycinany przy kolejnym konflikcie', async () => {
    const m = nowyMagazyn();
    const stare = Array.from({ length: 9 }, (_, i) => ({
      id: `k${i}`,
      zapisano: czas(i).toISOString(),
      powod: 'konflikt-kart',
      tekst: serializuj(wersja(i)),
    }));
    await set('migawki', stare, m);
    await scalStareMigawki(m);
    await set('biezacy', { zapisano: 'x', znacznik: 'cudzy', tekst: serializuj(wersja(500)) }, m);
    await zapiszBiezacy(wersja(600), 'nasz', czas(20), m);
    const p = await powody(m);
    expect(p).toEqual(Array(LIMIT_MIGAWEK_KONFLIKTU).fill('konflikt-kart'));
  });

  it('identyczna treść u innej karty — bez kopii i bez konfliktu', async () => {
    const m = nowyMagazyn();
    await set('biezacy', { zapisano: 'stary', tekst: serializuj(projektDemo(), true) }, m);
    const w = await zapiszBiezacy(projektDemo(), null, czas(0), m);
    expect(w.ok && w.wartosc.konflikt).toBe(false);
    expect(await powody(m)).toEqual([]);
  });

  it('naprzemienne zapisy dwóch kart nie dublują identycznych kopii', async () => {
    const m = nowyMagazyn();
    await set('biezacy', { zapisano: 'a', znacznik: 'a', tekst: serializuj(INNY) }, m);
    await zapiszBiezacy(wersja(1), 'stary', czas(0), m);
    await set('biezacy', { zapisano: 'a', znacznik: 'a2', tekst: serializuj(INNY) }, m);
    await zapiszBiezacy(wersja(2), 'stary', czas(1), m);
    expect(await powody(m)).toEqual(['konflikt-kart']);
  });

  it('gdy kopii pracy innej karty nie da się zrobić, nic nie nadpisuje', async () => {
    const m = nowyMagazyn();
    await set('biezacy', { zapisano: 'cudzy', tekst: 'praca innej karty' }, m);
    const w = await zapiszBiezacy(projektDemo(), null, czas(0), bezMiejscaNaMigawki(m));
    expect(!w.ok && w.blad).toMatch(/nie nadpisać zmian z innej karty/);
    expect(await get('biezacy', m)).toEqual({ zapisano: 'cudzy', tekst: 'praca innej karty' });
  });

  it('niedostępne IndexedDB i błąd samego zapisu', async () => {
    const w = await zapiszBiezacy(projektDemo(), null, czas(0), niedostepny);
    expect(!w.ok && w.blad).toMatch(/IndexedDB wyłączone/);
    const m = nowyMagazyn();
    const tylkoOdczyt: UseStore = (tryb, cb) =>
      tryb === 'readwrite' ? Promise.reject('zapis zablokowany') : m(tryb, cb);
    const z = await zapiszBiezacy(projektDemo(), null, czas(0), tylkoOdczyt);
    expect(!z.ok && z.blad).toMatch(/zapis zablokowany/);
  });
});

describe('zapis awaryjny (zamykanie strony)', () => {
  it('w środowisku bez localStorage nic nie robi', () => {
    expect(pamiecAwaryjna()).toBeUndefined();
    expect(zapiszAwaryjnie(projektDemo(), [null], 'k', czas(0), 'z1', undefined)).toBe(false);
    expect(() => usunAwaryjny('k', undefined)).not.toThrow();
  });

  it('pełna lub zablokowana pamięć: bez wyjątku', () => {
    const p = {
      ...pamiecTestowa(),
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    expect(zapiszAwaryjnie(projektDemo(), [null], 'k', czas(0), 'z1', p)).toBe(false);
    expect(() => usunAwaryjny('k', p)).not.toThrow();
  });

  it('wpis, którego poprzednik jest w IndexedDB, jest wgrywany i usuwany', async () => {
    const m = nowyMagazyn();
    const p = pamiecTestowa();
    const z0 = await znacznikPo(projektDemo(), m);
    zapiszAwaryjnie(INNY, [z0], 'karta', czas(1), 'z1', p);
    const w = await wczytajBiezacy(m, czas(2), p);
    expect(w.ok && w.wartosc.wczytany?.projekt).toEqual(INNY);
    expect(w.ok && w.wartosc.znacznik).toBe('z1');
    expect(p.mapa.size).toBe(0);
    expect(await powody(m)).toEqual([]);
  });

  it('przerwane zapisy w toku (recenzja W2): w IndexedDB został starszy, potwierdzony zapis', async () => {
    const m = nowyMagazyn();
    const p = pamiecTestowa();
    const k0 = await znacznikPo(projektDemo(), m);
    // Karta wysłała K1 (niepotwierdzony, przerwany) i przy zamknięciu zapisała K2.
    zapiszAwaryjnie(INNY, [k0, 'K1'], 'karta', czas(1), 'K2', p);
    const w = await wczytajBiezacy(m, czas(2), p);
    expect(w.ok && w.wartosc.wczytany?.projekt).toEqual(INNY);
    expect(await powody(m)).toEqual([]);
  });

  it('pusta pamięć IndexedDB i wpis z „pustym” poprzednikiem — wgrywany', async () => {
    const p = pamiecTestowa();
    zapiszAwaryjnie(INNY, [null], 'karta', czas(1), 'z1', p);
    const w = await wczytajBiezacy(nowyMagazyn(), czas(2), p);
    expect(w.ok && w.wartosc.wczytany?.projekt).toEqual(INNY);
  });

  it('wpis już zapisany w IndexedDB — tylko usuwany', async () => {
    const m = nowyMagazyn();
    const p = pamiecTestowa();
    const z = utworzZnacznik(czas(1));
    zapiszAwaryjnie(INNY, [null], 'karta', czas(1), z, p);
    await zapiszBiezacy(INNY, null, czas(1), m, z);
    const w = await wczytajBiezacy(m, czas(2), p);
    expect(w.ok && w.wartosc.znacznik).toBe(z);
    expect(p.mapa.size).toBe(0);
    expect(await powody(m)).toEqual([]);
  });

  it('w międzyczasie pisała inna karta — wpis trafia do migawek', async () => {
    const m = nowyMagazyn();
    const p = pamiecTestowa();
    const z0 = await znacznikPo(projektDemo(), m);
    zapiszAwaryjnie(INNY, [z0], 'karta-a', czas(1), 'za', p);
    await zapiszBiezacy(wersja(100), z0, czas(2), m); // karta B
    const w = await wczytajBiezacy(m, czas(3), p);
    expect(w.ok && w.wartosc.wczytany?.projekt).toEqual(wersja(100));
    expect(await powody(m)).toEqual(['konflikt-kart']);
    expect(p.mapa.size).toBe(0);
  });

  it('dwa wpisy (dwie zamknięte karty) — uzgadniane od najstarszego', async () => {
    const m = nowyMagazyn();
    const p = pamiecTestowa();
    zapiszAwaryjnie(projektDemo(), [null], 'b', czas(2), 'zb', p);
    zapiszAwaryjnie(INNY, [null], 'a', czas(1), 'za', p);
    const w = await wczytajBiezacy(m, czas(3), p);
    expect(w.ok && w.wartosc.wczytany?.projekt).toEqual(INNY);
    expect(await powody(m)).toEqual(['konflikt-kart']);
  });

  it('wpis z nowszej wersji aplikacji (recenzja W1): nic nie jest ruszane', async () => {
    const m = nowyMagazyn();
    const p = pamiecTestowa();
    const z0 = await znacznikPo(projektDemo(), m);
    p.setItem(
      'planer-dzialki:awaryjny:k',
      JSON.stringify({
        znane: [z0],
        zapis: { zapisano: 'x', znacznik: 'kn', tekst: Z_NOWSZEJ_WERSJI },
      }),
    );
    const w = await wczytajBiezacy(m, czas(1), p);
    expect(!w.ok && w.blad.komunikat).toMatch(/nowszej wersji/);
    expect(p.mapa.size).toBe(1);
    expect((await get<{ znacznik: string }>('biezacy', m))?.znacznik).toBe(z0);
  });

  it('uszkodzony wpis: kopia jako uszkodzony, dobry zapis zostaje', async () => {
    const m = nowyMagazyn();
    const p = pamiecTestowa();
    const z0 = await znacznikPo(projektDemo(), m);
    p.setItem(
      'planer-dzialki:awaryjny:k',
      JSON.stringify({ znane: [z0], zapis: { zapisano: 'x', znacznik: 'ku', tekst: '{ucięty' } }),
    );
    const w = await wczytajBiezacy(m, czas(1), p);
    expect(w.ok && w.wartosc.wczytany?.projekt).toEqual(projektDemo());
    expect(await powody(m)).toEqual(['uszkodzony-autozapis']);
    expect(p.mapa.size).toBe(0);
  });

  it('nieczytelne wpisy pod naszym prefiksem są usuwane, obce klucze zostają', async () => {
    const p = pamiecTestowa();
    p.setItem('planer-dzialki:awaryjny:x', '{ucięty');
    p.setItem('planer-dzialki:awaryjny:y', '{"znane": [1]}');
    p.setItem('inna-aplikacja', 'dane');
    expect((await wczytajBiezacy(nowyMagazyn(), czas(0), p)).ok).toBe(true);
    expect([...p.mapa.keys()]).toEqual(['inna-aplikacja']);
  });

  it('błędy przy uzgadnianiu: zapis do IndexedDB, inna karta w trakcie, niedostępna pamięć', async () => {
    const m = nowyMagazyn();
    const tylkoOdczyt: UseStore = (tryb, cb) =>
      tryb === 'readwrite' ? Promise.reject(new Error('zapis zablokowany')) : m(tryb, cb);
    const p = pamiecTestowa();
    zapiszAwaryjnie(INNY, [null], 'a', czas(1), 'za', p);
    const w = await wczytajBiezacy(tylkoOdczyt, czas(2), p);
    expect(!w.ok && w.blad.komunikat).toMatch(/zapis zablokowany/);
    expect(p.mapa.size).toBe(1); // wpis zostaje do następnej próby

    const cudzy = { zapisano: 'y', znacznik: 'cudzy', tekst: serializuj(projektDemo()) };
    const k = await wczytajBiezacy(zInnaKarta(m, cudzy), czas(2), p);
    expect(!k.ok && k.blad.komunikat).toMatch(/innej karcie/);
    expect(p.mapa.size).toBe(1);

    const zepsuta = {
      ...pamiecTestowa(),
      key: () => {
        throw new Error('SecurityError');
      },
    };
    Object.defineProperty(zepsuta, 'length', { value: 1 });
    expect((await wczytajBiezacy(nowyMagazyn(), czas(0), zepsuta)).ok).toBe(true);
  });
});

describe('migawki — przywracanie poprzednich wersji', () => {
  it('tworzy, listuje od najnowszej i przywraca', async () => {
    const m = nowyMagazyn();
    const a = await utworzMigawke(projektDemo(), 'reczna', czas(1), m);
    const b = await utworzMigawke(INNY, 'przed-wczytaniem', czas(2), m);
    if (!a.ok || !b.ok) throw new Error('migawka nieutworzona');
    const lista = await listaMigawek(m);
    if (!lista.ok) throw new Error(lista.blad);
    expect(lista.wartosc.map((x) => x.powod)).toEqual(['przed-wczytaniem', 'reczna']);
    expect(lista.wartosc[0]).toEqual({
      id: b.wartosc.id,
      zapisano: czas(2).toISOString(),
      powod: 'przed-wczytaniem',
    });
    const przywrocona = await wczytajMigawke(a.wartosc.id, m);
    expect(przywrocona.ok && przywrocona.wartosc.projekt).toEqual(projektDemo());
  });

  it('identyczna treść jak ostatnia migawka — bez duplikatu', async () => {
    const m = nowyMagazyn();
    await utworzMigawke(projektDemo(), 'okresowa', czas(1), m);
    await utworzMigawke(projektDemo(), 'okresowa', czas(2), m);
    expect(await powody(m)).toEqual(['okresowa']);
  });

  it('migawka z surowego tekstu (np. pliku przed migracją)', async () => {
    const m = nowyMagazyn();
    const s = await utworzMigawke('{"zepsuty": ', 'przed-migracja', czas(0), m);
    if (!s.ok) throw new Error('migawka nieutworzona');
    const w = await wczytajMigawke(s.wartosc.id, m);
    expect(!w.ok && w.blad).toMatch(/^Migawka jest uszkodzona/);
  });

  it(`trzyma najwyżej ${LIMIT_MIGAWEK} najnowszych migawek`, async () => {
    const m = nowyMagazyn();
    for (let i = 0; i < LIMIT_MIGAWEK + 3; i++) {
      await utworzMigawke(wersja(i), 'okresowa', czas(i), m);
    }
    const lista = await listaMigawek(m);
    if (!lista.ok) throw new Error(lista.blad);
    expect(lista.wartosc).toHaveLength(LIMIT_MIGAWEK);
    expect(lista.wartosc.at(-1)?.zapisano).toBe(czas(3).toISOString());
  });

  it('nieznana migawka, pusta lista, niedostępne IndexedDB', async () => {
    const m = nowyMagazyn();
    expect(await listaMigawek(m)).toEqual({ ok: true, wartosc: [] });
    expect(await wczytajMigawke('nie-ma', m)).toEqual({
      ok: false,
      blad: 'Nie ma migawki „nie-ma”',
    });
    expect((await utworzMigawke(projektDemo(), 'reczna', czas(0), niedostepny)).ok).toBe(false);
    expect((await listaMigawek(niedostepny)).ok).toBe(false);
    expect((await wczytajMigawke('x', niedostepny)).ok).toBe(false);
    const dziwny: UseStore = () => Promise.reject('awaria');
    const w = await listaMigawek(dziwny);
    expect(!w.ok && w.blad).toBe('Pamięć przeglądarki jest niedostępna: awaria');
  });

  it('domyślny magazyn i domyślny czas', async () => {
    expect(magazynAutozapisu()).toBe(magazynAutozapisu());
    expect((await zapiszBiezacy(projektDemo(), null)).ok).toBe(true);
    expect((await utworzMigawke(projektDemo(), 'reczna')).ok).toBe(true);
    expect((await wczytajBiezacy()).ok).toBe(true);
    const lista = await listaMigawek();
    expect(lista.ok && lista.wartosc).toHaveLength(1);
    const id = lista.ok ? (lista.wartosc[0]?.id ?? '') : '';
    expect((await wczytajMigawke(id)).ok).toBe(true);
  });
});
