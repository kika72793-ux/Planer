import 'fake-indexeddb/auto';
import { createStore, get, set, type UseStore } from 'idb-keyval';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import {
  LIMIT_MIGAWEK,
  listaMigawek,
  magazynAutozapisu,
  pamiecAwaryjna,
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

/** Magazyn, w którym zapis do klucza „migawki” się nie udaje (np. brak miejsca). */
function bezMiejscaNaMigawki(m: UseStore): UseStore {
  return (tryb, cb) =>
    m(tryb, (sklep) => {
      if (tryb === 'readwrite') {
        const put = sklep.put.bind(sklep);
        sklep.put = (wartosc, klucz) => {
          if (klucz === 'migawki') throw new Error('QuotaExceededError');
          return put(wartosc, klucz);
        };
      }
      return cb(sklep);
    });
}

const powody = async (m: UseStore) => {
  const lista = await listaMigawek(m);
  return lista.ok ? lista.wartosc.map((x) => x.powod) : lista.blad;
};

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

describe('wczytajBiezacy', () => {
  it('brak autozapisu', async () => {
    expect(await wczytajBiezacy(nowyMagazyn())).toEqual({
      ok: true,
      wartosc: { wczytany: null, znacznik: null, komunikat: null },
    });
  });

  it('zapis → odczyt daje identyczny projekt i ten sam znacznik', async () => {
    const m = nowyMagazyn();
    const z = await zapiszBiezacy(projektDemo(), null, czas(0), m);
    if (!z.ok) throw new Error(z.blad);
    expect(await wczytajBiezacy(m)).toEqual({
      ok: true,
      wartosc: {
        wczytany: { projekt: projektDemo(), migracje: [] },
        znacznik: z.wartosc,
        komunikat: null,
      },
    });
  });

  it('stary format: migracja, kopia oryginału, zapis w nowym formacie — tylko raz', async () => {
    const m = nowyMagazyn();
    await set('biezacy', { zapisano: 'x', tekst: STARY_FORMAT }, m);
    const w = await wczytajBiezacy(m, czas(1));
    if (!w.ok || !w.wartosc.wczytany) throw new Error('brak projektu');
    expect(w.wartosc.wczytany.migracje).toEqual([0]);
    expect(w.wartosc.wczytany.projekt.site.boundary[2]).toEqual([20800, 48100]);
    expect(w.wartosc.komunikat).toMatch(/Kopia sprzed aktualizacji/);
    expect(await powody(m)).toEqual(['przed-migracja']);
    // W pamięci jest już nowy format — kolejny start nie robi kolejnej migawki.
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

  it('błąd, gdy nie da się zachować kopii — wtedy nic nie jest nadpisywane', async () => {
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

  it('błąd porządkowania po skopiowaniu (usunięcie / zapis nowego formatu)', async () => {
    const tylkoMigawki =
      (m: UseStore): UseStore =>
      (tryb, cb) =>
        m(tryb, (sklep) => {
          if (tryb === 'readwrite') {
            const put = sklep.put.bind(sklep);
            sklep.put = (wartosc, klucz) => {
              if (klucz === 'biezacy') throw new Error('zapis zablokowany');
              return put(wartosc, klucz);
            };
            sklep.delete = () => {
              throw new Error('usuwanie zablokowane');
            };
          }
          return cb(sklep);
        });
    const m = nowyMagazyn();
    await set('biezacy', { zapisano: 'x', tekst: 'nie json' }, m);
    const w = await wczytajBiezacy(tylkoMigawki(m));
    expect(!w.ok && w.blad.komunikat).toMatch(/usuwanie zablokowane/);
    const s = nowyMagazyn();
    await set('biezacy', { zapisano: 'x', tekst: STARY_FORMAT }, s);
    const st = await wczytajBiezacy(tylkoMigawki(s));
    expect(!st.ok && st.blad.komunikat).toMatch(/zapis zablokowany/);
  });

  it('niedostępne IndexedDB — błąd zamiast wyjątku', async () => {
    const w = await wczytajBiezacy(niedostepny);
    expect(!w.ok && w.blad.komunikat).toMatch(/IndexedDB wyłączone/);
  });
});

describe('zapiszBiezacy — ochrona przed nadpisaniem', () => {
  it('kolejne zapisy tej samej karty nie robią migawek', async () => {
    const m = nowyMagazyn();
    const a = await zapiszBiezacy(projektDemo(), null, czas(0), m);
    if (!a.ok) throw new Error(a.blad);
    const b = await zapiszBiezacy(projektDemo(), a.wartosc, czas(1), m);
    expect(b.ok && b.wartosc).not.toBe(a.wartosc);
    expect(await powody(m)).toEqual([]);
  });

  it('dwie karty: zapis z nieaktualnym znacznikiem najpierw kopiuje pracę drugiej karty', async () => {
    const m = nowyMagazyn();
    const start = await zapiszBiezacy(projektDemo(), null, czas(0), m);
    if (!start.ok) throw new Error(start.blad);
    const pracaA = { ...projektDemo(), objects: [] };
    expect((await zapiszBiezacy(pracaA, start.wartosc, czas(1), m)).ok).toBe(true);
    // Karta B zna tylko znacznik startowy — jej zapis nie może zgubić pracy karty A.
    expect((await zapiszBiezacy(projektDemo(), start.wartosc, czas(2), m)).ok).toBe(true);
    expect(await powody(m)).toEqual(['konflikt-kart']);
    const lista = await listaMigawek(m);
    const id = lista.ok ? (lista.wartosc[0]?.id ?? '') : '';
    const kopia = await wczytajMigawke(id, m);
    expect(kopia.ok && kopia.wartosc.projekt).toEqual(pracaA);
  });

  it('w pamięci jest zapis, a karta myśli, że pusto — też kopia', async () => {
    const m = nowyMagazyn();
    await set('biezacy', { zapisano: 'stary', tekst: serializuj(projektDemo()) }, m);
    expect((await zapiszBiezacy(projektDemo(), null, czas(0), m)).ok).toBe(true);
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
      tryb === 'readwrite' ? Promise.reject(new Error('zapis zablokowany')) : m(tryb, cb);
    const z = await zapiszBiezacy(projektDemo(), null, czas(0), tylkoOdczyt);
    expect(!z.ok && z.blad).toMatch(/zapis zablokowany/);
  });
});

describe('migawki — przywracanie poprzednich wersji', () => {
  it('tworzy, listuje od najnowszej i przywraca', async () => {
    const m = nowyMagazyn();
    const a = await utworzMigawke(projektDemo(), 'reczna', czas(1), m);
    const b = await utworzMigawke(
      { ...projektDemo(), objects: [] },
      'przed-wczytaniem',
      czas(2),
      m,
    );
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
      await utworzMigawke(projektDemo(), 'okresowa', czas(i), m);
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

/** Prosta pamięć w stylu localStorage. */
export function pamiecTestowa(): PamiecAwaryjna & { mapa: Map<string, string> } {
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

describe('zapis awaryjny (zamykanie strony)', () => {
  const inny = { ...projektDemo(), objects: [] };

  it('w środowisku bez localStorage nic nie robi', () => {
    expect(pamiecAwaryjna()).toBeUndefined();
    expect(zapiszAwaryjnie(projektDemo(), null, 'k', czas(0), 'z1', undefined)).toBe(false);
    expect(() => usunAwaryjny('k', undefined)).not.toThrow();
  });

  it('pełna pamięć: zapis się nie udaje, bez wyjątku', () => {
    const p = {
      ...pamiecTestowa(),
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(zapiszAwaryjnie(projektDemo(), null, 'k', czas(0), 'z1', p)).toBe(false);
  });

  it('wpis będący następcą zapisu z IndexedDB jest wgrywany i usuwany', async () => {
    const m = nowyMagazyn();
    const p = pamiecTestowa();
    const z0 = await zapiszBiezacy(projektDemo(), null, czas(0), m);
    if (!z0.ok) throw new Error(z0.blad);
    expect(zapiszAwaryjnie(inny, z0.wartosc, 'karta', czas(1), 'z1', p)).toBe(true);
    const w = await wczytajBiezacy(m, czas(2), p);
    expect(w.ok && w.wartosc.wczytany?.projekt).toEqual(inny);
    expect(w.ok && w.wartosc.znacznik).toBe('z1');
    expect(p.mapa.size).toBe(0);
    expect(await powody(m)).toEqual([]);
  });

  it('pusta pamięć IndexedDB i wpis z „pustym” znacznikiem — wgrywany', async () => {
    const m = nowyMagazyn();
    const p = pamiecTestowa();
    zapiszAwaryjnie(inny, null, 'karta', czas(1), 'z1', p);
    const w = await wczytajBiezacy(m, czas(2), p);
    expect(w.ok && w.wartosc.wczytany?.projekt).toEqual(inny);
  });

  it('wpis już zapisany w IndexedDB — tylko usuwany', async () => {
    const m = nowyMagazyn();
    const p = pamiecTestowa();
    const z = utworzZnacznik(czas(1));
    zapiszAwaryjnie(inny, null, 'karta', czas(1), z, p);
    await zapiszBiezacy(inny, null, czas(1), m, z);
    const w = await wczytajBiezacy(m, czas(2), p);
    expect(w.ok && w.wartosc.znacznik).toBe(z);
    expect(p.mapa.size).toBe(0);
    expect(await powody(m)).toEqual([]);
  });

  it('w międzyczasie pisała inna karta — wpis trafia do migawek', async () => {
    const m = nowyMagazyn();
    const p = pamiecTestowa();
    const z0 = await zapiszBiezacy(projektDemo(), null, czas(0), m);
    if (!z0.ok) throw new Error(z0.blad);
    zapiszAwaryjnie(inny, z0.wartosc, 'karta-a', czas(1), 'za', p);
    await zapiszBiezacy(projektDemo(), z0.wartosc, czas(2), m); // karta B
    const w = await wczytajBiezacy(m, czas(3), p);
    expect(w.ok && w.wartosc.wczytany?.projekt).toEqual(projektDemo());
    expect(await powody(m)).toEqual(['konflikt-kart']);
    expect(p.mapa.size).toBe(0);
  });

  it('dwa wpisy (dwie zamknięte karty) — uzgadniane od najstarszego', async () => {
    const m = nowyMagazyn();
    const p = pamiecTestowa();
    zapiszAwaryjnie(projektDemo(), null, 'b', czas(2), 'zb', p);
    zapiszAwaryjnie(inny, null, 'a', czas(1), 'za', p);
    const w = await wczytajBiezacy(m, czas(3), p);
    // „a” wgrany jako następca pustej pamięci; „b” też znał „pusto” — konflikt, kopia.
    expect(w.ok && w.wartosc.wczytany?.projekt).toEqual(inny);
    expect(await powody(m)).toEqual(['konflikt-kart']);
  });

  it('nieczytelne wpisy pod naszym prefiksem są usuwane, obce klucze zostają', async () => {
    const p = pamiecTestowa();
    p.setItem('planer-dzialki:awaryjny:x', '{ucięty');
    p.setItem('planer-dzialki:awaryjny:y', '{"znany": 1}');
    p.setItem('inna-aplikacja', 'dane');
    expect((await wczytajBiezacy(nowyMagazyn(), czas(0), p)).ok).toBe(true);
    expect([...p.mapa.keys()]).toEqual(['inna-aplikacja']);
  });

  it('błędy przy uzgadnianiu: zapis do IndexedDB, kopia, niedostępna pamięć', async () => {
    const m = nowyMagazyn();
    const tylkoOdczyt: UseStore = (tryb, cb) =>
      tryb === 'readwrite' ? Promise.reject(new Error('zapis zablokowany')) : m(tryb, cb);
    const p = pamiecTestowa();
    zapiszAwaryjnie(inny, null, 'a', czas(1), 'za', p);
    const w = await wczytajBiezacy(tylkoOdczyt, czas(2), p);
    expect(!w.ok && w.blad.komunikat).toMatch(/zapis zablokowany/);
    expect(p.mapa.size).toBe(1); // wpis zostaje do następnej próby

    await set('biezacy', { zapisano: 'x', znacznik: 'cudzy', tekst: '{}' }, m);
    const k = await wczytajBiezacy(tylkoOdczyt, czas(2), p);
    expect(!k.ok && k.blad.komunikat).toMatch(/zapis zablokowany/);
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

  it('usunAwaryjny ze znacznikiem nie kasuje nowszego wpisu', () => {
    const p = pamiecTestowa();
    zapiszAwaryjnie(inny, null, 'k', czas(1), 'z2', p);
    usunAwaryjny('k', p, 'z1');
    expect(p.mapa.size).toBe(1);
    usunAwaryjny('k', p, 'z2');
    expect(p.mapa.size).toBe(0);
    p.setItem('planer-dzialki:awaryjny:k', 'nie json');
    usunAwaryjny('k', p, 'z2');
    expect(p.mapa.size).toBe(1);
    usunAwaryjny('k', p);
    expect(p.mapa.size).toBe(0);
  });
});
