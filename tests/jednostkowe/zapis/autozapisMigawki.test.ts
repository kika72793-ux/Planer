import 'fake-indexeddb/auto';
import { createStore, get, keys, set, type UseStore } from 'idb-keyval';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import type { Projekt } from '@/projekt/schemat';
import {
  LIMIT_MIGAWEK,
  listaMigawek,
  scalStareMigawki,
  utworzMigawke,
  wczytajBiezacy,
  wczytajMigawke,
  zapiszBiezacy,
} from '@/zapis/autozapis';
import { serializuj } from '@/zapis/plikLekki';

let licznik = 0;
const nowyMagazyn = () => createStore(`migawki-${++licznik}`, 'autozapis');
const czas = (s: number) => new Date(Date.UTC(2026, 10, 18, 12, 0, s));
const wersja = (rot: number): Projekt => {
  const p = projektDemo();
  const dom = p.objects[0];
  if (dom?.type === 'house') dom.rot = rot;
  return p;
};

/** Stary format: tablica pod kluczem „migawki” (jak przed E23-06b). */
const staryFormat = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `s${i}`,
    zapisano: czas(i).toISOString(),
    powod: 'okresowa' as const,
    tekst: serializuj(wersja(i)),
  }));

/** Bajty wartości; tekst projektu liczony wprost (JSON.stringify podwajałby cudzysłowy). */
const bajtyWartosci = (w: unknown): number =>
  typeof w === 'object' && w !== null && 'tekst' in w && typeof w.tekst === 'string'
    ? w.tekst.length + JSON.stringify({ ...w, tekst: '' }).length
    : JSON.stringify(w).length;

/** Magazyn zliczający wartości i bajty zapisane przez `put`. */
function liczacy(m: UseStore) {
  const zapisy: { klucz: string; bajty: number }[] = [];
  const magazyn: UseStore = (tryb, cb) =>
    m(tryb, (sklep) => {
      if (tryb === 'readwrite') {
        const put = sklep.put.bind(sklep);
        sklep.put = (wartosc, klucz) => {
          zapisy.push({ klucz: String(klucz), bajty: bajtyWartosci(wartosc) });
          return put(wartosc, klucz);
        };
      }
      return cb(sklep);
    });
  return { magazyn, zapisy };
}

const idy = async (m: UseStore) => {
  const l = await listaMigawek(m);
  return l.ok ? l.wartosc.map((x) => x.id) : [];
};

describe('migawki pod osobnymi kluczami (E23-06b)', () => {
  it('dopisanie: ≤ 3 wartości i bajty ≈ rozmiar jednej migawki, nie 20 kopii', async () => {
    const m = nowyMagazyn();
    for (let i = 0; i < LIMIT_MIGAWEK; i++) await utworzMigawke(wersja(i), 'okresowa', czas(i), m);
    const { magazyn, zapisy } = liczacy(m);
    const projekt = wersja(777);
    await utworzMigawke(projekt, 'reczna', czas(100), magazyn);
    const rozmiar = serializuj(projekt, true).length;
    expect(zapisy.length).toBeLessThanOrEqual(3);
    expect(zapisy.reduce((s, z) => s + z.bajty, 0)).toBeLessThanOrEqual(rozmiar + 2048);
    expect(await keys(m)).toHaveLength(LIMIT_MIGAWEK + 1); // 20 migawek + indeks
  });

  it('klucze: migawka:<id> i migawki:indeks; stary klucz nie powstaje przy nowych zapisach', async () => {
    const m = nowyMagazyn();
    const w = await utworzMigawke(wersja(1), 'reczna', czas(1), m);
    if (!w.ok) throw new Error(w.blad);
    expect((await keys(m)).sort()).toEqual(['migawka:' + w.wartosc.id, 'migawki:indeks'].sort());
    expect(await get('migawki', m)).toBeUndefined();
  });

  it('limit 20 i kolejność (od najnowszej); najstarsze klucze usunięte', async () => {
    const m = nowyMagazyn();
    const ids: string[] = [];
    for (let i = 0; i < LIMIT_MIGAWEK + 4; i++) {
      const w = await utworzMigawke(wersja(i), 'okresowa', czas(i), m);
      if (w.ok) ids.push(w.wartosc.id);
    }
    expect(await idy(m)).toEqual(ids.slice(-LIMIT_MIGAWEK).reverse());
    expect(await keys(m)).toHaveLength(LIMIT_MIGAWEK + 1);
    expect((await wczytajMigawke(ids[0] ?? '', m)).ok).toBe(false);
    expect((await wczytajMigawke(ids.at(-1) ?? '', m)).ok).toBe(true);
  });

  it('stary klucz z 20 migawkami: scalony do nowego formatu, potem usunięty (E23-18)', async () => {
    const m = nowyMagazyn();
    const stare = staryFormat(LIMIT_MIGAWEK);
    await set('migawki', stare, m);
    const w = await scalStareMigawki(m);
    expect(w.ok && w.wartosc).toBe(LIMIT_MIGAWEK);
    expect(await get('migawki', m)).toBeUndefined();
    expect(await idy(m)).toEqual(stare.map((s) => s.id).reverse());
    const s3 = await wczytajMigawke('s3', m);
    expect(s3.ok && s3.wartosc.projekt).toEqual(wersja(3));
    // Powtórzenie — nic do zrobienia.
    const drugi = await scalStareMigawki(m);
    expect(drugi.ok && drugi.wartosc).toBe(0);
  });

  it('migawki spoza indeksu (dopisane przez stary kod po wycofaniu) są scalone, potem klucz usunięty', async () => {
    const m = nowyMagazyn();
    const a = await utworzMigawke(wersja(1), 'reczna', czas(10), m);
    const b = await utworzMigawke(wersja(2), 'reczna', czas(30), m);
    if (!a.ok || !b.ok) throw new Error('migawka');
    const stare = [
      // Już przepisana — nie dublujemy.
      {
        id: a.wartosc.id,
        zapisano: czas(10).toISOString(),
        powod: 'reczna' as const,
        tekst: serializuj(wersja(1), true),
      },
      ...staryFormat(2).map((x, i) => ({
        ...x,
        id: `po-wycofaniu-${i}`,
        zapisano: czas(20 + i * 20).toISOString(),
      })),
    ];
    await set('migawki', stare, m);
    const w = await scalStareMigawki(m);
    expect(w.ok && w.wartosc).toBe(2);
    expect(await get('migawki', m)).toBeUndefined();
    // Po czasie: 10 (a), 20, 30 (b), 40; od najnowszej.
    expect(await idy(m)).toEqual(['po-wycofaniu-1', b.wartosc.id, 'po-wycofaniu-0', a.wartosc.id]);
    const p = await wczytajMigawke('po-wycofaniu-1', m);
    expect(p.ok && p.wartosc.projekt).toEqual(wersja(1));
  });

  it('scalanie ponad limit: pierścień 20 (najstarsze wypadają), klucze osierocone usunięte', async () => {
    const m = nowyMagazyn();
    for (let i = 0; i < 15; i++) await utworzMigawke(wersja(i), 'okresowa', czas(i * 2), m);
    await set(
      'migawki',
      staryFormat(10).map((x, i) => ({ ...x, zapisano: czas(100 + i).toISOString() })),
      m,
    );
    await scalStareMigawki(m);
    expect(await idy(m)).toHaveLength(LIMIT_MIGAWEK);
    expect(await keys(m)).toHaveLength(LIMIT_MIGAWEK + 1);
  });

  it('błąd zapisu przy scalaniu: stary klucz nietknięty (nic nie ginie)', async () => {
    const m = nowyMagazyn();
    const stare = staryFormat(3);
    await set('migawki', stare, m);
    const psujacy: UseStore = (tryb, cb) =>
      m(tryb, (sklep) => {
        const put = sklep.put.bind(sklep);
        sklep.put = (wartosc, klucz) => {
          if (klucz === 'migawki:indeks') throw new DOMException('pełno', 'QuotaExceededError');
          return put(wartosc, klucz);
        };
        return cb(sklep);
      });
    const w = await scalStareMigawki(psujacy);
    expect(w.ok).toBe(false);
    expect(await get('migawki', m)).toEqual(stare);
    expect(await keys(m)).toEqual(['migawki']);
  });

  it('brak starego klucza i brak IndexedDB', async () => {
    const m = nowyMagazyn();
    const w = await scalStareMigawki(m);
    expect(w.ok && w.wartosc).toBe(0);
    expect(await keys(m)).toEqual([]);
    expect((await scalStareMigawki(() => Promise.reject(new Error('x')))).ok).toBe(false);
  });

  it('start aplikacji (wczytajBiezacy) scala stary klucz przed jakimkolwiek zapisem', async () => {
    const m = nowyMagazyn();
    await set('migawki', staryFormat(4), m);
    await wczytajBiezacy(m, czas(60), undefined);
    expect(await get('migawki', m)).toBeUndefined();
    expect(await idy(m)).toHaveLength(4);
  });

  it('migawki z tekstem (string) i duplikat ostatniej — bez nowego wpisu', async () => {
    const m = nowyMagazyn();
    await utworzMigawke('tekst', 'reczna', czas(1), m);
    await utworzMigawke('tekst', 'reczna', czas(2), m);
    expect(await idy(m)).toHaveLength(1);
    await utworzMigawke('inny', 'reczna', czas(3), m);
    expect(await idy(m)).toHaveLength(2);
  });

  it('brak miejsca w trakcie dopisywania: stan sprzed dopisania (transakcja przerwana)', async () => {
    const m = nowyMagazyn();
    for (let i = 0; i < 3; i++) await utworzMigawke(wersja(i), 'okresowa', czas(i), m);
    const przed = await idy(m);
    const kluczePrzed = (await keys(m)).sort();
    const psujacy: UseStore = (tryb, cb) =>
      m(tryb, (sklep) => {
        const put = sklep.put.bind(sklep);
        sklep.put = (wartosc, klucz) => {
          if (klucz === 'migawki:indeks') throw new DOMException('pełno', 'QuotaExceededError');
          return put(wartosc, klucz);
        };
        return cb(sklep);
      });
    const w = await utworzMigawke(wersja(9), 'reczna', czas(9), psujacy);
    expect(!w.ok && w.blad).toMatch(/pełno/);
    expect(await idy(m)).toEqual(przed);
    expect((await keys(m)).sort()).toEqual(kluczePrzed);
  });

  it('brak IndexedDB: wszystkie funkcje zwracają błąd, nie rzucają', async () => {
    const brak: UseStore = () => Promise.reject(new Error('IndexedDB wyłączone'));
    expect((await utworzMigawke(wersja(1), 'reczna', czas(1), brak)).ok).toBe(false);
    expect((await listaMigawek(brak)).ok).toBe(false);
    expect((await wczytajMigawke('x', brak)).ok).toBe(false);
  });

  it('nieznane id i indeks bez klucza migawki', async () => {
    const m = nowyMagazyn();
    const w = await utworzMigawke(wersja(1), 'reczna', czas(1), m);
    if (!w.ok) throw new Error(w.blad);
    expect((await wczytajMigawke('brak', m)).ok).toBe(false);
    await set('migawki:indeks', [], m);
    expect((await wczytajMigawke(w.wartosc.id, m)).ok).toBe(false);
  });

  it('autozapis bez wcięć JSON; odczyt wcięty (stary) i zwarty (nowy) daje ten sam projekt', async () => {
    const m = nowyMagazyn();
    await zapiszBiezacy(projektDemo(), null, czas(1), m);
    const zapis = await get<{ tekst: string }>('biezacy', m);
    expect(zapis?.tekst).not.toMatch(/\n\s+"/);
    expect(zapis?.tekst.length).toBeLessThan(serializuj(projektDemo()).length);
    expect(JSON.parse(zapis?.tekst ?? '')).toEqual(projektDemo());
  });
});
